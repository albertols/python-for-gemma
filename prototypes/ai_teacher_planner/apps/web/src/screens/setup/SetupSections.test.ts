import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, test } from "vitest";
import {
  type OverviewInput,
  OverviewList,
  overviewParts,
  type PartState,
  SETUP_SECTIONS,
  SetupMenu,
  type SetupSlug,
} from "./SetupSections.tsx";

const ok = <T>(data: T) => ({ data, isError: false });
const failed = { data: undefined, isError: true };
const loading = { data: undefined, isError: false };

const calendar = {
  importedAt: "2026-11-20T10:00:00.000Z",
  shown: [] as { severity: "error" | "warning" | "info" }[],
  reportIssues: [] as unknown[],
  staleCorrections: [] as unknown[],
  staleEvents: [] as unknown[],
};
const course = (
  id: string,
  pack: "none" | "draft" | "locked",
  groups: string[],
) => ({
  id,
  title: `Course ${id}`,
  pack,
  groups: groups.map((g) => ({ id: g })),
});
const position = (groupId: string) => ({ groupId });
const event = (confirmed: boolean) => ({
  classifications: confirmed ? [{ id: "k" }] : [],
});
const slot = (disruptionId: string | null) => ({
  reasons: disruptionId === null ? [] : [{ disruptionId }],
});
const disruption = (id: string, batchId: string, source = "teacher") => ({
  id,
  batchId,
  source,
});

/** Everything in order: a calendar with nothing to settle, one locked course placed, all events confirmed. */
const settled: OverviewInput = {
  timeZone: "Europe/Madrid",
  calendar: ok(calendar),
  courses: ok([course("c1", "locked", ["13 1", "13 3"])]),
  positions: { c1: ok([position("13 1"), position("13 3")]) },
  disruptions: ok([disruption("d1", "b1"), disruption("d2", "day:x")]),
  slots: ok([slot("d1"), slot("d2"), slot(null)]),
  events: ok([event(true), event(true)]),
  exams: ok([{ id: "e1" }, { id: "e2" }, { id: "e3" }]),
  timetable: ok({
    versions: [
      {
        validFrom: "2026-09-07",
        entries: [{ groupId: "11D" }, { groupId: "13 1" }, { groupId: "11D" }],
      },
    ],
  }),
};

const stateOf = (input: OverviewInput, slug: SetupSlug): PartState => {
  const part = overviewParts(input).find((p) => p.slug === slug);
  if (!part) throw new Error(`no part ${slug}`);
  return part.state;
};
const ready = (input: OverviewInput, slug: SetupSlug) => {
  const state = stateOf(input, slug);
  if (state.kind !== "ready") throw new Error(`${slug} is ${state.kind}`);
  return state;
};

const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el));
/** The rendered row of one part, by its link. */
const rowOf = (input: OverviewInput, slug: SetupSlug) => {
  const html = render(
    createElement(OverviewList, { parts: overviewParts(input) }),
  );
  const rows = html.split("<li").slice(1);
  const row = rows.find((r) => r.includes(`href="/setup/${slug}"`));
  if (!row) throw new Error(`no row for ${slug}`);
  return row;
};

