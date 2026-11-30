import { RULE_REPORTS, ruleWorld } from "@planner/fixtures";
import { describe, expect, test } from "vitest";
import {
  type AssessmentRule,
  draftId,
  type ReportKey,
  reportKey,
} from "./assessment-rule.ts";
import { carryDrafts } from "./drafts.ts";
import { fitFor } from "./fit.ts";
import {
  type DraftPlacement,
  draftsOf,
  type LessonLogEntry,
  type PlanInputs,
  type PlanSnapshot,
} from "./plan.ts";
import { TEACHER } from "./provenance.ts";
import type { ReportWindow } from "./reminders.ts";
import {
  diffSnapshots,
  isUpToDate,
  neverPlaced,
  propose,
  sameExceptHistoryStates,
  snapshotKey,
} from "./revisions.ts";
import type { AssessmentSpec, SowItem } from "./scheme.ts";
import { explainDrafts, sequence } from "./sequence.ts";

const [, , rw3, rw4] = RULE_REPORTS as [
  ReportWindow,
  ReportWindow,
  ReportWindow,
  ReportWindow,
];
const R3 = reportKey(rw3);
const R4 = reportKey(rw4);
const COURSE = "ial-business-u4";
const idOf = (key: ReportKey) => draftId(COURSE, key);
const REPORT_4 = [
  "13 1|2027-03-05|6",
  "13 3|2027-03-04|4",
  "13 5|2027-03-05|4",
];

const w = ruleWorld();
const s = sequence(w);

function withRule(x: PlanInputs, patch: Partial<AssessmentRule>): PlanInputs {
  const d = x.drafting;
  if (!d) throw new Error("ruleWorld drafts");
  return { ...x, drafting: { ...d, rule: { ...d.rule, ...patch } } };
}
const withSkips = (x: PlanInputs, ...skips: ReportKey[]): PlanInputs => {
  const d = x.drafting;
  if (!d) throw new Error("ruleWorld drafts");
  return { ...x, drafting: { ...d, skips } };
};
const withItem = (x: PlanInputs, ...items: SowItem[]): PlanInputs => ({
  ...x,
  items: [...x.items, ...items],
});
const withLessons = (x: PlanInputs, itemId: string, lessons: number) => ({
  ...x,
  items: x.items.map((i) => (i.id === itemId ? { ...i, lessons } : i)),
});
function cancel(x: PlanInputs, ...keys: string[]): PlanInputs {
  for (const k of keys)
    if (!x.slots.some((y) => y.key === k)) throw new Error(`no slot ${k}`);
  return {
    ...x,
    slots: x.slots.map((y) =>
      keys.includes(y.key) ? { ...y, status: "cancelled" } : y,
    ),
  };
}

const herItem = (
  id: string,
  spec: Partial<AssessmentSpec>,
  order = 7,
): SowItem => ({
  id,
  courseId: COURSE,
  order,
  kind: "assessment",
  title: id === "a4" ? "Assessment for Report 4" : id,
  lessons: 0,
  track: "core",
  packRefs: [],
  prerequisites: [],
  availableFrom: null,
  note: null,
  assessment: {
    date: null,
    type: "Test",
    marks: 20,
    durationMinutes: 30,
    slotUse: "whole",
    status: "planned",
    covers: [],
    ...spec,
  },
  provenance: TEACHER,
});
/** Her Report 4 draft, made hers. */
const a4 = herItem("a4", { forReport: R4, covers: ["c3", "c4"] });
/** Her C35, undated, after c4. */
const a2 = herItem("a2", { covers: ["c3", "c4"] }, 6);

const draft = (snap: PlanSnapshot, groupId: string, key: ReportKey) =>
  draftsOf(snap).find(
    (d) => d.groupId === groupId && d.reportKey === key,
  ) as DraftPlacement;
