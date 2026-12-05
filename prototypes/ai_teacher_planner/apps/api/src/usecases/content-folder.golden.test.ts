import { describe, expect, test } from "vitest";
import { loadConfig } from "../config.ts";
import {
  contentPresentation,
  isDeniedFolderName,
  isShownPathSegment,
  subTopicCode,
  topicNumber,
} from "../gateway/allowlist.ts";
import {
  createResourceGateway,
  type ResourceEntry,
} from "../gateway/resource-gateway.ts";

// Runs only where her resources folder is on disk (never in CI). Her folder is
// walked through the gateway and nothing else; this test asserts and prints
// counts only, never a file name, a folder name or a path: folders there can be
// named after students (ADR-011).
const gateway = createResourceGateway(
  loadConfig({ PLANNER_DATA_DIR: "/unused" }).resourcesDir,
);
const files = await gateway.presentations().catch(() => []);

/** Every allowlisted file under `<board>/1. Content`, as segments, walked through the gateway's own list. */
async function contentFiles(): Promise<string[][]> {
  const out: string[][] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 32) return;
    let entries: ResourceEntry[];
    try {
      entries = await gateway.list(dir);
    } catch {
      return;
    }
    for (const e of entries)
      if (e.kind === "dir") await walk(`${dir}/${e.name}`, depth + 1);
      else out.push(`${dir}/${e.name}`.split("/"));
  }
  for (const board of ["ial", "ibdp", "igcse"])
    await walk(`${board}/1. Content`, 0);
  return out;
}
const PRESENTATION = /^(?![~.]).+\.(pptx|ppt|key|pdf)$/i;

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

  test("how many presentations the stricter rules leave out (below a subfolder of PP; a topic or a folder above it not named by number, course or unit)", async () => {
    const all = await contentFiles();
    const underPp = all.filter((segs) => {
      const pp = segs.findIndex(
        (s, i) => i >= 3 && i < segs.length - 1 && s.toLowerCase() === "pp",
      );
      return pp !== -1 && PRESENTATION.test(segs.at(-1) ?? "");
    });
    const belowSubfolder = underPp.filter((segs) => {
      const pp = segs.findIndex((s, i) => i >= 3 && s.toLowerCase() === "pp");
      return segs.length - 2 > pp;
    }).length;
    const directInPp = underPp.filter(
      (segs) => segs.at(-2)?.toLowerCase() === "pp",
    );
    const leftOutByNames = directInPp.filter(
      (segs) => contentPresentation(segs) === null,
    ).length;
    // topic folders (holding a PP with files directly in it), by why they are in or out
    const topics = new Map<string, string[]>();
    for (const segs of directInPp)
      topics.set(segs.slice(0, -2).join("/"), segs.slice(0, -2));
    let offered = 0;
    let refusedTopicName = 0;
    let refusedFolderAbove = 0;
    for (const topic of topics.values()) {
      if (topicNumber(topic.at(-1) ?? "") === null) refusedTopicName++;
      else if (!topic.slice(2, -1).every(isShownPathSegment))
        refusedFolderAbove++;
      else offered++;
    }
    console.info(
      `files under a PP folder ${underPp.length}: left out below a subfolder of PP ${belowSubfolder}, directly in PP but left out by a folder name ${leftOutByNames}, indexed ${files.length}`,
    );
    console.info(
      `topic folders ${topics.size}: offered ${offered}, refused for the topic's own name ${refusedTopicName}, refused for a folder above it ${refusedFolderAbove}`,
    );
    expect(belowSubfolder + leftOutByNames + files.length).toBe(underPp.length);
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
