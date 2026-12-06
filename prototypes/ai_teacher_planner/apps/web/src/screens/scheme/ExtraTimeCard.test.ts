import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { ExtraTimeCard } from "./ExtraTimeCard.tsx";
import type { ExtraTimeView } from "./extra-time-model.ts";

const render = (el: ReactElement) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(MemoryRouter, null, el),
    ),
  );

const items = [
  {
    id: "ch3",
    title: "Markets",
    kind: "teaching",
    track: "core",
    packRefs: [],
  },
  { id: "ch2", title: "Supply", kind: "teaching", track: "core", packRefs: [] },
] as const;
const empty: ExtraTimeView = {
  settings: { courseId: "c", enabled: true, buffer: 2 },
  switchable: true,
  locked: null,
  draft: null,
  spread: null,
};
const card = (view: ExtraTimeView, packLocked = true) =>
  render(
    createElement(ExtraTimeCard, {
      courseId: "c",
      view,
      items: [...items],
      chapters: new Map(),
      packLocked,
      timeZone: "UTC",
    }),
  );

test("a course that is not IAL says so and offers nothing", () => {
  const html = card({ ...empty, switchable: false });
  expect(html).toContain("Needs more time");
  expect(html).toContain(
    "In this version extra time is spread for IAL courses only.",
  );
  expect(html).not.toContain("Draft the list");
});

test("a pack that is not locked says so", () => {
  expect(card(empty, false)).toContain(
    "Lock the pack first: the list is built on its chapters.",
  );
});

test("no list and no draft: the way in, and the settings", () => {
  const html = card(empty);
  expect(html).toContain(
    "No list yet. Draft one with Claude, or add chapters yourself.",
  );
  expect(html).toContain("Draft the list");
  expect(html).not.toContain("Draft again");
  expect(html).toContain("Spread extra time");
  expect(html).toContain("spare lessons per group");
  expect(html).toContain("Add a chapter");
  expect(html).not.toContain("Lock the list");
});

test("a locked list with no place to see the spread says where to go", () => {
  const html = card({
    ...empty,
    locked: {
      lockedAt: "2026-11-30T09:00:00.000Z",
      rows: [
        {
          itemId: "ch3",
          title: "Markets",
          label: "C3",
          priority: 1,
          cap: 2,
          reasons: [],
          note: "my pick",
          provenance: { origin: "teacher", ai: null },
        },
      ],
    },
  });
  expect(html).toContain("Locked on Mon 30 Nov 2026");
  expect(html).toContain("C3 · Markets · priority 1 · up to 2 extra lessons");
  expect(html).toContain("Say where each group is to see the spread.");
  expect(html).toContain("Draft again");
  // a locked list changes only through a new draft
  expect(html).not.toContain("Add a chapter");
  expect(html).not.toContain("Remove");
});

test("a draft shows the AI badge, its source as a link marked not checked, and Remove", () => {
  const html = card({
    ...empty,
    draft: {
      itemId: "i1",
      runId: "r1",
      edited: false,
      note: "One chapter was left out.",
      rows: [
        {
          itemId: "ch3",
          title: "Markets",
          label: "C3",
          priority: 1,
          cap: 2,
          note: null,
          provenance: {
            origin: "ai",
            ai: {
              runId: "r1",
              provider: "fake",
              model: "fake",
              skillId: "planner-rank-extra-time",
              at: "2026-11-30T09:00:00.000Z",
              sources: [],
              review: "suggested",
            },
          },
          reasons: [
            {
              kind: "often-examined",
              text: "set in most invented past papers",
              sources: [
                {
                  url: "https://example.org/invented-topic-list",
                  title: "Invented topic list",
                  opened: false,
                },
              ],
            },
          ],
        },
      ],
    },
  });
  expect(html).toContain("C3 · Markets · priority 1 · up to 2 extra lessons");
  expect(html).toContain("Often examined: set in most invented past papers");
  expect(html).toContain('href="https://example.org/invented-topic-list"');
  expect(html).toContain('target="_blank"');
  expect(html).toContain('rel="noreferrer"');
  expect(html).toContain("Invented topic list (source not checked)");
  expect(html).toContain("Remove");
  expect(html).toContain("Lock the list");
  expect(html).toContain("One chapter was left out.");
  expect(html).toContain("Draft again");
  // Markets is listed, so only Supply can be added
  expect(html).toContain("Supply");
  expect(html).not.toMatch(/<option[^>]*>Markets<\/option>/);
});
