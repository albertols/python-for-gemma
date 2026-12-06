import { describe, expect, test } from "vitest";
import { loadConfig } from "../config.ts";
import {
  CHAPTER_FOLDER_FILE,
  contentPresentation,
  hasDeniedFolder,
  isChapterFolderPresentation,
  isPresentationFolder,
  isShownPathSegment,
  subTopicCode,
  topicNumber,
} from "../gateway/allowlist.ts";
import {
  createResourceGateway,
  type ResourceEntry,
} from "../gateway/resource-gateway.ts";
import { buildIndex } from "./content-folder.ts";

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
      hasDeniedFolder(f.path.split("/"), "file"),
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
        (s, i) => i >= 3 && i < segs.length - 1 && isPresentationFolder(s),
      );
      return pp !== -1 && PRESENTATION.test(segs.at(-1) ?? "");
    });
    const belowSubfolder = underPp.filter((segs) => {
      const pp = segs.findIndex((s, i) => i >= 3 && isPresentationFolder(s));
      return segs.length - 2 > pp;
    }).length;
    const directInPp = underPp.filter((segs) =>
      isPresentationFolder(segs.at(-2) ?? ""),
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
    // the folders above a topic that fail the word rule, and how many different words outside the list they hold (counts only)
    const failingFolders = new Set<string>();
    const failingDepths = new Map<number, number>();
    const outsideWords = new Set<string>();
    for (const topic of topics.values()) {
      if (topicNumber(topic.at(-1) ?? "") === null) refusedTopicName++;
      else if (!topic.slice(2, -1).every(isShownPathSegment)) {
        refusedFolderAbove++;
        topic.slice(2, -1).forEach((seg, i) => {
          if (isShownPathSegment(seg)) return;
          const key = topic.slice(0, 3 + i).join("/");
          if (!failingFolders.has(key))
            failingDepths.set(i + 1, (failingDepths.get(i + 1) ?? 0) + 1);
          failingFolders.add(key);
          for (const w of seg.normalize("NFC").split(/[^\p{L}\p{N}]+/u))
            if (w !== "" && !isShownPathSegment(w)) outsideWords.add(w);
        });
      } else offered++;
    }
    const indexedInPp = files.filter((f) =>
      isPresentationFolder(f.path.split("/").at(-2) ?? ""),
    ).length;
    console.info(
      `files under a PP folder ${underPp.length}: left out below a subfolder of PP ${belowSubfolder}, directly in PP but left out by a folder name ${leftOutByNames}, indexed ${indexedInPp} (of ${files.length} indexed in all)`,
    );
    console.info(
      `topic folders ${topics.size}: offered ${offered}, refused for the topic's own name ${refusedTopicName}, refused for a folder above it ${refusedFolderAbove}`,
    );
    console.info(
      `folders above a topic that fail the word rule ${failingFolders.size} (by depth below 1. Content: ${[
        ...failingDepths,
      ]
        .sort((a, b) => a[0] - b[0])
        .map(([d, n]) => `${d}: ${n}`)
        .join(
          ", ",
        )}), with ${outsideWords.size} different words outside FOLDER_WORDS`,
    );
    expect(belowSubfolder + leftOutByNames + indexedInPp).toBe(underPp.length);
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

  test("Task B.6b: chapter folders named with C, PowerPoints with no PP folder, and chapter numbers with two folders", () => {
    const direct = files.filter((f) =>
      isChapterFolderPresentation(f.path.split("/")),
    );
    // every file offered with no PP folder is a PowerPoint or Keynote, with no PP folder on its path
    const notPowerPoint = direct.filter(
      (f) =>
        !CHAPTER_FOLDER_FILE.test(f.path.split("/").at(-1) ?? "") ||
        f.path
          .split("/")
          .slice(0, -1)
          .some((s) => isPresentationFolder(s)),
    ).length;
    const index = buildIndex(files);
    for (const board of ["ibdp", "ial", "igcse"]) {
      const mine = index.filter((f) => f.board === board);
      const name = (f: { path: string }) => f.path.split("/").at(-1) ?? "";
      const marked = mine.filter(
        (f) => topicNumber(name(f)) !== null && !/^[0-9]/.test(name(f)),
      ).length;
      const directFiles = direct.filter((f) =>
        f.path.toLowerCase().startsWith(`${board}/`),
      ).length;
      const withDirect = mine.filter((f) =>
        f.files.some((x) => x.path.split("/").at(-2) === name(f)),
      ).length;
      const onlyDirect = mine.filter((f) =>
        f.files.every((x) => x.path.split("/").at(-2) === name(f)),
      ).length;
      const byNumber = new Map<number, number>();
      for (const f of mine)
        if (f.code === null && /^[0-9]{1,2}$/.test(f.number))
          byNumber.set(
            Number(f.number),
            (byNumber.get(Number(f.number)) ?? 0) + 1,
          );
      const doubled = [...byNumber.values()].filter((n) => n > 1).length;
      console.info(
        `${board}: folders offered ${mine.length}, named with C/Ch/Chapter ${marked}, holding PowerPoints with no PP folder ${withDirect} (only those ${onlyDirect}), such files ${directFiles}, plain chapter numbers ${byNumber.size}, numbers with two or more folders ${doubled}`,
      );
    }
    console.info(
      `offered with no PP folder ${direct.length}, of which not a PowerPoint or under a PP folder ${notPowerPoint}`,
    );
    expect(notPowerPoint).toBe(0);
  });
});