describe("the overview", () => {
  test("lists the five parts in order, each linking to its section", () => {
    const html = render(
      createElement(OverviewList, { parts: overviewParts(settled) }),
    );
    const links = [...html.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map(
      (m) => [m[1], m[2]],
    );
    expect(links).toEqual([
      ["/setup/calendar", "Calendar"],
      ["/setup/groups", "Groups and courses"],
      ["/setup/lessons-off", "Lessons that don&#x27;t run"],
      ["/setup/exams", "Official exams"],
      ["/setup/timetable", "Timetable"],
    ]);
  });

  test("with everything settled, nothing needs her", () => {
    for (const { slug } of SETUP_SECTIONS)
      expect(ready(settled, slug).needs).toEqual([]);
    expect(rowOf(settled, "calendar")).toContain("Nothing needs you here.");
    expect(rowOf(settled, "calendar")).not.toContain("Needs you");
  });

  test("no calendar: says so and asks her to import it", () => {
    const input = { ...settled, calendar: ok(null) };
    expect(ready(input, "calendar")).toEqual({
      kind: "ready",
      status: "No calendar yet.",
      needs: ["import the school calendar"],
    });
  });

  test("two warnings: counted in the status and in what needs her", () => {
    const input = {
      ...settled,
      calendar: ok({
        ...calendar,
        shown: [
          { severity: "warning" as const },
          { severity: "info" as const },
          { severity: "warning" as const },
        ],
      }),
    };
    const state = ready(input, "calendar");
    expect(state.status).toBe(
      "Imported on 20 November 2026, 11:00. 2 warnings still to settle.",
    );
    expect(state.needs).toEqual(["settle 2 warnings"]);
    const row = rowOf(input, "calendar");
    expect(row).toContain("Needs you:");
    expect(row).toContain("settle 2 warnings");
    // an icon beside the words, so colour is not the only sign
    expect(row).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  test("the calendar's other loose ends need her too", () => {
    const input = {
      ...settled,
      calendar: ok({
        ...calendar,
        shown: [{ severity: "error" as const }],
        reportIssues: [{}, {}],
        staleCorrections: [{}],
      }),
    };
    expect(ready(input, "calendar").needs).toEqual([
      "fix 1 error in the workbook",
      "check 2 report dates",
      "remove 1 correction that no longer matches",
    ]);
  });

  test("events all confirmed: nothing needs her there", () => {
    const state = ready(settled, "lessons-off");
    expect(state.status).toBe(
      "You cancelled 1 lesson. Every calendar event is confirmed.",
    );
    expect(state.needs).toEqual([]);
  });

  test("one unconfirmed event needs her", () => {
    const input = { ...settled, events: ok([event(true), event(false)]) };
    const state = ready(input, "lessons-off");
    expect(state.status).toBe(
      "You cancelled 1 lesson. 1 calendar event is not confirmed yet.",
    );
    expect(state.needs).toEqual(["confirm 1 calendar event"]);
  });

  test("a query error says so in words and never says nothing needs her", () => {
    const input = { ...settled, events: failed };
    expect(stateOf(input, "lessons-off")).toEqual({ kind: "failed" });
    const row = rowOf(input, "lessons-off");
    expect(row).toContain("Could not load this part");
    expect(row).not.toContain("Nothing needs you");
  });

  test("a part still loading claims nothing either way", () => {
    const input = { ...settled, exams: loading };
    expect(stateOf(input, "exams")).toEqual({ kind: "loading" });
    const row = rowOf(input, "exams");
    expect(row).not.toContain("Nothing needs you");
    expect(row).not.toContain("Needs you");
  });

  test("groups and courses: each course's pack and positions", () => {
    const input = {
      ...settled,
      courses: ok([
        course("c1", "locked", ["13 1", "13 3", "13 5"]),
        course("c2", "draft", ["12 1"]),
        course("c3", "none", ["11D"]),
      ]),
      positions: { c1: ok([position("13 3")]) },
    };
    const state = ready(input, "groups");
    expect(state.status).toBe(
      "Course c1: pack locked, 13 1 and 13 5 have no position yet. Course c2: pack waiting for your review. Course c3: no pack yet.",
    );
    expect(state.needs).toEqual([
      "say where 13 1 and 13 5 are in Course c1",
      "review and lock the pack for Course c2",
    ]);
  });

  test("groups and courses: a locked course whose positions failed is a failed part", () => {
    const input = { ...settled, positions: { c1: failed } };
    expect(stateOf(input, "groups")).toEqual({ kind: "failed" });
  });

  test("groups and courses: every group placed", () => {
    expect(ready(settled, "groups").status).toBe(
      "Course c1: pack locked, every group has a position.",
    );
  });

  test("official exams: how many are listed", () => {
    expect(ready(settled, "exams").status).toBe("3 official exams listed.");
    expect(ready({ ...settled, exams: ok([]) }, "exams").status).toBe(
      "No official exams listed yet.",
    );
  });

  test("timetable: how many groups and since when", () => {
    expect(ready(settled, "timetable")).toEqual({
      kind: "ready",
      status: "2 groups on it, from 7 September 2026.",
      needs: [],
    });
    expect(
      ready({ ...settled, timetable: ok({ versions: [] }) }, "timetable"),
    ).toEqual({
      kind: "ready",
      status: "No timetable yet.",
      needs: ["fill in your timetable"],
    });
  });
});

describe("the section menu", () => {
  test("a navigation named Setup sections, the current page marked", () => {
    const html = render(createElement(SetupMenu, { current: "exams" }));
    expect(html).toContain('<nav aria-label="Setup sections"');
    expect(html).toContain('href="/setup"');
    const current = [...html.matchAll(/<a [^>]*aria-current="page"[^>]*>/g)];
    expect(current).toHaveLength(1);
    expect(current[0]?.[0]).toContain('href="/setup/exams"');
    for (const { slug } of SETUP_SECTIONS)
      expect(html).toContain(`href="/setup/${slug}"`);
  });
});
