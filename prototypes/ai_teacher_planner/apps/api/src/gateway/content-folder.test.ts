import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  contentPresentation,
  isShownPathSegment,
  subTopicCode,
  topicNumber,
} from "./allowlist.ts";
import {
  createResourceGateway,
  ResourceDenied,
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
    expect(
      contentPresentation(seg("ial/1. CONTENT/26 Topic/pp/b.KEY"))?.topic,
    ).toEqual(["ial", "1. CONTENT", "26 Topic"]);
  });

  test("only files directly inside PP: never a file in any folder below it (it could be named after a student)", () => {
    for (const p of [
      "ibdp/1. Content/4.1 Topic/PP/student1/x.pptx",
      "ibdp/1. Content/4.1 Topic/PP/Old/x.pptx",
      "ibdp/1. Content/4.1 Topic/PP/4.1 more/x.pptx",
      "ibdp/1. Content/4.1 Topic/PP/a/b/x.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });

  test("the topic folder must start with a chapter or sub-topic number, never a year or a name", () => {
    for (const topic of ["4.1 Intro", "26 Topic", "4.10 Ten", "30", "5 Five"])
      expect(
        contentPresentation(seg(`ial/1. Content/${topic}/PP/a.pptx`)),
        topic,
      ).not.toBeNull();
    for (const topic of [
      "2025 student1",
      "2026",
      "123 Topic",
      "student1",
      "Revision ideas",
      "26Topic",
    ])
      expect(
        contentPresentation(seg(`ial/1. Content/${topic}/PP/a.pptx`)),
        topic,
      ).toBeNull();
  });

  test("every folder between 1. Content and the topic folder must be a course or unit folder, or numbered", () => {
    for (const p of [
      "ibdp/1. Content/Y12/Unit 4/4.1 Intro/PP/a.pptx",
      "ial/1. Content/Y13 Content/Unit 4 Global Business/Content/26 Topic/PP/a.pptx",
      "igcse/1. Content/Y11 Content/Unit 3/30/PP/a.pptx",
      "ibdp/1. Content/Year 1/Theme 2/2.1 Intro/PP/a.pptx",
      "ibdp/1. Content/4 Marketing/4.1 Intro/PP/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).not.toBeNull();
    for (const p of [
      "ibdp/1. Content/student1/4.1 Intro/PP/a.pptx",
      "ibdp/1. Content/Y12/student1/4.1 Intro/PP/a.pptx",
      "ial/1. Content/2025 student1/26 Topic/PP/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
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

describe("topicNumber and isShownPathSegment", () => {
  test("a chapter or sub-topic number: one or two digits, maybe a dot and one or two more", () => {
    expect(topicNumber("26 Trading blocs")).toBe("26");
    expect(topicNumber("4.1 Intro")).toBe("4.1");
    expect(topicNumber("4.10-Ten")).toBe("4.10");
    expect(topicNumber("7")).toBe("7");
    // a range of two chapters is one topic folder; its first number counts
    expect(topicNumber("35-36 Two chapters")).toBe("35");
    for (const name of [
      "2025 Name",
      "123 Topic",
      "Topic 4",
      "26Topic",
      "26Émilie",
      "4.1Émilie",
      "12.05.2025 Trip",
      "05-12-2025 Trip",
      "12/05/2025",
      "1.2.3 Deep",
      "",
    ])
      expect(topicNumber(name), name).toBeNull();
  });

  test("a course or unit folder name, or a numbered one, is shown; anything else is not", () => {
    for (const name of [
      "Y13 Content",
      "Year 1",
      "Unit 4 Global Business",
      "Unit 4 Marketing",
      "Y12 IB Content",
      "Content",
      "Theme 2",
      "HL",
      "4 Marketing",
      "Intro to Finance",
      "Human Resources",
      "Accounts in Business",
    ])
      expect(isShownPathSegment(name), name).toBe(true);
    // every word must be a number, a year (Y13) or a course, unit or subject word
    for (const name of [
      "An",
      "Unit 4 An",
      "Law",
      "Cash",
      "student1",
      "2025 student1",
      "Old",
      "Misc",
      "Year 12 Maria",
      "Unit 4 Maria",
      "Maria Business",
      "12 Maria",
      "Paper 1 Maria",
      "Slávka",
      "Ibáñez",
      "Unité 4",
      "12.05.2025 Unit",
      "",
    ])
      expect(isShownPathSegment(name), name).toBe(false);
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
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/student1 pitch.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/PP/nested.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/Planning/nested.docx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/Exam Practice/nested.pdf",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 b.ppt",
      "ibdp/1. Content/2025 student1/PP/x.pptx",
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
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 b.ppt",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 slides.pptx",
      "ibdp/1. Content/Unit 4/4.2 Next/PP/4.2.pdf",
    ]);
    expect(found[2]).toMatchObject({ size: 6 });
    expect(found[2]?.modifiedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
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
      "Old",
      "2025",
    ])
      expect(paths, never).not.toContain(never);
  });

  test("read and list refuse a file or folder below PP: the allowlist itself stops at PP", async () => {
    const below =
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/student1 pitch.pptx";
    expect(gw.isAllowed(below)).toBe(false);
    await expect(gw.read(below)).rejects.toBeInstanceOf(ResourceDenied);
    await expect(
      gw.read("ibdp/1. Content/Unit 4/4.1 Intro/PP/Old/4.1 old.ppt"),
    ).rejects.toBeInstanceOf(ResourceDenied);
    const names = (await gw.list("ibdp/1. Content/Unit 4/4.1 Intro/PP")).map(
      (e) => e.name,
    );
    expect(names).toContain("4.1 slides.pptx");
    expect(names).not.toContain("student1");
    expect(names).not.toContain("Old");
    await expect(
      gw.list("ibdp/1. Content/Unit 4/4.1 Intro/PP/student1"),
    ).rejects.toBeInstanceOf(ResourceDenied);
  });

  test("nothing below a subfolder of PP is allowed, not even another PP, Planning or Exam Practice folder", async () => {
    for (const p of [
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/PP/nested.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/Planning/nested.docx",
      "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/Exam Practice/nested.pdf",
    ]) {
      expect(gw.isAllowed(p), p).toBe(false);
      await expect(gw.read(p), p).rejects.toBeInstanceOf(ResourceDenied);
    }
    const names = (await gw.list("ibdp/1. Content/Unit 4/4.1 Intro/PP")).map(
      (e) => e.name,
    );
    expect(names).not.toContain("student1");
    for (const dir of ["student1", "student1/PP", "student1/Planning"])
      await expect(
        gw.list(`ibdp/1. Content/Unit 4/4.1 Intro/PP/${dir}`),
        dir,
      ).rejects.toBeInstanceOf(ResourceDenied);
    expect(
      (await gw.presentations()).map((f) => f.path).join("\n"),
    ).not.toContain("nested");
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
