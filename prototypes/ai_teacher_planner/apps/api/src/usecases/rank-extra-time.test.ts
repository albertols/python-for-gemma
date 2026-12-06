import fs from "node:fs";
import type { RankExtraTimeOutput, SkillId } from "@planner/ai";
import { FakeAiProvider } from "@planner/ai/fake";
import { TEACHER, TEACHER_PRINCIPAL } from "@planner/domain";
import {
  FAKE_AI_OUTPUTS,
  syntheticScannedPdf,
  syntheticSpecPdf,
  syntheticUnitPdf,
} from "@planner/fixtures";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../errors.ts";
import { isAllowedSegments, SPEC_PDF } from "../gateway/allowlist.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore } from "../repos/ports.ts";
import { fakeGateway, seededRepos, testConfig } from "../test-support.ts";
import { type JobContext, whenIdle } from "./ai-jobs.ts";
import {
  EXTRA_TIME_KIND,
  extraTimeView,
  lockExtraTime,
  saveExtraDraft,
} from "./extra-time.ts";
import {
  copiedRun,
  draftExtraTime,
  extraTimeHandler,
  registerExtraTimeHandler,
} from "./rank-extra-time.ts";
import { reviewItem } from "./review-item.ts";

const SKILL = "planner-rank-extra-time" as const;
const COURSE = "ial-business-u4";
const TODAY = "2026-11-20";
const now = new Date("2026-11-20T09:00:00Z");
const FAKE_LIST = FAKE_AI_OUTPUTS[SKILL] as RankExtraTimeOutput;
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
afterEach(() => vi.unstubAllGlobals());

const unitGateway = (bytes = syntheticUnitPdf()): ResourceGateway =>
  fakeGateway({ [SPEC_PDF.IAL as string]: bytes });

/** The m2c-extra-time seed with the fake AI answering `list` (the fake's own list by default). */
async function planner(
  list: unknown = FAKE_LIST,
  state: "m2c-extra-time" | "m2c-list-locked" = "m2c-extra-time",
) {
  registerExtraTimeHandler();
  const s = await seededRepos(state);
  dirs.push(s.dataDir);
  const fake = new FakeAiProvider({ [SKILL]: list } as Partial<
    Record<SkillId, unknown>
  >);
  let clock = now.getTime();
  const ctx: JobContext = {
    repos: s.repos,
    ai: fake,
    // each run starts a little later, so "newest" is never a tie
    now: () => {
      clock += 1000;
      return new Date(clock);
    },
    config: { ...testConfig, fixedToday: TODAY },
  };
  const draft = async (gateway = unitGateway(), packs: PackStore = s.packs) => {
    const run = await draftExtraTime(ctx, packs, gateway, COURSE);
    await whenIdle(ctx);
    return s.repos.ai.getRun(run.id);
  };
  const view = () => extraTimeView(s.repos, s.packs, COURSE, TODAY);
  return { ...s, ctx, fake, draft, view };
}

/** The fake's list with one change to ch3's reasons. */
const withMarkets = (
  reasons: RankExtraTimeOutput["items"][number]["reasons"],
) => ({
  ...FAKE_LIST,
  items: FAKE_LIST.items.map((i) =>
    i.itemId === "ch3" ? { ...i, reasons } : i,
  ),
});

async function refusal(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error("expected the promise to reject");
}

