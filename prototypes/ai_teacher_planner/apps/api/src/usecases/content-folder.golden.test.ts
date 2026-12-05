import { describe, expect, test } from "vitest";
import { loadConfig } from "../config.ts";
import {
  contentPresentation,
  isDeniedFolderName,
  subTopicCode,
} from "../gateway/allowlist.ts";
import { createResourceGateway } from "../gateway/resource-gateway.ts";

// Runs only where her resources folder is on disk (never in CI). Her folder is
// walked through the gateway and nothing else; this test asserts and prints
// counts only, never a file name, a folder name or a path: folders there can be
// named after students (ADR-011).
const gateway = createResourceGateway(
  loadConfig({ PLANNER_DATA_DIR: "/unused" }).resourcesDir,
);
const files = await gateway.presentations().catch(() => []);

describe.skipIf(files.length === 0)("her real topic presentations", () => {
  test("no denied folder is on any path, and every path is a content presentation", () => {
    const denied = files.filter((f) =>
      f.path.split("/").slice(0, -1).some(isDeniedFolderName),
    ).length;
    const notPresentation = files.filter(
      (f) => contentPresentation(f.path.split("/")) === null,
    ).length;
    console.info(
      `presentations ${files.length}, on a denied folder ${denied}, not a content presentation ${notPresentation}`,
    );
    expect(denied).toBe(0);
    expect(notPresentation).toBe(0);
  });

  test("how many topic folders each board has, and how many start with a sub-topic code", () => {
    for (const board of ["ibdp", "ial", "igcse"]) {
      const topics = new Map<string, number>();
      for (const f of files) {
        const p = contentPresentation(f.path.split("/"));
        if (p === null || p.board.toLowerCase() !== board) continue;
        const key = p.topic.join("/");
        topics.set(key, (topics.get(key) ?? 0) + 1);
      }
      const names = [...topics.keys()].map((k) => k.split("/").at(-1) ?? "");
      const coded = names.filter((n) => subTopicCode(n) !== null).length;
      const number = names.filter(
        (n) => subTopicCode(n) === null && /^\d/.test(n),
      ).length;
      const codes = new Set(names.map(subTopicCode).filter((c) => c !== null))
        .size;
      console.info(
        `${board}: topic folders ${topics.size}, with a sub-topic code ${coded} (${codes} different codes), starting with a plain number ${number}, other ${topics.size - coded - number}, files ${[...topics.values()].reduce((a, b) => a + b, 0)}`,
      );
    }
    expect(files.length).toBeGreaterThan(0);
  });
});
