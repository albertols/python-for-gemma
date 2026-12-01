import { expect, test } from "vitest";
import {
  elsewhereText,
  lockBlockText,
  needsText,
  reviewedText,
  topicHeading,
} from "./hl-map-model.ts";

const titles = new Map([
  ["k1", "Introduction"],
  ["k2", "Final accounts"],
  ["k3", "Ratios"],
]);

test("what a topic needs first, by title, in plain words", () => {
  expect(needsText([], titles)).toBe("Needs nothing first.");
  expect(needsText(["k2"], titles)).toBe("Needs Final accounts first.");
  expect(needsText(["k2", "k3"], titles)).toBe(
    "Needs Final accounts and Ratios first.",
  );
  expect(needsText(["k1", "k2", "k3"], titles)).toBe(
    "Needs Introduction, Final accounts and Ratios first.",
  );
  // an id the scheme no longer has is shown as it is, never dropped
  expect(needsText(["gone"], titles)).toBe("Needs gone first.");
});

test("a topic's heading carries its syllabus code when it has one", () => {
  expect(topicHeading({ code: "2.5", title: "Debt" })).toBe("2.5 · Debt");
  expect(topicHeading({ code: "", title: "Paper 3 preparation" })).toBe(
    "Paper 3 preparation",
  );
});

test("what she did with a suggestion, and why the map cannot be locked yet", () => {
  expect(reviewedText("accepted")).toBe("You accepted Claude's suggestion.");
  expect(reviewedText("edited")).toBe(
    "You changed Claude's suggestion before keeping it.",
  );
  expect(reviewedText("rejected")).toBe("You rejected Claude's suggestion.");
  expect(lockBlockText(1)).toBe(
    "Review every suggestion before you lock the map: 1 suggestion is waiting.",
  );
  expect(lockBlockText(3)).toBe(
    "Review every suggestion before you lock the map: 3 suggestions are waiting.",
  );
});

test("suggestions for topics no longer on the map are pointed to the AI activity", () => {
  expect(elsewhereText(0)).toBeNull();
  expect(elsewhereText(1)).toBe(
    "1 of them is for a topic no longer on the map: review it in AI activity.",
  );
  expect(elsewhereText(2)).toBe(
    "2 of them are for topics no longer on the map: review them in AI activity.",
  );
});
