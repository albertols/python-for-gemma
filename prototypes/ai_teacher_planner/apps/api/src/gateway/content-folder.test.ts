import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { contentPresentation, subTopicCode } from "./allowlist.ts";
import {
  createResourceGateway,
  type ResourceGateway,
} from "./resource-gateway.ts";

// Task B.6: her topic PowerPoints. Every folder and file name here is invented.

const seg = (p: string) => p.split("/");

describe("contentPresentation", () => {
  test("a presentation under a PP folder of <board>/1. Content names its topic folder (the one holding PP)", () => {
    expect(
      contentPresentation(seg("ibdp/1. Content/Unit 4/4.1 Intro/PP/a.pptx")),
    ).toEqual({
      board: "ibdp",
      topic: ["ibdp", "1. Content", "Unit 4", "4.1 Intro"],
      name: "a.pptx",
    });
    // files deeper inside PP belong to the same topic
    expect(
      contentPresentation(seg("ial/1. CONTENT/26 Topic/pp/Old/b.KEY"))?.topic,
    ).toEqual(["ial", "1. CONTENT", "26 Topic"]);
  });

  test("only .pptx, .ppt, .key and .pdf; never an Office lock file or a hidden file", () => {
    for (const name of ["a.pptx", "a.ppt", "a.key", "a.pdf", "A.PDF"])
      expect(
        contentPresentation(seg(`igcse/1. Content/30 T/PP/${name}`)),
        name,
      ).not.toBeNull();
    for (const name of ["a.docx", "a.xlsx", "a.png", "~$a.pptx", "._a.pptx"])
      expect(
        contentPresentation(seg(`igcse/1. Content/30 T/PP/${name}`)),
        name,
      ).toBeNull();
  });

  test("outside <board>/1. Content/<topic>/PP it is nothing", () => {
    for (const p of [
      "ibdp/1. Content/PP/a.pptx", // no topic folder
      "ibdp/1. Content/4.1 Intro/a.pptx", // not under PP
      "ibdp/1. Content/4.1 Intro/Planning/a.pptx",
      "ibdp/Planning/4.1 Intro/PP/a.pptx",
      "other/1. Content/4.1 Intro/PP/a.pptx",
      "ibdp/2. Content/4.1 Intro/PP/a.pptx",
      "ibdp/1. Content/4.1 Intro/PP", // the folder itself
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });

  test("a denied folder name anywhere on the path wins", () => {
    for (const p of [
      "ial/1. Content/Unit 4 Assessments/student1/PP/work.pptx",
      "ial/1. Content/Mock Exams/PP/a.pptx",
      "ial/1. Content/4.1 Intro/PP/Feedback/a.pptx",
      "ibdp/1. Content/IA 2026/PP/a.pptx",
      "ibdp/1. Content/EE/PP/a.pptx",
      "ibdp/1. Content/Reports/4.1 Intro/PP/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });
});

describe("subTopicCode", () => {
  test("the dotted code a folder name starts with", () => {
    expect(subTopicCode("4.1 Intro to Marketing")).toBe("4.1");
    expect(subTopicCode("4.10 Big topic")).toBe("4.10");
    expect(subTopicCode("4.1. Intro")).toBe("4.1");
    expect(subTopicCode("1.2.3 Deep")).toBe("1.2.3");
    expect(subTopicCode("4.1")).toBe("4.1");
    expect(subTopicCode("4.1-Intro")).toBe("4.1");
  });

  test("no code: a plain number, words first, or a name", () => {
    for (const name of [
      "26 Topic",
      "Topic 4.1",
      "Unit 4",
      "student1",
      "",
      "4.",
      ".4",
    ])
      expect(subTopicCode(name), name).toBeNull();
  });
});

describe("gateway presentations", () => {
  let base: string;
  let root: string;
  let gw: ResourceGateway;
  const put = (rel: string, text = "slides") => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), "content-folder-"));
    root = path.join(base, "resources");
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(base, "outside.pptx"), "outside");
    for (const rel of [
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 slides.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/Old/4.1 old.ppt",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/~$4.1 slides.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/notes.docx",
      "ibdp/1. Content/Unit 4/4.1 Intro/Planning/plan.docx",
      "ibdp/1. Content/Unit 4/4.1 Intro/Exam Practice/q.pdf",
      "ibdp/1. Content/Unit 4/4.2 Next/PP/4.2.pdf",
      "ibdp/1. Content/PP/loose.pptx",
      "ial/1. Content/Y13/26 Topic/PP/26 TEACHER.pptx",
      "ial/1. Content/Y13/Unit 4 Assessments/student1/PP/work.pptx",
      "ial/1. Content/Y13/Mock Exams/PP/a.pptx",
      "ial/1. Content/Y13/26 Topic/PP/Feedback/f.pptx",
      "ibdp/IA/IA 2026/student1/PP/draft.pptx",
      "ibdp/Planning/4.1 Intro/PP/x.pptx",
    ])
      put(rel);
    // a link out of the root, and a link to a denied folder, from inside a PP folder
    fs.symlinkSync(
      path.join(base, "outside.pptx"),
      path.join(root, "ibdp/1. Content/Unit 4/4.2 Next/PP/out.pptx"),
    );
    fs.symlinkSync(
      path.join(root, "ial/1. Content/Y13/Mock Exams/PP"),
      path.join(root, "ibdp/1. Content/Unit 4/4.2 Next/PP/to-mock"),
    );
    // a link that loops back up
    fs.symlinkSync(
      path.join(root, "ibdp/1. Content/Unit 4"),
      path.join(root, "ibdp/1. Content/Unit 4/4.2 Next/PP/loop"),
    );
    gw = createResourceGateway(root);
  });
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  test("lists every presentation under a topic's PP folder, with its size and modified time, sorted", async () => {
    const found = await gw.presentations();
    expect(found.map((f) => f.path)).toEqual([
      "ial/1. Content/Y13/26 Topic/PP/26 TEACHER.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 slides.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/Old/4.1 old.ppt",
      "ibdp/1. Content/Unit 4/4.2 Next/PP/4.2.pdf",
    ]);
    expect(found[1]).toMatchObject({ size: 6 });
    expect(found[1]?.modifiedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  test("no denied folder, no link out of the root and no other kind of file is ever listed", async () => {
    const paths = (await gw.presentations()).map((f) => f.path).join("\n");
    for (const never of [
      "Assessments",
      "student1",
      "Mock",
      "Feedback",
      "IA",
      "outside",
      "out.pptx",
      "to-mock",
      "loop",
      "~$",
      "notes.docx",
      "Planning",
      "Exam Practice",
      "loose",
    ])
      expect(paths, never).not.toContain(never);
  });

  test("every file it lists can be read through the gateway", async () => {
    for (const f of await gw.presentations())
      expect((await gw.read(f.path)).length).toBe(f.size);
  });

  test("no resources folder means no presentations, not an error", async () =>
    expect(
      await createResourceGateway(path.join(base, "missing")).presentations(),
    ).toEqual([]));
});
