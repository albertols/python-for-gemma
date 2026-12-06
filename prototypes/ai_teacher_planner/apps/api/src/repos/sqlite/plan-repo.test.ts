import { type PlanRevision, sequence } from "@planner/domain";
import { paceWorld } from "@planner/fixtures";
import { expect, test } from "vitest";
import { migratedDb } from "../../test-support.ts";
import { createRepos } from "./index.ts";

test("a revision comes back exactly as stored, the head moves, and undo points back at the parent", () => {
  const repos = createRepos(migratedDb());
  repos.courses.seed([
    { id: "ial-business-u4", title: "IAL", board: "IAL", revisionWeeks: 2 },
  ]);
  const snapshot = sequence(paceWorld());
  const r1: PlanRevision = {
    id: "r1",
    planId: "ial-business-u4",
    parentId: null,
    label: "First plan",
    createdAt: "2026-10-26T09:00:00.000Z",
    snapshot,
  };
  const r2 = { ...r1, id: "r2", parentId: "r1", label: "Re-plan" };
  expect(repos.plans.head("ial-business-u4")).toBeNull();
  expect(repos.plans.heads()).toEqual([]);
  repos.plans.insertHead(r1, "ial-business-u4", {});
  const replaced = {
    pins: {
      before: [],
      after: [
        {
          id: "p1",
          groupId: "13 1",
          lessonId: "ch1#2",
          kind: "slot" as const,
          slotKey: "13 1|2026-11-23|2",
        },
      ],
    },
  };
  repos.plans.insertHead(r2, "ial-business-u4", replaced);
  expect(repos.plans.head("ial-business-u4")).toEqual(r2);
  expect(repos.plans.get("r1")).toEqual(r1);
  expect(repos.plans.heads().map((r) => r.id)).toEqual(["r2"]);
  expect(repos.plans.redoOffer("ial-business-u4")).toBeNull();
  repos.plans.setHead("ial-business-u4", "r1", "r2");
  expect(repos.plans.redoOffer("ial-business-u4")?.id).toBe("r2");
  expect(repos.plans.head("ial-business-u4")).toEqual(r1);
  // a new head clears what redo would offer
  repos.plans.insertHead(
    { ...r2, id: "r3", parentId: "r1", label: "Newer" },
    "ial-business-u4",
    {},
  );
  expect(repos.plans.redoOffer("ial-business-u4")).toBeNull();
  expect(repos.plans.get("nope")).toBeNull();
  // what each revision's change replaced in the course's decisions, for undo (F.4)
  expect(repos.plans.decisionsOf("r1")).toEqual({});
  expect(repos.plans.decisionsOf("r2")).toEqual(replaced);
  expect(repos.plans.decisionsOf("nope")).toBeNull();
});