const logged = (
  groupId: string,
  slotKey: string,
  outcome: LessonLogEntry["outcome"],
  seq = 1,
): LessonLogEntry => ({
  seq,
  groupId,
  lessonId: idOf(R4),
  slotKey,
  outcome,
  recordedOn: "2027-03-08",
  note: null,
});
const assessmentDate = (snap: PlanSnapshot, itemId: string, g: string) =>
  snap.assessments
    .find((a) => a.itemId === itemId && a.groupId === g)
    ?.slotKey.split("|")[1];

describe("two passes: drafts are anchors", () => {
  test("a whole-lesson draft takes its slot and no content lesson is lost", () => {
    expect(draftsOf(s).map((d) => d.slotKey)).toEqual(REPORT_4);
    expect(s.placements.some((p) => p.slotKey === "13 1|2027-03-05|6")).toBe(
      false,
    );
    for (const k of REPORT_4)
      expect(s.placements.some((p) => p.slotKey === k)).toBe(false);
    expect(neverPlaced(s)).toEqual({});
  });

  test("covers is what every group finished that no earlier assessment covered", () =>
    expect(draftsOf(s).every((d) => d.covers.join() === "c3,c4")).toBe(true));

  test("covers leaves out what a draft for an earlier report already covers", () => {
    const both = sequence(
      withRule(w, { choices: { ...w.drafting?.rule.choices, [R3]: "class" } }),
    );
    expect(draftsOf(both).filter((d) => d.reportKey === R3)).toHaveLength(3);
    for (const d of draftsOf(both))
      expect(d.covers).toEqual(d.reportKey === R3 ? ["c3", "c4"] : []);
  });

  test("covers counts only what every group with a draft has finished before it", () => {
    // c4 with 60 lessons runs past March: no group has finished it by its draft
    const long = sequence(withLessons(w, "c4", 60));
    for (const d of draftsOf(long)) expect(d.covers).toEqual(["c3"]);
  });

  test("with drafting off the plan is exactly as before", () => {
    const off = sequence(withRule(w, { enabled: false }));
    expect(snapshotKey(off)).toBe(
      snapshotKey(sequence({ ...w, drafting: null })),
    );
    expect(off.drafts).toEqual([]);
    expect(explainDrafts(withRule(w, { enabled: false })).reports).toEqual([]);
  });

  test("a head stored without a drafts list equals one with none", () => {
    const { drafts, ...old } = sequence({ ...w, drafting: null });
    expect(drafts).toEqual([]);
    const stored: PlanSnapshot = old;
    expect(draftsOf(stored)).toEqual([]);
    expect(snapshotKey(stored)).toBe(snapshotKey({ ...stored, drafts: [] }));
    expect(sameExceptHistoryStates(stored, { ...stored, drafts: [] })).toBe(
      true,
    );
    const fresh = sequence({ ...w, drafting: null, previous: stored });
    expect(
      isUpToDate({ head: stored, fresh, slots: w.slots, flexEdits: [] }),
    ).toBe(true);
    expect(diffSnapshots(stored, fresh, w.slots).entries).toEqual([]);
  });

  test("her linked item is placed by the window, as hers", () => {
    const mine = sequence(withItem(w, a4));
    expect(mine.assessments).toContainEqual({
      groupId: "13 1",
      itemId: "a4",
      slotKey: "13 1|2027-03-05|6",
      slotUse: "whole",
    });
    expect(
      mine.assessments.filter((a) => a.itemId === "a4").map((a) => a.slotKey),
    ).toEqual(REPORT_4);
    expect(draftsOf(mine)).toEqual([]);
    expect(neverPlaced(mine)).toEqual({});
  });

  test("her undated item linked to a report is no marker in the stream", () => {
    // in-lesson and linked: it sits in its window's lesson, never after the lesson before it in the scheme
    const inLesson = herItem("a4", { forReport: R4, slotUse: "in-lesson" });
    const mine = sequence(withItem(w, inLesson));
    expect(mine.assessments.filter((a) => a.itemId === "a4")).toEqual(
      REPORT_4.map((slotKey, i) => ({
        groupId: ["13 1", "13 3", "13 5"][i],
        itemId: "a4",
        slotKey,
        slotUse: "in-lesson",
      })),
    );
  });
});

