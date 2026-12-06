import { syntheticPack } from "@planner/fixtures";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { PackReviewNotes } from "../../api/queries.ts";
import { PackTree } from "./PackTree.tsx";

const show = (over: { review?: PackReviewNotes | null; readOnly?: boolean }) =>
  renderToStaticMarkup(
    createElement(PackTree, {
      pack: syntheticPack(),
      review: over.review ?? null,
      readOnly: over.readOnly ?? false,
      busy: false,
      checked: new Set<string>(),
      onCheck: () => {},
      onChange: () => {},
    }),
  );

const notes = (reason: string): PackReviewNotes => ({
  linkReasons: [{ chapterNumber: "1", specPointId: "sp1", reason }],
  unsure: [],
  meta: null,
  checkedUnits: [],
});

test("a reason the model wrote is shown as text, never as HTML", () => {
  const out = show({
    review: notes('<img src=x onerror="alert(1)"><b>bold</b>'),
  });
  expect(out).not.toContain("<img");
  expect(out).not.toContain("<b>bold");
  expect(out).toContain("&lt;img src=x onerror=");
  expect(out).toContain("&lt;b&gt;bold&lt;/b&gt;");
});

test("a reason carries the AI badge, and only on the link it is about", () => {
  const out = show({ review: notes("Names the topic.") });
  expect(out.match(/aria-label="AI suggestion, not reviewed"/g)).toHaveLength(
    1,
  );
  expect(out).toContain("Why: Names the topic.");
});

test("an out-of-scope unit starts with its points hidden, an in-scope unit with them shown, in the pack's order", () => {
  for (const readOnly of [false, true]) {
    const out = show({ readOnly });
    // U1 Markets is in scope, U2 Firms is not
    expect(out).toContain('aria-label="Hide points of unit U1"');
    expect(out).toContain('aria-label="Show points of unit U2"');
    expect(out.indexOf("unit U1")).toBeLessThan(out.indexOf("unit U2"));
    expect(
      out.match(/role="treeitem" aria-selected="false" aria-level="2"/g),
    ).toHaveLength(6);
    expect(out).not.toContain("Invented point 7");
    expect(out).toContain("Invented point 6");
  }
});

test("a locked pack has no controls and no AI badge, but still shows every in-scope point and page", () => {
  const out = show({ readOnly: true, review: null });
  // the only buttons left are the ones that show and hide a unit's points
  expect(out.match(/<button/g)).toHaveLength(2);
  expect(out).not.toContain("Edit title");
  expect(out).not.toContain("Remove link");
  expect(out).not.toContain("Link chapter");
  expect(out).not.toContain("<input");
  expect(out).not.toContain("<select");
  expect(out).not.toContain("AI suggestion");
  // the out-of-scope unit's two points are one "Show points" away
  expect(
    out.match(/role="treeitem" aria-selected="false" aria-level="2"/g),
  ).toHaveLength(6);
  expect(out).toContain("Page 11");
});

test("a point linked to nothing says so in words", () => {
  const pack = syntheticPack();
  pack.chapters = pack.chapters.map((c) =>
    c.id === "ch5" ? { ...c, specPointIds: [] } : c,
  );
  const out = renderToStaticMarkup(
    createElement(PackTree, {
      pack,
      review: null,
      readOnly: false,
      busy: false,
      checked: new Set<string>(),
      onCheck: () => {},
      onChange: () => {},
    }),
  );
  expect(out).toContain("No chapter is linked to this point.");
});

test("a draft shows, for each linked chapter, its unit and a higher level only box she can change; a locked pack shows them as text", () => {
  const draft = show({});
  expect(draft).toContain('aria-label="Unit of chapter 1 (shown under 1.1)"');
  expect(draft).toContain(
    'aria-label="Chapter 6 is higher level only (shown under 1.6)"',
  );
  const locked = show({ readOnly: true });
  expect(locked).not.toContain("Unit of chapter 1");
  expect(locked).toContain("Filed under unit U1");
  expect(locked).toContain("Filed under unit U1, higher level only");
});