describe("what the model gets", () => {
  test("the specification is the board's own entry on the allowlist: IAL only in this version", () => {
    expect(SPEC_PDF).toEqual({
      IAL: "ial/ial Specification & Textbook/IAL BUSINESS SPECIFICATION.pdf",
    });
    expect(isAllowedSegments((SPEC_PDF.IAL as string).split("/"))).toBe(true);
  });

  test("the draft sends the in-scope unit's pages and the scheme's chapters, and no group, date or note", async () => {
    const p = await planner();
    expect((await p.draft())?.status).toBe("done");
    const input = p.fake.calls[0]?.input as {
      board: string;
      unit: { code: string; title: string };
      items: { id: string; chapters: unknown[]; specPoints: unknown[] }[];
      pages: { page: number; text: string }[];
    };
    expect(input.board).toBe("Invented Board");
    expect(input.unit).toEqual({ code: "U1", title: "Markets" });
    // Unit 1's six points are on pages 11 to 16; Unit 2 (out of scope) is on 17 and 18
    expect(input.pages.map((x) => x.page)).toEqual([11, 12, 13, 14, 15, 16]);
    expect(input.pages[2]?.text).toContain("apply the invented pricing model");
    expect(input.items).toEqual([
      {
        id: "ch1",
        title: "Demand",
        lessons: 3,
        chapters: [{ number: "1", title: "Invented chapter 1" }],
        specPoints: [
          { code: "1.1", title: "Invented point 1" },
          { code: "1.2", title: "Invented point 2" },
        ],
      },
      {
        id: "ch2",
        title: "Supply",
        lessons: 4,
        chapters: [{ number: "2", title: "Invented chapter 2" }],
        specPoints: [{ code: "1.3", title: "Invented point 3" }],
      },
      {
        id: "ch3",
        title: "Markets",
        lessons: 4,
        chapters: [{ number: "3", title: "Invented chapter 3" }],
        specPoints: [{ code: "1.3", title: "Invented point 3" }],
      },
      {
        id: "ch4",
        title: "Prices",
        lessons: 2,
        chapters: [{ number: "4", title: "Invented chapter 4" }],
        specPoints: [{ code: "1.4", title: "Invented point 4" }],
      },
    ]);
    const sent = JSON.stringify(input);
    for (const never of [
      "13 1",
      "13 3",
      "2026-",
      "started last year",
      "20 mark",
      "a-ch2",
      ".pdf",
      "Specification & Textbook",
    ])
      expect(sent, never).not.toContain(never);
    expect(p.fake.calls[0]?.tools).toEqual(["WebSearch", "WebFetch"]);
  });

  test("no outbound fetching: the whole draft runs with fetch stubbed to throw", async () => {
    const p = await planner();
    const fetch = vi.fn(() => {
      throw new Error("no outbound fetching");
    });
    vi.stubGlobal("fetch", fetch);
    const run = await p.draft();
    expect(run?.status).toBe("done");
    await lockExtraTime(p.ctx, TEACHER_PRINCIPAL, p.packs, COURSE);
    expect(p.view().locked?.rows).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  test("a course that is not IAL, or has no locked pack, is refused before anything runs (409)", async () => {
    const p = await planner();
    const e = await refusal(
      draftExtraTime(p.ctx, p.packs, unitGateway(), "ib-business"),
    );
    expect([e.status, e.code, e.message]).toEqual([
      409,
      "not-ial",
      "In this version extra time is spread for IAL courses only.",
    ]);
    const noPack: PackStore = { ...p.packs, locked: () => null };
    expect(
      (await refusal(draftExtraTime(p.ctx, noPack, unitGateway(), COURSE)))
        .code,
    ).toBe("pack-not-locked");
    expect(p.fake.calls).toHaveLength(0);
  });

  test("a pack that names no page for the unit, or a PDF too short for its pages, is a 422 that says so", async () => {
    const p = await planner();
    const noPages: PackStore = {
      ...p.packs,
      locked: (id) => {
        const pack = p.packs.locked(id);
        return (
          pack && {
            ...pack,
            specPoints: pack.specPoints.map((s) => ({ ...s, page: null })),
          }
        );
      },
    };
    const e = await refusal(
      draftExtraTime(p.ctx, noPages, unitGateway(), COURSE),
    );
    expect([e.status, e.code, e.message]).toEqual([
      422,
      "spec-pages",
      "The locked pack does not say which pages of the specification hold this unit.",
    ]);
    // the two-page specification holds none of pages 11 to 16
    const short = await refusal(
      draftExtraTime(p.ctx, p.packs, unitGateway(syntheticSpecPdf()), COURSE),
    );
    expect([short.status, short.code]).toEqual([422, "spec-pages"]);
    expect(short.message).toBe(
      "None of the pages the locked pack names for this unit is in the specification PDF.",
    );
    expect(p.fake.calls).toHaveLength(0);
  });

  test("pages past the PDF's end are left out", async () => {
    const p = await planner();
    const { pdfWithPages, unitPages } = await import("@planner/fixtures");
    // a PDF that stops after page 14
    await p.draft(unitGateway(pdfWithPages(unitPages.slice(0, 14))));
    const input = p.fake.calls[0]?.input as { pages: { page: number }[] };
    expect(input.pages.map((x) => x.page)).toEqual([11, 12, 13, 14]);
  });

  test("an unreadable or missing specification PDF is a 422, and a scan with no text too", async () => {
    const p = await planner();
    for (const gateway of [
      unitGateway(new Uint8Array([1, 2, 3])),
      fakeGateway({}),
    ]) {
      const e = await refusal(draftExtraTime(p.ctx, p.packs, gateway, COURSE));
      expect([e.status, e.code]).toEqual([422, "spec-unreadable"]);
      expect(e.message).toBe(
        "The specification PDF could not be read, so there is nothing to send.",
      );
    }
    const scan = await refusal(
      draftExtraTime(
        p.ctx,
        p.packs,
        unitGateway(syntheticScannedPdf()),
        COURSE,
      ),
    );
    expect([scan.status, scan.code]).toEqual([422, "spec-pages"]);
    expect(p.fake.calls).toHaveLength(0);
  });
});

describe("Claude's draft, as she sees it", () => {
  test("the fake's draft: Markets priority 1 up to 2, Prices priority 2 up to 1, with one source checked and one not", async () => {
    const p = await planner();
    const run = await p.draft();
    expect(run).toMatchObject({ status: "done", note: null, provider: "fake" });
    const draft = p.view().draft;
    expect(draft?.runId).toBe(run?.id);
    expect(draft?.edited).toBe(false);
    expect(draft?.rows).toEqual([
      expect.objectContaining({
        itemId: "ch3",
        label: "C3",
        title: "Markets",
        priority: 1,
        cap: 2,
        note: null,
        reasons: [
          {
            kind: "applies-models",
            text: "applies an invented pricing model to a case",
            sources: [],
          },
        ],
      }),
      expect.objectContaining({
        itemId: "ch4",
        label: "C4",
        priority: 2,
        cap: 1,
        reasons: [
          {
            kind: "often-examined",
            text: "set in most invented past papers",
            sources: [
              {
                url: "https://example.org/invented-examiners-report",
                title: "Invented examiners' report",
                opened: true,
              },
              {
                url: "https://example.org/invented-topic-list",
                title: "Invented topic list",
                opened: false,
              },
            ],
          },
          {
            kind: "broad-content",
            text: "covers four invented points",
            sources: [],
          },
        ],
      }),
    ]);
    for (const row of draft?.rows ?? [])
      expect(row.provenance).toMatchObject({
        origin: "ai",
        ai: { skillId: SKILL, provider: "fake", review: "suggested" },
      });
    // a draft is never used: nothing is locked, so nothing is spread
    expect(p.view().locked).toBeNull();
    const [item] = p.repos.ai.listItems();
    expect(item).toMatchObject({
      kind: EXTRA_TIME_KIND,
      target: COURSE,
      courseId: COURSE,
      review: "suggested",
    });
  });

  test("a reason that copies ten words of the specification is left out, and the run's note says so", async () => {
    // ten words of page 13, across its line break
    const p = await planner(
      withMarkets([
        {
          kind: "applies-models",
          text: "Apply the invented pricing model to a business case, and",
          sourceIds: [],
        },
      ]),
    );
    const run = await p.draft();
    expect(p.view().draft?.rows.map((r) => r.itemId)).toEqual(["ch4"]);
    expect(run?.note).toBe(
      "1 reason was left out: it copied the specification's words. 1 chapter was left out: it had no reason left.",
    );
  });

  test("a chapter left with no reason is not listed", async () => {
    // an "often examined" reason must cite an https page: an http one, or an id with no source, is not one
    const list = withMarkets([
      { kind: "often-examined", text: "set often", sourceIds: ["s3"] },
      { kind: "often-examined", text: "set often too", sourceIds: ["nope"] },
    ]);
    const p = await planner({
      ...list,
      sources: [
        ...list.sources,
        {
          id: "s3",
          url: "http://example.org/plain",
          title: null,
          checked: true,
        },
      ],
    });
    const run = await p.draft();
    expect(p.view().draft?.rows.map((r) => r.itemId)).toEqual(["ch4"]);
    expect(run?.note).toBe(
      "2 reasons were left out: they said the topic is often examined but cited no https page. 1 chapter was left out: it had no reason left.",
    );
  });

  test("an item that is not in the scheme, or listed twice, is left out and counted", async () => {
    const ch4 = FAKE_LIST.items[1];
    const p = await planner({
      ...FAKE_LIST,
      items: [
        ...FAKE_LIST.items,
        { ...FAKE_LIST.items[0], itemId: "ch9" },
        // an assessment is not one of the items she was sent
        { ...FAKE_LIST.items[0], itemId: "a-ch2" },
        { ...ch4, priority: 1, cap: 2 },
      ],
    });
    const run = await p.draft();
    const rows = p.view().draft?.rows ?? [];
    expect(rows.map((r) => r.itemId)).toEqual(["ch3", "ch4"]);
    // the first ch4 stays
    expect(rows[1]).toMatchObject({ priority: 2, cap: 1 });
    expect(run?.note).toBe(
      "2 chapters were left out: they are not in this scheme. 1 chapter was left out: it was listed twice.",
    );
  });

  test("an empty answer is a draft with no rows, and no note", async () => {
    const p = await planner({ items: [], sources: [] });
    const run = await p.draft();
    expect(run?.note).toBeNull();
    expect(p.view().draft?.rows).toEqual([]);
  });
});

describe("copiedRun", () => {
  const pages = [
    {
      text: "Students should be able to apply the invented pricing model to a business case\nand analyse the outcome.",
    },
  ];
  test("ten words in a row of the page text is a copy, whatever the case or punctuation", () => {
    expect(
      copiedRun(
        "apply the invented pricing model to a business case and",
        pages,
      ),
    ).toBe(true);
    expect(
      copiedRun(
        "APPLY the invented, pricing model — to a business case and",
        pages,
      ),
    ).toBe(true);
  });
  test("nine words, or ten that skip a word, are not", () => {
    expect(
      copiedRun("apply the invented pricing model to a business case", pages),
    ).toBe(false);
    expect(
      copiedRun(
        "apply the invented pricing model to one business case and",
        pages,
      ),
    ).toBe(false);
    expect(
      copiedRun("applies an invented pricing model to a case", pages),
    ).toBe(false);
    expect(copiedRun("", pages)).toBe(false);
    expect(copiedRun("apply the invented pricing model", [])).toBe(false);
  });
  test("the number of words can be set", () =>
    expect(copiedRun("apply the invented pricing model", pages, 5)).toBe(true));
});

describe("her review and the lock", () => {
  test("lock: unchanged rows are Claude's and accepted, a changed cap is edited, her row is hers", async () => {
    const p = await planner();
    await p.draft();
    saveExtraDraft(
      p.repos,
      COURSE,
      [
        { itemId: "ch3", priority: 1, cap: 1, note: null },
        { itemId: "ch4", priority: 2, cap: 1, note: null },
        { itemId: "ch2", priority: 3, cap: 1, note: "my pick" },
      ],
      now,
    );
    const v = await lockExtraTime(p.ctx, TEACHER_PRINCIPAL, p.packs, COURSE);
    const rows = v.locked?.rows ?? [];
    expect(rows.map((r) => [r.itemId, r.priority, r.cap])).toEqual([
      ["ch3", 1, 1],
      ["ch4", 2, 1],
      ["ch2", 3, 1],
    ]);
    expect(rows[0]?.provenance).toMatchObject({
      origin: "ai",
      ai: { review: "edited", skillId: SKILL },
    });
    expect(rows[1]?.provenance).toMatchObject({
      origin: "ai",
      ai: { review: "accepted" },
    });
    expect(rows[2]).toMatchObject({
      provenance: TEACHER,
      reasons: [],
      note: "my pick",
    });
    // Claude's reasons and their sources come with its rows
    expect(rows[1]?.reasons[0]?.sources.map((s) => s.opened)).toEqual([
      true,
      false,
    ]);
    const [item] = p.repos.ai.listItems();
    expect(item?.review).toBe("edited");
    expect(v.draft).toBeNull();
    expect(p.repos.extraTime.list(COURSE, "draft")).toBeNull();
  });

  test("locking the draft as it came: every row accepted, and the item too", async () => {
    const p = await planner();
    await p.draft();
    const v = await lockExtraTime(p.ctx, TEACHER_PRINCIPAL, p.packs, COURSE);
    expect(v.locked?.rows.map((r) => r.provenance.ai?.review)).toEqual([
      "accepted",
      "accepted",
    ]);
    expect(p.repos.ai.listItems()[0]?.review).toBe("accepted");
    expect(v.spread?.given).toEqual([
      {
        itemId: "ch4",
        extras: 1,
        kept: false,
        reason: "set in most invented past papers; covers four invented points",
      },
    ]);
  });

  test("Draft again keeps the locked list until she locks the new one", async () => {
    let answer: unknown = FAKE_LIST;
    const p = await planner(() => answer);
    await p.draft();
    const first = await lockExtraTime(
      p.ctx,
      TEACHER_PRINCIPAL,
      p.packs,
      COURSE,
    );
    // two new drafts: only the newest is shown, and locking it rejects the older one
    await p.draft();
    answer = { ...FAKE_LIST, items: [{ ...FAKE_LIST.items[1], priority: 1 }] };
    await p.draft();
    const between = p.view();
    expect(between.locked?.rows).toEqual(first.locked?.rows);
    expect(between.spread).toEqual(first.spread);
    expect(between.draft?.rows.map((r) => [r.itemId, r.priority])).toEqual([
      ["ch4", 1],
    ]);
    const second = await lockExtraTime(
      p.ctx,
      TEACHER_PRINCIPAL,
      p.packs,
      COURSE,
    );
    expect(second.locked?.rows.map((r) => [r.itemId, r.priority])).toEqual([
      ["ch4", 1],
    ]);
    expect(p.repos.ai.listItems().map((i) => i.review)).toEqual([
      "accepted",
      "rejected",
      "accepted",
    ]);
    expect(second.draft).toBeNull();
  });

  test("an edit sent straight to the review route keeps Claude's reasons: she sets priority, cap and note, never a reason", async () => {
    const p = await planner();
    await p.draft();
    const [item] = p.repos.ai.listItems();
    await reviewItem(p.ctx, TEACHER_PRINCIPAL, item?.id ?? "", {
      state: "edited",
      data: {
        rows: [
          {
            itemId: "ch3",
            priority: 2,
            cap: 2,
            note: null,
            reasons: [
              { kind: "broad-content", text: "made up", sourceUrls: [] },
            ],
          },
          {
            itemId: "ch1",
            priority: 3,
            cap: 1,
            note: "mine",
            reasons: [
              { kind: "broad-content", text: "made up", sourceUrls: [] },
            ],
          },
        ],
      },
    });
    const rows = p.view().locked?.rows ?? [];
    expect(rows[0]?.reasons.map((r) => r.text)).toEqual([
      "applies an invented pricing model to a case",
    ]);
    expect(rows[0]?.provenance.ai?.review).toBe("edited");
    expect(rows[1]).toMatchObject({
      itemId: "ch1",
      reasons: [],
      provenance: TEACHER,
    });
  });

  test("an edit that breaks the list is refused, and the suggestion waits for her again", async () => {
    const p = await planner();
    await p.draft();
    const [item] = p.repos.ai.listItems();
    const e = await refusal(
      reviewItem(p.ctx, TEACHER_PRINCIPAL, item?.id ?? "", {
        state: "edited",
        data: {
          rows: [{ itemId: "a-ch2", priority: 1, cap: 1, note: null }],
        },
      }),
    );
    expect([e.status, e.issues]).toEqual([
      422,
      ['"a-ch2" is an assessment, not a chapter.'],
    ]);
    const bad = await refusal(
      reviewItem(p.ctx, TEACHER_PRINCIPAL, item?.id ?? "", {
        state: "edited",
        data: { rows: [{ itemId: "ch3", priority: 7, cap: 1, note: null }] },
      }),
    );
    expect(bad.status).toBe(422);
    expect(p.repos.ai.getItem(item?.id ?? "")?.review).toBe("suggested");
    expect(p.view().locked).toBeNull();
  });

  test("the handler is the extra-time list's, on the scheme of work", () =>
    expect([extraTimeHandler.kind, extraTimeHandler.resource]).toEqual([
      EXTRA_TIME_KIND,
      "scheme-of-work",
    ]));
});

describe("the m2c-list-locked seed", () => {
  test("on m2c-list-locked the spread gives Prices +1 and holds nothing back", async () => {
    const p = await planner(FAKE_LIST, "m2c-list-locked");
    const view = p.view();
    expect(view.locked?.rows.map((r) => r.itemId)).toEqual(["ch3", "ch4"]);
    expect(view.draft).toBeNull();
    // Markets has started (taught 17 to 19 Nov), so it gets none
    expect(view.spread).toMatchObject({
      given: [
        {
          itemId: "ch4",
          extras: 1,
          kept: false,
          reason:
            "set in most invented past papers; covers four invented points",
        },
      ],
      heldBack: [],
    });
  });
});