describe("drafts age like lessons", () => {
  test("a past draft is assumed, then sat when the check-in says so", () => {
    expect(
      draft(sequence({ ...w, today: "2027-03-08", previous: s }), "13 1", R4)
        .state,
    ).toBe("assumed");
    const log = [logged("13 1", "13 1|2027-03-05|6", "taught")];
    const sat = sequence({ ...w, today: "2027-03-08", previous: s, log });
    expect(draft(sat, "13 1", R4).state).toBe("taught");
    // her answer about a draft is never a lesson
    expect(sat.placements.some((p) => p.lessonId.startsWith("draft:"))).toBe(
      false,
    );
    // and a group that sat it gets no new one
    expect(draftsOf(sat)).toHaveLength(3);
  });

  test("a log entry on another slot, or after a later one, leaves the draft as it was", () => {
    const log = [
      logged("13 1", "13 1|2027-03-03|2", "taught", 1),
      logged("13 3", "13 3|2027-03-04|4", "taught", 2),
      logged("13 3", "13 3|2027-03-04|4", "skipped", 3),
    ];
    const snap = sequence({ ...w, today: "2027-03-08", previous: s, log });
    expect(draft(snap, "13 1", R4).state).toBe("assumed");
    expect(draft(snap, "13 3", R4).state).toBe("skipped");
  });

  test("a draft that was not sat stays as skipped; with no lesson left, it is a conflict", () => {
    const log = [logged("13 3", "13 3|2027-03-04|4", "skipped")];
    const snap = sequence({ ...w, today: "2027-03-08", previous: s, log });
    expect(draftsOf(snap).map((d) => [d.groupId, d.slotKey, d.state])).toEqual([
      ["13 1", "13 1|2027-03-05|6", "assumed"],
      ["13 3", "13 3|2027-03-04|4", "skipped"],
      ["13 5", "13 5|2027-03-05|4", "assumed"],
    ]);
    expect(snap.conflicts).toContainEqual({
      kind: "draft-no-lesson",
      groupId: "13 3",
      reportKey: R4,
      itemId: idOf(R4),
    });
    expect(
      snap.conflicts.filter((c) => c.kind === "draft-no-lesson"),
    ).toHaveLength(1);
  });

  test("a draft that was not sat is drafted again when a free lesson is left", () => {
    // 13 3 lost its window, so its draft fell back to 25 Feb; it was not sat, and the window is open again
    const lost = cancel(
      w,
      "13 3|2027-03-02|5",
      "13 3|2027-03-04|3",
      "13 3|2027-03-04|4",
    );
    const before = sequence(lost);
    expect(draft(before, "13 3", R4)).toMatchObject({
      slotKey: "13 3|2027-02-25|4",
      fallback: true,
    });
    const log = [
      {
        ...logged("13 3", "13 3|2027-02-25|4", "skipped"),
        recordedOn: "2027-02-26",
      },
    ];
    const snap = sequence({ ...w, today: "2027-02-26", previous: before, log });
    expect(
      draftsOf(snap)
        .filter((d) => d.groupId === "13 3")
        .map((d) => [d.slotKey, d.state]),
    ).toEqual([
      ["13 3|2027-02-25|4", "skipped"],
      ["13 3|2027-03-04|4", "planned"],
    ]);
  });

  test("a frozen draft stays where it is when the scheme changes, and goes when she skips the report", () => {
    // today 4 Mar, so the horizon ends on 5 Mar and holds every Report 4 draft
    const later: PlanInputs = {
      ...withLessons(w, "c4", 3),
      today: "2027-03-04",
      previous: s,
    };
    const kept = sequence(withRule(later, { minDaysBefore: 8 }));
    expect(draftsOf(kept).map((d) => [d.slotKey, d.state])).toEqual(
      REPORT_4.map((k) => [k, "planned"]),
    );
    for (const k of REPORT_4)
      expect(kept.placements.some((p) => p.slotKey === k)).toBe(false);
    expect(kept.conflicts).toEqual([]);
    const skipped = sequence(withSkips(later, R4));
    expect(draftsOf(skipped)).toEqual([]);
    const diff = diffSnapshots(s, skipped, w.slots).entries.filter(
      (e) => e.draft,
    );
    expect(diff.map((e) => [e.groupId, e.change, e.from])).toEqual([
      ["13 3", "removed", "13 3|2027-03-04|4"],
      ["13 1", "removed", "13 1|2027-03-05|6"],
      ["13 5", "removed", "13 5|2027-03-05|4"],
    ]);
  });

  test("a frozen draft goes when one of her assessments starts to count", () => {
    const hers = herItem("q1", { date: "2027-03-04", status: "sat" }, 6);
    const snap = sequence({
      ...withItem(w, hers),
      today: "2027-03-04",
      previous: s,
    });
    expect(draftsOf(snap)).toEqual([]);
  });

  test("make it mine on a frozen draft: her item takes the same slot", () => {
    const snap = sequence({
      ...withItem(w, a4),
      today: "2027-03-04",
      previous: s,
    });
    expect(
      snap.assessments
        .filter((a) => a.itemId === "a4")
        .map((a) => [a.slotKey, a.slotUse]),
    ).toEqual(REPORT_4.map((k) => [k, "whole"]));
    expect(draftsOf(snap)).toEqual([]);
    expect(snap.conflicts).toEqual([]);
  });

  test("her linked item frozen in the horizon keeps its slot", () => {
    const mine = sequence(withItem(w, a4));
    const snap = sequence({
      ...withItem(w, a4),
      today: "2027-03-04",
      previous: mine,
    });
    expect(
      snap.assessments.filter((a) => a.itemId === "a4").map((a) => a.slotKey),
    ).toEqual(REPORT_4);
    expect(snap.conflicts).toEqual([]);
    const carried = carryDrafts({
      previous: mine,
      today: "2027-03-04",
      horizonEnd: "2027-03-05",
      usable: new Set(
        w.slots.filter((x) => x.status === "open").map((x) => x.key),
      ),
      log: [],
    });
    expect(
      carried.frozenLinked
        .filter((a) => a.itemId === "a4")
        .map((a) => a.slotKey),
    ).toEqual(REPORT_4);
  });

  test("turning the rule off keeps the drafts already sat and drops the rest", () => {
    const off = sequence(
      withRule({ ...w, today: "2027-03-05", previous: s }, { enabled: false }),
    );
    expect(draftsOf(off).map((d) => [d.groupId, d.slotKey, d.state])).toEqual([
      ["13 3", "13 3|2027-03-04|4", "assumed"],
    ]);
    const diff = diffSnapshots(s, off, w.slots).entries.filter((e) => e.draft);
    expect(diff.map((e) => [e.groupId, e.change])).toEqual([
      ["13 1", "removed"],
      ["13 5", "removed"],
    ]);
  });

  test("carryDrafts: history keeps a stored state, frozen needs a usable slot, and an empty previous carries nothing", () => {
    const prev: PlanSnapshot = {
      ...s,
      drafts: draftsOf(s).map((d) =>
        d.groupId === "13 3" ? { ...d, state: "taught" } : d,
      ),
    };
    const usable = new Set(
      w.slots
        .filter((x) => x.status === "open" && x.key !== "13 5|2027-03-05|4")
        .map((x) => x.key),
    );
    const c = carryDrafts({
      previous: prev,
      today: "2027-03-05",
      horizonEnd: "2027-03-08",
      usable,
      log: [],
    });
    expect(c.history.map((d) => [d.groupId, d.state])).toEqual([
      ["13 3", "taught"],
    ]);
    expect(c.frozen.map((d) => d.groupId)).toEqual(["13 1"]);
    expect(
      carryDrafts({
        previous: null,
        today: "2027-03-05",
        horizonEnd: null,
        usable,
        log: [],
      }),
    ).toEqual({
      history: [],
      frozen: [],
      frozenLinked: [],
    });
  });
});

