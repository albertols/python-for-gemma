import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  contentPresentation,
  isAllowedSegments,
  isAssessmentOfChapterTitle,
  isDeniedFolderName,
  isShownPathSegment,
  subTopicCode,
  topicNumber,
  topicNumbers,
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
      "ibdp/1. Content/4.1 Intro/a.pdf", // a PDF not under PP (a PowerPoint directly there is one: Task B.6b)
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

const U4 = "ial/1. Content/Y13 Content/Unit 4 Global Business/Content";

describe("Task B.6b: a chapter folder named with C, and PowerPoints directly in a chapter folder", () => {
  test("a C, Ch or Chapter right before the number counts as the chapter's number", () => {
    for (const [name, n] of [
      ["C27 Trade", "27"],
      ["C31", "31"],
      ["c28 Topic", "28"],
      ["Ch27 Trade", "27"],
      ["Ch 27 Trade", "27"],
      ["CH 9", "9"],
      ["Chapter 30 Topic", "30"],
      ["chapter30", "30"],
      ["C4.1 Intro", "4.1"],
      ["C35-36 Two chapters", "35"],
      ["C35-C36 Two chapters", "35"],
    ] as const)
      expect(topicNumber(name), name).toBe(n);
  });

  test("no other letter or word before the number, no space after a lone C, and the number rule is unchanged", () => {
    for (const name of [
      "A27 Topic",
      "B27",
      "X27 Topic",
      "D 27",
      "Cc27",
      "Chap 27",
      "Chapters 27",
      "Cara 27",
      "C 27 Topic",
      "Ch  27",
      "C-27",
      "C.27",
      "C2025 Trip",
      "Chapter 2025",
      "C123 Topic",
      "C27Maria",
      "C27Émilie",
      "C12.05.2025 Trip",
      "C05-12-2025 Trip",
      "C1.2.3 Deep",
      "Ç27",
      "C",
    ])
      expect(topicNumber(name), name).toBeNull();
  });

  test("a C-named chapter folder holding a PP folder is a topic folder", () => {
    expect(
      contentPresentation(seg(`${U4}/2/C27 Trade/PP/a.pptx`))?.topic.at(-1),
    ).toBe("C27 Trade");
  });

  test("a .pptx, .ppt or .key directly in a number-led chapter folder is one; its topic is that folder", () => {
    expect(contentPresentation(seg(`${U4}/2/C28 Topic/a.pptx`))).toEqual({
      board: "ial",
      topic: seg(`${U4}/2/C28 Topic`),
      name: "a.pptx",
    });
    for (const p of [
      `${U4}/3/33 Topic/b.ppt`,
      `${U4}/3/33 Topic/c.KEY`,
      `${U4}/4/37/d.pptx`,
      "igcse/1. Content/30 T/e.pptx",
      "ibdp/1. Content/Unit 4/4.1 Intro/f.pptx",
    ])
      expect(contentPresentation(seg(p)), p).not.toBeNull();
  });

  test("never a PDF, a Word or other file beside it, a lock file or a hidden file", () => {
    for (const name of [
      "a.pdf",
      "a.docx",
      "a.doc",
      "a.xlsx",
      "a.png",
      "~$a.pptx",
      "._a.pptx",
    ])
      expect(
        contentPresentation(seg(`${U4}/3/33 Topic/${name}`)),
        name,
      ).toBeNull();
  });

  test("never a PowerPoint in a folder below the chapter folder that is not PP (it could be named after a student)", () => {
    for (const p of [
      `${U4}/3/33 Topic/Old/a.pptx`,
      `${U4}/3/33 Topic/student1/a.pptx`,
      `${U4}/3/33 Topic/Revision ideas/a.pptx`,
      `${U4}/3/33 Topic/2025 student1/a.pptx`,
      `${U4}/3/33 Topic/Planning/a.pptx`,
      `${U4}/3/33 Topic/Exam Practice/a.pptx`,
      `${U4}/3/33 Topic/PP/student1/a.pptx`,
      `${U4}/3/33 Topic/PP/12 Topic/a.pptx`,
      `${U4}/3/33 Topic/PP/PP/a.pptx`,
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });

  test("never directly in a folder that is not number-led, nor with a folder above it that is not a course, unit or number", () => {
    for (const p of [
      `${U4}/3/student1/a.pptx`,
      `${U4}/3/Revision ideas/a.pptx`,
      `${U4}/3/2025 student1/a.pptx`,
      `${U4}/3/B33 Topic/a.pptx`,
      `${U4}/3/C 33 Topic/a.pptx`,
      `${U4}/3/33Topic/a.pptx`,
      `${U4}/a.pptx`,
      "ial/1. Content/a.pptx",
      "ial/1. Content/student1/33 Topic/a.pptx",
      "ial/1. Content/Y13 Maria/33 Topic/a.pptx",
      "ial/Planning/33 Topic/a.pptx",
      "ial/2. Content/33 Topic/a.pptx",
      "other/1. Content/33 Topic/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });

  test("a denied folder name anywhere on the path still wins", () => {
    for (const p of [
      `${U4}/3/33 Mock Exams/a.pptx`,
      `${U4}/3/33 Feedback/a.pptx`,
      "ial/1. Content/Unit 4 Assessments/33 Topic/a.pptx",
      "ial/1. Content/IA/33 Topic/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });
});

describe("Task B.6b follow-up: the topic-folder words her IAL folder uses", () => {
  test("markets, expansion, industries and companies are folder words; a name beside them still is not", () => {
    for (const name of [
      "2 Global Markets and Business Expansion",
      "4 Global Industries and Companies",
      "Markets",
      "Expansion",
    ])
      expect(isShownPathSegment(name), name).toBe(true);
    for (const name of [
      "4 Industries Maria",
      "Maria Companies",
      "2 Markets Émilie",
      "Market",
      "Industry",
      "Company",
    ])
      expect(isShownPathSegment(name), name).toBe(false);
  });

  test("a C-named chapter folder and a chapter folder with no PP folder below such a topic folder are offered", () => {
    for (const p of [
      `${U4}/2 Global Markets and Business Expansion/C27 Blocs/PP/a.pptx`,
      `${U4}/2 Global Markets and Business Expansion/C28 Topic/a.pptx`,
      `${U4}/4 Global Industries and Companies/37 Topic/a.pptx`,
    ])
      expect(contentPresentation(seg(p)), p).not.toBeNull();
    expect(
      contentPresentation(seg(`${U4}/4 Industries Maria/37 Topic/a.pptx`)),
    ).toBeNull();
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

describe("gateway presentations, Task B.6b: C-named chapter folders and PowerPoints with no PP folder", () => {
  let base: string;
  let root: string;
  let gw: ResourceGateway;
  const put = (rel: string, text = "slides") => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  const offered = [
    `${U4}/1/27 Trade/PP/27 a.pptx`,
    `${U4}/2/C27 Blocs/PP/C27 b.pptx`,
    `${U4}/2/C28 Topic/C28 c.pptx`,
    `${U4}/3/33 Topic/33 d.ppt`,
    `${U4}/3/33 Topic/33 e.key`,
    `${U4}/4/37 Topic/37 f.pptx`,
  ];
  const refused = [
    // beside an offered PowerPoint: not a presentation the rule takes
    `${U4}/3/33 Topic/33 handout.pdf`,
    `${U4}/3/33 Topic/33 notes.docx`,
    `${U4}/3/33 Topic/~$33 d.pptx`,
    // in a subfolder of a chapter folder that is not PP
    `${U4}/3/33 Topic/Old/33 old.pptx`,
    `${U4}/3/33 Topic/student1/student1 pitch.pptx`,
    `${U4}/4/37 Topic/PP/student1/student1 work.pptx`,
    // directly in a folder that is not number-led
    `${U4}/3/Revision ideas/ideas.pptx`,
    `${U4}/3/student1/student1 talk.pptx`,
    `${U4}/3/B33 Topic/b33.pptx`,
    `${U4}/3/2025 student1/old.pptx`,
    // a denied folder
    `${U4}/3/33 Mock Exams/mock.pptx`,
  ];
  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), "content-folder-b6b-"));
    root = path.join(base, "resources");
    fs.mkdirSync(root);
    for (const rel of [...offered, ...refused]) put(rel);
    gw = createResourceGateway(root);
  });
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  test("lists the PowerPoints of C-named chapter folders and those directly in a chapter folder, and nothing else", async () => {
    expect((await gw.presentations()).map((f) => f.path)).toEqual(
      [...offered].sort(),
    );
  });

  test("read allows exactly those files; everything beside them or below them is refused", async () => {
    for (const p of offered) {
      expect(gw.isAllowed(p), p).toBe(true);
      expect((await gw.read(p)).length, p).toBe(6);
    }
    for (const p of refused) {
      expect(gw.isAllowed(p), p).toBe(false);
      await expect(gw.read(p), p).rejects.toBeInstanceOf(ResourceDenied);
    }
  });

  test("list shows a chapter folder's PowerPoints, never the PDF, the Word file or a subfolder beside them", async () => {
    expect((await gw.list(`${U4}/3/33 Topic`)).map((e) => e.name)).toEqual([
      "33 d.ppt",
      "33 e.key",
    ]);
    for (const dir of [
      `${U4}/3/33 Topic/Old`,
      `${U4}/3/33 Topic/student1`,
      `${U4}/3/student1`,
      `${U4}/3/Revision ideas`,
    ])
      await expect(gw.list(dir), dir).rejects.toBeInstanceOf(ResourceDenied);
    const names = (await gw.list(`${U4}/3`)).map((e) => e.name);
    expect(names).toEqual(["33 Topic"]);
  });
});

// M6 gate follow-ups to B.6b. Every name is invented except the two textbook chapter titles she gave.
const GM = `${U4}/2. Global Markets & Business Expansion`;
const C28 = `${GM}/C28 Assessment of a Country as a Market`;
const C29 = `${GM}/C29 Assessment of a Country as a Production Location`;
const IG = "igcse/1. Content/Y11 Content/UNIT 2 PEOPLE IN BUSINESS";
const C2324 = `${IG}/23 & 24 Organisation Structure & Employees`;

describe("a number-led chapter folder whose title says 'Assessment of …'", () => {
  test("is offered, in PP or directly in it; the folder name alone is still a denied name", () => {
    for (const p of [
      `${C28}/PP/28 Assessment of a Country as a Market.pptx`,
      `${C29}/PP/29 Assessment of a Country as a Production Location.pptx`,
      `${U4}/3/28 Assessment of a Country as a Market/a.pptx`,
      `${U4}/3/Chapter 28 ASSESSMENT OF a country/PP/a.pptx`,
    ])
      expect(contentPresentation(seg(p)), p).not.toBeNull();
    expect(isDeniedFolderName("C28 Assessment of a Country as a Market")).toBe(
      true,
    );
  });

  test("every other assessment folder is still denied", () => {
    for (const chapter of [
      "Assessments",
      "Assessment 1",
      "Mock Assessment",
      "Assessment feedback",
      "28 Assessment",
      "28 Assessment of",
      "28 Assessments of a Country",
      "28 Assessment 1",
      "C28 Assessment feedback",
      "28 Reassessment of a Country",
      "28 Assessment of mock exams",
      "28 Assessment of reports",
      "28 Mock Assessment of a Country",
      "28 Assessment of a Country and an Assessment",
      "28 Assessment of a Country Feedback",
      "Assessment of students",
      "C Assessment of a Country",
    ]) {
      expect(
        contentPresentation(seg(`${U4}/3/${chapter}/PP/a.pptx`)),
        chapter,
      ).toBeNull();
      expect(
        contentPresentation(seg(`${U4}/3/${chapter}/a.pptx`)),
        chapter,
      ).toBeNull();
    }
  });

  test("only as the chapter folder itself: never above it, below PP, in another subfolder of it, or outside 1. Content", () => {
    for (const p of [
      `${U4}/28 Assessment of a Country/30 Topic/PP/a.pptx`,
      `${U4}/28 Assessment of a Country/30 Topic/a.pptx`,
      `${U4}/30 Topic/PP/28 Assessment of a Country/a.pptx`,
      `${C28}/PP/student1/a.pptx`,
      `${C28}/Old/a.pptx`,
      `${C28}/Planning/a.docx`,
      `${C28}/Exam Practice/a.pdf`,
      `${C28}/a.pdf`,
      "ial/Planning/28 Assessment of a Country/a.xlsx",
      "ial/28 Assessment of a Country/PP/a.pptx",
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });
});

describe("a PPs folder, like PP", () => {
  test("files directly in PPs are offered, in any letter case", () => {
    for (const p of [
      `${C2324}/PPs/23 Organization structure and employees TEACHER.pptx`,
      `${C2324}/PPs/CH 24 Departmental Functions TEACHER.pptx`,
      `${C2324}/pps/a.pdf`,
      `${C2324}/PPS/a.key`,
    ])
      expect(contentPresentation(seg(p)), p).not.toBeNull();
  });

  test("never below PPs, never a folder that only starts with PPs, never a denied folder", () => {
    for (const p of [
      `${C2324}/PPs/sub/a.pptx`,
      `${C2324}/PPs/student1/a.pptx`,
      `${C2324}/PPs/PP/a.pptx`,
      `${C2324}/PP/PPs/a.pptx`,
      `${C2324}/PPS student1/a.pptx`,
      `${C2324}/PPss/a.pptx`,
      `${C2324}/PPs/a.docx`,
      `${C2324}/PPs/~$a.pptx`,
      `${IG}/Mock Exams/PPs/a.pptx`,
      `${IG}/PPs/a.pptx`,
      `${C2324}/PPs/23 Topic/a.pptx`,
    ])
      expect(contentPresentation(seg(p)), p).toBeNull();
  });
});

describe("a chapter folder led by two chapter numbers", () => {
  test("'23 & 24', '23 and 24' and a range '35-36' give both numbers; anything else one", () => {
    for (const [name, numbers] of [
      ["23 & 24 Organisation Structure & Employees", ["23", "24"]],
      ["23&24 Topic", ["23", "24"]],
      ["23 and 24 Topic", ["23", "24"]],
      ["23 AND 24", ["23", "24"]],
      ["C23 & 24 Topic", ["23", "24"]],
      ["35-36 Two chapters", ["35", "36"]],
      ["26 Topic", ["26"]],
      ["C27 Trade", ["27"]],
      ["C35-C36 Two chapters", ["35"]],
      ["4.1-2 Intro", ["4.1"]],
      ["23 & More", ["23"]],
      ["23 and the rest", ["23"]],
    ] as const) {
      expect(topicNumbers(name), name).toEqual(numbers);
      expect(topicNumber(name), name).toBe(numbers[0]);
    }
  });

  test("never a year, a date, three digits or a number run into a word after & or and", () => {
    for (const name of [
      "23 & 2025 Trip",
      "23 and 2025",
      "23 & 24.05.2025 Trip",
      "23 & 24-05-2025",
      "23 & 24Maria",
      "23 & 123 Topic",
      "23 and24 Topic",
      "23 & 24 & 25 Topic",
    ]) {
      expect(topicNumbers(name), name).toEqual([]);
      expect(topicNumber(name), name).toBeNull();
    }
  });
});

describe("gateway presentations, M6 gate: Assessment of …, PPs, and two chapter numbers", () => {
  let base: string;
  let root: string;
  let gw: ResourceGateway;
  const offered = [
    `${C28}/PP/28 Assessment of a Country as a Market.pptx`,
    `${C29}/PP/29 Assessment of a Country as a Production Location.pptx`,
    `${C2324}/PPs/23 Organization structure and employees TEACHER.pptx`,
    `${C2324}/PPs/CH 24 Departmental Functions TEACHER.pptx`,
  ];
  const refused = [
    `${C28}/PP/student1/a.pptx`,
    `${C28}/Old/a.pptx`,
    `${C28}/a.pdf`,
    `${U4}/3/28 Assessment/PP/a.pptx`,
    `${U4}/3/Assessment of students/PP/a.pptx`,
    `${U4}/3/28 Assessment of mock exams/PP/a.pptx`,
    `${U4}/3/Assessments/a.pptx`,
    `${C2324}/PPs/sub/a.pptx`,
    `${C2324}/PPS student1/a.pptx`,
  ];
  // readable through the PP pattern since Task B.6, but its folder is not number-led: never indexed
  const notOffered = `${IG}/23 & 2025 Trip/PPs/a.pptx`;
  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), "content-folder-m6-"));
    root = path.join(base, "resources");
    for (const rel of [...offered, ...refused, notOffered]) {
      const full = path.join(root, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, "slides");
    }
    gw = createResourceGateway(root);
  });
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

  test("lists exactly the offered files", async () => {
    expect((await gw.presentations()).map((f) => f.path)).toEqual(
      [...offered].sort(),
    );
    expect(contentPresentation(seg(notOffered))).toBeNull();
  });

  test("read allows exactly those; list shows the chapter folder but nothing refused inside it", async () => {
    for (const p of offered) {
      expect(gw.isAllowed(p), p).toBe(true);
      expect((await gw.read(p)).length, p).toBe(6);
    }
    for (const p of refused) {
      expect(gw.isAllowed(p), p).toBe(false);
      await expect(gw.read(p), p).rejects.toBeInstanceOf(ResourceDenied);
    }
    expect((await gw.list(GM)).map((e) => e.name)).toEqual([
      "C28 Assessment of a Country as a Market",
      "C29 Assessment of a Country as a Production Location",
    ]);
    expect((await gw.list(C28)).map((e) => e.name)).toEqual(["PP"]);
    expect((await gw.list(C2324)).map((e) => e.name)).toEqual(["PPs"]);
    for (const dir of [
      `${C28}/Old`,
      `${C28}/PP/student1`,
      `${C2324}/PPs/sub`,
      `${C2324}/PPS student1`,
      `${U4}/3/28 Assessment`,
      `${U4}/3/Assessment of students`,
    ])
      await expect(gw.list(dir), dir).rejects.toBeInstanceOf(ResourceDenied);
  });
});

// Review of 4624571 (gateway exceptions): the exemption is anchored to the title, its words are
// title words, it holds only at the chapter folder's place, and a day and month is never a number.
describe("review fixes: the 'Assessment of' exemption, exactly", () => {
  test("only the chapter number, then 'Assessment of', then title words", () => {
    for (const name of [
      "C28 Assessment of a Country as a Market",
      "C29 Assessment of a Country as a Production Location",
      "28 Assessment of a Country",
      "Chapter 28 ASSESSMENT OF a country",
      "Ch 28 Assessment of the Market",
    ])
      expect(isAssessmentOfChapterTitle(name), name).toBe(true);
    for (const name of [
      "12 Peer Assessment of a Country",
      "12 Self Assessment of a Market",
      "12 Year 11 Assessment of a Country",
      "28 Assessment of ",
      "28 Assessment of",
      "28 Assessment of  a Country",
      "28  Assessment of a Country",
      "28 Assessment of IA work",
      "28 Assessment of EE",
      "28 Assessment of Student Work",
      "12 Assessment of Maria",
      "12 Assessment of X",
      "28 Assessment of a Country Assessment of a Market",
      "28 Assessment of a Country, Maria",
      "28 Assessment of 2025",
      "28 Assessment of mock exams",
      "Assessment of a Country",
      "2025 Assessment of a Country",
    ])
      expect(isAssessmentOfChapterTitle(name), name).toBe(false);
  });

  test("only at the chapter folder's place: never under Exam Practice, Old, a named folder or Planning's subfolders, for read or list", async () => {
    const base = fs.mkdtempSync(
      path.join(os.tmpdir(), "content-folder-review-"),
    );
    const root = path.join(base, "resources");
    const refused = [
      `${U4}/12 Topic/Exam Practice/12 Assessment of X/PP/answers.pdf`,
      `${U4}/12 Topic/Exam Practice/28 Assessment of a Country/PP/a.pdf`,
      `${U4}/Old/28 Assessment of a Country/PP/a.pptx`,
      `${U4}/student1/28 Assessment of a Country/PP/a.pptx`,
      `${U4}/student1/28 Assessment of a Country/a.pptx`,
    ];
    const offered = `${U4}/3/28 Assessment of a Country/PP/a.pptx`;
    try {
      for (const rel of [...refused, offered]) {
        const full = path.join(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, "x");
      }
      const gw = createResourceGateway(root);
      for (const p of refused) {
        expect(isAllowedSegments(seg(p)), p).toBe(false);
        expect(gw.isAllowed(p), p).toBe(false);
        await expect(gw.read(p), p).rejects.toBeInstanceOf(ResourceDenied);
        const folder = p.split("/").slice(0, -1).join("/");
        await expect(gw.list(folder), folder).rejects.toBeInstanceOf(
          ResourceDenied,
        );
        const chapter = p.includes("/PP/")
          ? p.split("/").slice(0, -2).join("/")
          : folder;
        await expect(gw.list(chapter), chapter).rejects.toBeInstanceOf(
          ResourceDenied,
        );
      }
      // nothing allowed is left under it, so the folder itself is refused
      await expect(
        gw.list(`${U4}/12 Topic/Exam Practice`),
      ).rejects.toBeInstanceOf(ResourceDenied);
      expect((await gw.presentations()).map((f) => f.path)).toEqual([offered]);
      expect((await gw.read(offered)).length).toBe(1);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("review fixes: a day and month is never a chapter number", () => {
  test("no month name, full or short, any case, after the number or numbers", () => {
    for (const name of [
      "12 and 13 March",
      "12 & 13 March 2025",
      "12-13 March",
      "31 December 2025",
      "1 jan trip",
      "3 SEPT",
      "3 Sep",
      "12 May",
      "7 June visit",
      "C12 Oct",
    ]) {
      expect(topicNumbers(name), name).toEqual([]);
      expect(topicNumber(name), name).toBeNull();
    }
    for (const [name, n] of [
      ["12 Marketing", ["12"]],
      ["12 Markets", ["12"]],
      ["4 Decision making", ["4"]],
      ["6 Mayhem", ["6"]],
      ["23 & 24 Organisation", ["23", "24"]],
    ] as const)
      expect(topicNumbers(name), name).toEqual(n);
  });

  test("a dotted code before & or and is refused (the safe direction)", () => {
    for (const name of ["4.1 & 4.2 Two", "4.1 and 4.2 Two"])
      expect(topicNumbers(name), name).toEqual([]);
  });
});