describe("matching uses the first pass", () => {
  test("her undated assessment pushed past Report 4 brings a draft, listed in the proposal", () => {
    // ruling 10: c4 = 17 puts a2 inside Report 4's period for every group
    const w17 = withLessons(withItem(w, a2), "c4", 17);
    const first = sequence(w17);
    expect(
      ["13 1", "13 3", "13 5"].map((g) => assessmentDate(first, "a2", g)),
    ).toEqual(["2027-03-01", "2027-03-02", "2027-03-02"]);
    expect(draftsOf(first)).toEqual([]);
    const p = propose({
      planId: COURSE,
      baseRevisionId: "r1",
      head: first,
      inputs: withLessons(w17, "c4", 23),
      label: "c4 grows",
    });
    expect(
      ["13 1", "13 3", "13 5"].map(
        (g) => (assessmentDate(p.candidate, "a2", g) ?? "") > "2027-03-12",
      ),
    ).toEqual([true, true, true]);
    expect(p.diff.entries).toContainEqual(
      expect.objectContaining({
        groupId: "13 1",
        lessonId: idOf(R4),
        change: "added",
        from: null,
        to: "13 1|2027-03-05|6",
        draft: {
          title: "Assessment for Report 4",
          reason: "7 days before Report 4 (12 Mar)",
          replacedBy: null,
        },
      }),
    );
    expect(
      p.diff.entries
        .filter((e) => e.draft)
        .map((e) => e.groupId)
        .sort(),
    ).toEqual(["13 1", "13 3", "13 5"]);
  });

  test("a whole-lesson draft never changes which report her undated assessment counts for", () => {
    const x = withRule(withLessons(withItem(w, a2), "c4", 22), {
      choices: { ...w.drafting?.rule.choices, [R3]: "class" },
    });
    // the first pass (no drafts): a2 is in 13 1's last lesson on or before 12 Mar
    expect(
      assessmentDate(sequence({ ...x, drafting: null }), "a2", "13 1"),
    ).toBe("2027-03-12");
    const { snapshot, reports } = explainDrafts(x);
    expect(draftsOf(snapshot).filter((d) => d.reportKey === R3)).toHaveLength(
      3,
    );
    // the Report 3 draft pushes a2 past 12 Mar, but Report 4 stays hers
    expect((assessmentDate(snapshot, "a2", "13 1") ?? "") > "2027-03-12").toBe(
      true,
    );
    expect(reports.find((r) => r.reportKey === R4)).toMatchObject({
      status: "yours",
      yours: ["a2"],
    });
    expect(draftsOf(snapshot).filter((d) => d.reportKey === R4)).toEqual([]);
  });
});

describe("diff and up to date", () => {
  test("the diff names a draft she made hers as replaced", () => {
    const p = propose({
      planId: COURSE,
      baseRevisionId: "r1",
      head: s,
      inputs: withItem(w, a4),
      label: "mine",
    });
    const entries = p.diff.entries.filter((e) => e.draft);
    expect(
      entries.map((e) => [
        e.groupId,
        e.lessonId,
        e.change,
        e.from,
        e.to,
        e.draft?.replacedBy,
      ]),
    ).toEqual([
      ["13 3", idOf(R4), "state", REPORT_4[1], REPORT_4[1], "a4"],
      ["13 1", idOf(R4), "state", REPORT_4[0], REPORT_4[0], "a4"],
      ["13 5", idOf(R4), "state", REPORT_4[2], REPORT_4[2], "a4"],
    ]);
  });

  test("a draft that moves is listed as moved", () => {
    const moved = sequence({ ...cancel(w, "13 1|2027-03-05|6"), previous: s });
    const e = diffSnapshots(s, moved, w.slots).entries.find((x) => x.draft);
    expect(e).toMatchObject({
      groupId: "13 1",
      lessonId: idOf(R4),
      change: "moved",
      from: "13 1|2027-03-05|6",
      to: "13 1|2027-03-03|2",
      draft: {
        title: "Assessment for Report 4",
        reason: "9 days before Report 4 (12 Mar)",
        replacedBy: null,
      },
    });
  });

  test("a draft whose covers changed on the same slot is listed, with the old and new covers", () => {
    const before = draftsOf(s).find((d) => d.groupId === "13 1");
    const changed: PlanSnapshot = {
      ...s,
      drafts: draftsOf(s).map((d) =>
        d.groupId === "13 1" ? { ...d, covers: ["c1"] } : d,
      ),
    };
    const entries = diffSnapshots(s, changed, w.slots).entries.filter(
      (e) => e.draft,
    );
    expect(entries).toEqual([
      expect.objectContaining({
        groupId: "13 1",
        lessonId: idOf(R4),
        change: "covers",
        from: REPORT_4[0],
        to: REPORT_4[0],
        draft: {
          title: "Assessment for Report 4",
          reason: "7 days before Report 4 (12 Mar)",
          replacedBy: null,
          covers: { before: before?.covers, after: ["c1"] },
        },
      }),
    ]);
    expect(diffSnapshots(s, s, w.slots).entries).toEqual([]);
  });

  test("isUpToDate is false when a draft would appear, and true once it is accepted", () => {
    const head = sequence({ ...w, drafting: null });
    const fresh = sequence({ ...w, previous: head });
    expect(draftsOf(fresh)).toHaveLength(3);
    expect(isUpToDate({ head, fresh, slots: w.slots, flexEdits: [] })).toBe(
      false,
    );
    const again = sequence({ ...w, previous: fresh });
    expect(
      isUpToDate({ head: fresh, fresh: again, slots: w.slots, flexEdits: [] }),
    ).toBe(true);
    // she cancels the lesson that holds 13 1's draft (it holds no lesson): the plan waits for her
    const cancelled = cancel(w, "13 1|2027-03-05|6").slots;
    expect(
      isUpToDate({
        head: fresh,
        fresh: again,
        slots: cancelled,
        flexEdits: [],
      }),
    ).toBe(false);
  });

  test("a past planned draft counts as assumed, and her answer about it keeps the plan up to date", () => {
    const at = { ...w, today: "2027-03-08" };
    const head = sequence({ ...at, previous: s });
    const unchanged = sequence({ ...at, previous: head });
    expect(
      isUpToDate({ head, fresh: unchanged, slots: w.slots, flexEdits: [] }),
    ).toBe(true);
    // the head still says planned for a draft whose date has passed
    const stale = {
      ...head,
      drafts: draftsOf(head).map((d) => ({ ...d, state: "planned" as const })),
    };
    expect(
      isUpToDate({
        head: stale,
        fresh: unchanged,
        slots: w.slots,
        flexEdits: [],
      }),
    ).toBe(true);
    const sat = sequence({
      ...at,
      previous: head,
      log: [logged("13 1", REPORT_4[0] as string, "taught")],
    });
    expect(
      isUpToDate({ head, fresh: sat, slots: w.slots, flexEdits: [] }),
    ).toBe(true);
    const notSat = sequence({
      ...at,
      previous: head,
      log: [logged("13 1", REPORT_4[0] as string, "skipped")],
    });
    expect(
      isUpToDate({ head, fresh: notSat, slots: w.slots, flexEdits: [] }),
    ).toBe(false);
  });

  test("fitFor counts a whole-lesson draft's slot as taken", () => {
    const on = fitFor(w);
    const off = fitFor({ ...w, drafting: null });
    expect(on.map((g) => g.slotsLeft)).toEqual(off.map((g) => g.slotsLeft - 1));
    expect(on.every((g) => g.fits)).toBe(true);
  });
});
