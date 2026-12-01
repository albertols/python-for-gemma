import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { AiError, type SkillId } from "./port.ts";
import {
  buildPrompt,
  descriptionOf,
  getSkill,
  jsonSchemaFor,
  PENDING_SKILL_TEXT,
  readSkillText,
  repoRoot,
  skillFileProblems,
  skills,
  stripFrontMatter,
} from "./registry.ts";

const lessonCounts = getSkill("planner-suggest-lesson-counts");
const input = {
  courseTitle: "Synthetic Business",
  mode: "split",
  items: [{ id: "c1", title: "Chapter one", lessons: null, unitId: "u1" }],
  unitTotals: [{ unitId: "u1", lessons: 12 }],
};
/** Registered skills the temporary roots below do not hold: they count as pending there. */
const OTHER_SKILLS: SkillId[] = [
  "planner-build-curriculum-pack",
  "planner-classify-calendar-events",
  "planner-hl-prerequisites",
  "planner-import-timetable",
  "planner-rank-extra-time",
];
const registered = Object.values(skills).filter((s) => s !== undefined);
const withText = registered.filter((s) => !PENDING_SKILL_TEXT.includes(s.id));

describe("the schema for the CLI", () => {
  test.each(registered.map((s) => [s.id, s] as const))(
    "%s: draft 7 only, no $schema, prefixItems or $defs",
    (_id, skill) => {
      const text = JSON.stringify(jsonSchemaFor(skill));
      expect(text).not.toContain("$schema");
      expect(text).not.toContain("prefixItems");
      expect(text).not.toContain("$defs");
      expect(text).toContain('"type":"object"');
    },
  );
});

describe("buildPrompt", () => {
  test("the prompt holds the skill text, then the input as JSON, then the extracted text, in that order", () => {
    const p = buildPrompt(
      lessonCounts,
      "SKILL-TEXT-MARK",
      input,
      "EXTRACTED-TEXT-MARK",
    );
    const a = p.indexOf("SKILL-TEXT-MARK");
    const b = p.indexOf(JSON.stringify(input, null, 2));
    const c = p.indexOf("EXTRACTED-TEXT-MARK");
    expect(a).toBe(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });

  test("with no extracted text the prompt ends after the input", () => {
    const p = buildPrompt(lessonCounts, "S", input, null);
    expect(p).toContain(JSON.stringify(input, null, 2));
    expect(p).not.toContain("Extracted text");
    expect(p.trimEnd().endsWith("```")).toBe(true);
  });

  test("second line of defence: a path into the resources folder is refused, however it is written", () => {
    // The real guard is that skills receive extracted text only; this catches a path that got into a field.
    // a caller that smuggles a path in an extra key: the input schema drops it
    const smuggled = {
      ...input,
      fileName: "scheme.xlsx",
      path: "/Users/x/prototypes/resources/year13/scheme.xlsx",
    };
    const p = buildPrompt(lessonCounts, "S", smuggled, "text");
    expect(p).not.toContain("prototypes/resources");
    expect(p).not.toContain("scheme.xlsx");
    const titled = (title: string) => ({
      ...input,
      items: [{ id: "c1", title, lessons: 1, unitId: null }],
    });
    const refused = [
      "/Users/x/prototypes/resources/a",
      "Prototypes/Resources/a",
      "PROTOTYPES/resources",
      "prototypes//resources/a",
      "prototypes/./resources/a",
      "prototypes/x/../resources/a",
      "prototypes\\resources\\a",
      "../resources/a",
      "..\\resources\\a",
      "../../resources/a",
      "resources/year13/a.xlsx",
      "./resources/year13/a.xlsx",
      "././resources/a",
      "  ./resources/a",
      ".\\resources\\a",
      "Resources/a",
    ];
    for (const title of refused)
      expect(
        () => buildPrompt(lessonCounts, "S", titled(title), null),
        title,
      ).toThrow(/resources/);
    for (const text of [
      "see prototypes/resources/a.pdf",
      "see ../resources/a.pdf",
      "see ./resources/a.pdf",
      "line one\n./resources/a.pdf",
      "line one\nresources/a.pdf",
      "PROTOTYPES\\Resources\\a",
    ])
      expect(() => buildPrompt(lessonCounts, "S", input, text), text).toThrow(
        /resources/,
      );
    // ordinary words are fine
    expect(() =>
      buildPrompt(
        lessonCounts,
        "S",
        titled("Human resources and finance"),
        "Use resources wisely",
      ),
    ).not.toThrow();
  });

  test("the configured resources folder, passed in, is refused too", () => {
    const root = "/Volumes/School Share/Teaching Files";
    const inTitle = {
      ...input,
      items: [
        { id: "c1", title: `${root}/Y13/a.docx`, lessons: 1, unitId: null },
      ],
    };
    expect(() => buildPrompt(lessonCounts, "S", inTitle, null)).not.toThrow();
    expect(() =>
      buildPrompt(lessonCounts, "S", inTitle, null, { resourcesRoot: root }),
    ).toThrow(/resources/);
    expect(() =>
      buildPrompt(lessonCounts, "S", input, `at ${root.toUpperCase()}/x`, {
        resourcesRoot: `${root}/`,
      }),
    ).toThrow(/resources/);
  });

  test("an input that does not match the skill's schema is refused", () => {
    expect(() =>
      buildPrompt(lessonCounts, "S", { courseTitle: 3 }, null),
    ).toThrow();
  });
});

describe("registry", () => {
  test("getSkill for an unregistered id throws with the id in the message", () => {
    expect(() => getSkill("content-cover-lesson")).toThrow(
      /content-cover-lesson/,
    );
  });

  test("the first registered skill takes and returns the shapes in the contract", () => {
    expect(lessonCounts.model).toBe("sonnet");
    expect(lessonCounts.tools).toEqual([]);
    expect(lessonCounts.promptPath).toBe(
      ".claude/skills/planner-suggest-lesson-counts/SKILL.md",
    );
    expect(lessonCounts.input.safeParse(input).success).toBe(true);
    expect(
      lessonCounts.input.safeParse({ ...input, mode: "other" }).success,
    ).toBe(false);
    expect(
      lessonCounts.output.safeParse({
        suggestions: [{ itemId: "c1", lessons: 2, reason: "r", tricky: false }],
      }).success,
    ).toBe(true);
    for (const lessons of [-1, 1.5])
      expect(
        lessonCounts.output.safeParse({
          suggestions: [{ itemId: "c1", lessons, reason: "r", tricky: false }],
        }).success,
      ).toBe(false);
    expect(
      lessonCounts.input.safeParse({
        ...input,
        unitTotals: [{ unitId: "u1", lessons: 2.5 }],
      }).success,
    ).toBe(false);
    expect(
      lessonCounts.output.safeParse({ suggestions: [{ itemId: "c1" }] })
        .success,
    ).toBe(false);
  });

  test("jsonSchemaFor describes the Zod output", () => {
    const schema = jsonSchemaFor(lessonCounts) as {
      type: string;
      properties: { suggestions: { items: { required: string[] } } };
    };
    expect(schema.type).toBe("object");
    expect(schema.properties.suggestions.items.required.sort()).toEqual([
      "itemId",
      "lessons",
      "reason",
      "tricky",
    ]);
  });

  test("a skill's promptPath is read from the repo root, whatever the working directory", () => {
    const planner = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../..",
    );
    expect(repoRoot()).toBe(resolve(planner, "../.."));
    expect(
      existsSync(
        resolve(repoRoot(), ".claude/skills/architecture-visual-docs/SKILL.md"),
      ),
    ).toBe(true);
    const here = process.cwd();
    try {
      process.chdir("/");
      // a skill whose text exists: borrow a real SKILL.md through a fake definition
      const real = {
        ...lessonCounts,
        promptPath: ".claude/skills/architecture-visual-docs/SKILL.md",
      };
      expect(descriptionOf(readSkillText(real))).toContain("diagrams");
    } finally {
      process.chdir(here);
    }
  });

  test("readSkillText refuses a path outside .claude/skills", () => {
    for (const promptPath of [
      "package.json",
      ".claude/skills/../settings.json",
      "../../.env",
      ".claude/skills/x/../../../outside.md",
    ])
      expect(
        () => readSkillText({ ...lessonCounts, promptPath }),
        promptPath,
      ).toThrow(/\.claude\/skills/);
  });

  test("stripFrontMatter removes a leading block, from a real SKILL.md too", () => {
    expect(
      stripFrontMatter("---\nname: x\ndescription: y\n---\n\n# Body"),
    ).toBe("\n# Body");
    expect(stripFrontMatter("---\r\na: b\r\n---\r\nBody")).toBe("Body");
    expect(stripFrontMatter("# No front matter\n---\nnot a block")).toBe(
      "# No front matter\n---\nnot a block",
    );
    const real = readSkillText({
      ...lessonCounts,
      promptPath: ".claude/skills/planner-run-and-verify/SKILL.md",
    });
    expect(real.startsWith("---")).toBe(true);
    const body = stripFrontMatter(real);
    expect(body.startsWith("-")).toBe(false);
    expect(body).toContain("# Run and verify");
    expect(body).not.toContain("description: Use when starting");
  });

  test("descriptionOf reads the front-matter description", () => {
    expect(
      descriptionOf("---\nname: x\ndescription: Hello there.\n---\n# body"),
    ).toBe("Hello there.");
    expect(descriptionOf("no front matter")).toBe("");
  });

  test("the registry and the pending list agree with the files on disk", () => {
    // pending: no SKILL.md yet. Not pending: SKILL.md, matching schema.json, ruling-41 description.
    // Every planner-* and content-* SKILL.md on disk is checked too, registered or not.
    expect(skillFileProblems(repoRoot(), PENDING_SKILL_TEXT)).toEqual([]);
    expect(registered.length).toBeGreaterThan(0);
    expect(new Set(PENDING_SKILL_TEXT).size).toBe(PENDING_SKILL_TEXT.length);
    expect(withText.length + PENDING_SKILL_TEXT.length).toBe(registered.length);
    for (const id of PENDING_SKILL_TEXT) expect(skills[id]?.id).toBe(id);
    for (const s of registered)
      expect(s.promptPath).toBe(`.claude/skills/${s.id}/SKILL.md`);
  });

  describe("skillFileProblems catches what the pending list could hide", () => {
    const id = "planner-suggest-lesson-counts";
    const goodText = (d: string) =>
      `---\nname: ${id}\ndescription: ${d}\n---\nbody\n`;
    const APP =
      "Used by the AI Teacher Planner app (headless). Not for interactive use. Suggests counts.";
    const fakeRoot = (files: Record<string, string>) => {
      const root = mkdtempSync(join(tmpdir(), "planner-skills-"));
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, rel)), { recursive: true });
        writeFileSync(join(root, rel), text);
      }
      return root;
    };

    test("a SKILL.md for a skill still in the pending list is a problem", () => {
      const root = fakeRoot({
        [`.claude/skills/${id}/SKILL.md`]: goodText(APP),
      });
      const problems = skillFileProblems(root, [id, ...OTHER_SKILLS]);
      expect(problems.join("\n")).toMatch(
        /planner-suggest-lesson-counts.*PENDING_SKILL_TEXT/,
      );
    });

    test("a pending skill with no SKILL.md is fine", () => {
      expect(skillFileProblems(fakeRoot({}), [id, ...OTHER_SKILLS])).toEqual(
        [],
      );
    });

    test("a live skill with no SKILL.md, or a stale schema.json, is a problem", () => {
      expect(skillFileProblems(fakeRoot({}), OTHER_SKILLS).join()).toMatch(
        /SKILL\.md/,
      );
      const stale = fakeRoot({
        [`.claude/skills/${id}/SKILL.md`]: goodText(APP),
        [`.claude/skills/${id}/schema.json`]: "{}",
      });
      expect(skillFileProblems(stale, OTHER_SKILLS).join()).toMatch(
        /schema\.json/,
      );
      const current = fakeRoot({
        [`.claude/skills/${id}/SKILL.md`]: goodText(APP),
        [`.claude/skills/${id}/schema.json`]: JSON.stringify(
          jsonSchemaFor(lessonCounts),
        ),
      });
      expect(skillFileProblems(current, OTHER_SKILLS)).toEqual([]);
    });

    test("a planner or content SKILL.md with an interactive-looking description is a problem, registered or not", () => {
      const root = fakeRoot({
        ".claude/skills/content-not-registered/SKILL.md":
          goodText("Make slides."),
        ".claude/skills/planner-run-and-verify/SKILL.md": goodText("Run it."),
        ".claude/skills/lesson-creator/SKILL.md": goodText("Anything."),
      });
      const problems = skillFileProblems(root, [id, ...OTHER_SKILLS]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/content-not-registered.*description/);
    });
  });

  test("every registered skill with a SKILL.md gets the description check, whatever its id starts with", () => {
    const odd = "odd-registered-skill" as SkillId;
    const root = mkdtempSync(join(tmpdir(), "planner-skills-"));
    const dir = join(root, ".claude/skills", odd);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "SKILL.md"),
      "---\nname: odd\ndescription: Make slides.\n---\nbody\n",
    );
    writeFileSync(
      join(dir, "schema.json"),
      JSON.stringify(jsonSchemaFor(lessonCounts)),
    );
    // an unregistered skill with the same odd prefix is not ours to police
    const other = join(root, ".claude/skills/odd-unregistered");
    mkdirSync(other, { recursive: true });
    writeFileSync(
      join(other, "SKILL.md"),
      "---\ndescription: Anything.\n---\n",
    );
    skills[odd] = {
      ...lessonCounts,
      id: odd,
      promptPath: `.claude/skills/${odd}/SKILL.md`,
    };
    try {
      const problems = skillFileProblems(root, [
        "planner-suggest-lesson-counts",
        ...OTHER_SKILLS,
      ]);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/odd-registered-skill.*description/);
    } finally {
      delete skills[odd];
    }
  });

  test("the description check reads the skill's own promptPath, not a folder named after its id", () => {
    const odd = "content-cover-lesson" as SkillId;
    const root = mkdtempSync(join(tmpdir(), "planner-skills-"));
    const dir = join(root, ".claude/skills/elsewhere");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "SKILL.md"),
      "---\ndescription: Make slides.\n---\nbody\n",
    );
    writeFileSync(
      join(dir, "schema.json"),
      JSON.stringify(jsonSchemaFor(lessonCounts)),
    );
    skills[odd] = {
      ...lessonCounts,
      id: odd,
      promptPath: ".claude/skills/elsewhere/SKILL.md",
    };
    try {
      const problems = skillFileProblems(root, [
        "planner-suggest-lesson-counts",
        ...OTHER_SKILLS,
      ]);
      expect(problems.join("\n")).toMatch(/content-cover-lesson.*description/);
      expect(problems.join("\n")).not.toMatch(/no SKILL\.md/);
    } finally {
      delete skills[odd];
    }
  });

  test("readSkillText follows real paths: a symlink inside .claude/skills cannot point outside it", () => {
    const root = mkdtempSync(join(tmpdir(), "planner-root-"));
    const skillsDir = join(root, ".claude/skills");
    mkdirSync(join(skillsDir, "inside"), { recursive: true });
    writeFileSync(join(skillsDir, "inside/SKILL.md"), "inside text");
    writeFileSync(join(root, "secret.md"), "outside text");
    mkdirSync(join(root, "elsewhere"));
    writeFileSync(join(root, "elsewhere/SKILL.md"), "elsewhere text");
    symlinkSync(join(root, "secret.md"), join(skillsDir, "file-link.md"));
    symlinkSync(join(root, "elsewhere"), join(skillsDir, "dir-link"));
    const at = (promptPath: string) => ({ ...lessonCounts, promptPath });
    expect(readSkillText(at(".claude/skills/inside/SKILL.md"), root)).toBe(
      "inside text",
    );
    for (const promptPath of [
      ".claude/skills/file-link.md",
      ".claude/skills/dir-link/SKILL.md",
    ])
      expect(() => readSkillText(at(promptPath), root), promptPath).toThrow(
        /\.claude\/skills/,
      );
  });

  test("a symlink to a file that stays inside .claude/skills is allowed", () => {
    const root = mkdtempSync(join(tmpdir(), "planner-root-"));
    const skillsDir = join(root, ".claude/skills");
    mkdirSync(join(skillsDir, "real"), { recursive: true });
    writeFileSync(join(skillsDir, "real/SKILL.md"), "real text");
    symlinkSync(join(skillsDir, "real"), join(skillsDir, "alias"));
    expect(
      readSkillText(
        { ...lessonCounts, promptPath: ".claude/skills/alias/SKILL.md" },
        root,
      ),
    ).toBe("real text");
  });

  test("the ruling-41 description pattern can fail", () => {
    expect(descriptionOf("---\ndescription: Make slides.\n---\n")).not.toMatch(
      /^Used by the AI Teacher Planner app \(headless\)\./,
    );
  });

  test("an AiError carries its reason", () => {
    const e = new AiError("timeout");
    expect(e.reason).toBe("timeout");
    expect(e).toBeInstanceOf(Error);
  });
});

describe("planner-rank-extra-time", () => {
  const rank = () => getSkill("planner-rank-extra-time");
  const row = (over: Record<string, unknown> = {}) => ({
    itemId: "ch3",
    priority: 1,
    cap: 2,
    reasons: [
      { kind: "applies-models", text: "applies a model", sourceIds: [] },
    ],
    ...over,
  });

  test("the skill is registered with WebSearch and WebFetch only, and its SKILL.md and schema.json are current", () => {
    expect(rank().tools).toEqual(["WebSearch", "WebFetch"]);
    expect(rank().model).toBe("opus");
    expect(rank().promptPath).toBe(
      ".claude/skills/planner-rank-extra-time/SKILL.md",
    );
    expect(PENDING_SKILL_TEXT).not.toContain("planner-rank-extra-time");
    expect(skillFileProblems(repoRoot(), PENDING_SKILL_TEXT)).toEqual([]);
  });

  test("every other registered skill still has no tools", () => {
    for (const s of registered)
      if (s.id !== "planner-rank-extra-time") expect(s.tools, s.id).toEqual([]);
  });

  test("its SKILL.md says what the plan asks: the ranking, the reasons, the sources and what never to write", () => {
    const text = readSkillText(rank());
    expect(descriptionOf(text)).toMatch(
      /^Used by the AI Teacher Planner app \(headless\)\. Not for interactive use\./,
    );
    for (const words of [
      "at most 15",
      "priority 1",
      "cap of 2",
      "applies-models",
      "often-examined",
      "broad-content",
      "WebFetch",
      "checked: false",
      "25 words",
      "applies Porter's five forces",
      "student's name",
    ])
      expect(text, words).toContain(words);
  });

  test("the input for `pnpm ai:try` matches the skill's input", () => {
    const file = resolve(
      repoRoot(),
      "prototypes/ai_teacher_planner/fixtures/ai/rank-extra-time.input.json",
    );
    expect(
      rank().input.safeParse(JSON.parse(readFileSync(file, "utf8"))).success,
    ).toBe(true);
  });

  test("the output keeps to the limits: 15 rows, 20 sources, a reason from 1 to 200 characters, priority 1 to 3, cap 1 or 2", () => {
    const ok = (data: unknown) => rank().output.safeParse(data).success;
    const source = (n: number) => ({
      id: `s${n}`,
      url: `https://example.org/${n}`,
      title: null,
      checked: false,
    });
    expect(ok({ items: [row()], sources: [] })).toBe(true);
    expect(
      ok({ items: Array.from({ length: 15 }, () => row()), sources: [] }),
    ).toBe(true);
    expect(
      ok({ items: Array.from({ length: 16 }, () => row()), sources: [] }),
    ).toBe(false);
    expect(
      ok({
        items: [],
        sources: Array.from({ length: 20 }, (_, i) => source(i)),
      }),
    ).toBe(true);
    expect(
      ok({
        items: [],
        sources: Array.from({ length: 21 }, (_, i) => source(i)),
      }),
    ).toBe(false);
    expect(ok({ items: [row({ reasons: [] })], sources: [] })).toBe(false);
    const text = (t: string) =>
      row({ reasons: [{ kind: "broad-content", text: t, sourceIds: [] }] });
    expect(ok({ items: [text("")], sources: [] })).toBe(false);
    expect(ok({ items: [text("x".repeat(200))], sources: [] })).toBe(true);
    expect(ok({ items: [text("x".repeat(201))], sources: [] })).toBe(false);
    expect(ok({ items: [row({ priority: 0 })], sources: [] })).toBe(false);
    expect(ok({ items: [row({ priority: 4 })], sources: [] })).toBe(false);
    expect(ok({ items: [row({ cap: 3 })], sources: [] })).toBe(false);
    expect(
      ok({
        items: [
          row({ reasons: [{ kind: "tricky", text: "t", sourceIds: [] }] }),
        ],
        sources: [],
      }),
    ).toBe(false);
  });
});

describe("planner-classify-calendar-events", () => {
  const classify = () => getSkill("planner-classify-calendar-events");
  const candidate = {
    wordingKey: "geography trip",
    text: "Geography trip",
    yearGroup: 12,
    column: "events",
  };
  const suggestion = {
    wordingKey: "geography trip",
    category: "trip",
    suggestion: "unsure",
    reason: "The wording does not say the whole year is out of lessons.",
  };

  test("the skill is registered with no tools on haiku, and its SKILL.md and schema.json are current", () => {
    expect(classify().tools).toEqual([]);
    expect(classify().model).toBe("haiku");
    expect(classify().promptPath).toBe(
      ".claude/skills/planner-classify-calendar-events/SKILL.md",
    );
    expect(PENDING_SKILL_TEXT).not.toContain(
      "planner-classify-calendar-events",
    );
    expect(skillFileProblems(repoRoot(), PENDING_SKILL_TEXT)).toEqual([]);
  });

  test("it takes the event text, year and column only, and returns a category, a suggestion and a reason per wording", () => {
    const ok = (data: unknown) => classify().input.safeParse(data).success;
    expect(ok({ candidates: [candidate] })).toBe(true);
    expect(ok({ candidates: [{ ...candidate, yearGroup: null }] })).toBe(true);
    expect(ok({ candidates: [] })).toBe(false);
    expect(
      ok({ candidates: [{ ...candidate, column: "communication" }] }),
    ).toBe(false);
    // anything else is dropped before the model sees it
    expect(
      classify().input.parse({
        candidates: [{ ...candidate, dates: ["2026-12-02"] }],
        rows: ["a row"],
      }),
    ).toEqual({ candidates: [candidate] });

    const out = (s: Record<string, unknown>) =>
      classify().output.safeParse({ suggestions: [{ ...suggestion, ...s }] })
        .success;
    expect(out({})).toBe(true);
    for (const category of [
      "staff-only",
      "mock-exams",
      "external-exam",
      "study-leave",
      "coursework",
      "half-day",
      "trip",
      "assembly",
      "meeting",
      "other",
    ])
      expect(out({ category }), category).toBe(true);
    expect(out({ category: "sports" })).toBe(false);
    expect(out({ suggestion: "maybe" })).toBe(false);
    expect(out({ reason: "" })).toBe(false);
    expect(out({ reason: "x".repeat(200) })).toBe(true);
    expect(out({ reason: "x".repeat(201) })).toBe(false);
    expect(classify().output.safeParse({ suggestions: [] }).success).toBe(true);
  });

  test("its SKILL.md says what the plan asks: the wording alone, unsure when it does not say, one sentence, never guess periods", () => {
    const text = readSkillText(classify());
    expect(descriptionOf(text)).toMatch(
      /^Used by the AI Teacher Planner app \(headless\)\. Not for interactive use\./,
    );
    for (const words of [
      "wording alone",
      "`unsure`",
      "one sentence",
      "never choose periods",
      "usually",
      "trip, visit, excursion, conference",
      "assembly, photo, talk, workshop",
      "parent, meeting, deadline, report",
      "`wordingKey`",
    ])
      expect(text, words).toContain(words);
  });

  test("the input for `pnpm ai:try` matches the skill's input", () => {
    const file = resolve(
      repoRoot(),
      "prototypes/ai_teacher_planner/fixtures/ai/classify-calendar-events.input.json",
    );
    expect(
      classify().input.safeParse(JSON.parse(readFileSync(file, "utf8")))
        .success,
    ).toBe(true);
  });
});

describe("planner-hl-prerequisites", () => {
  const hl = () => getSkill("planner-hl-prerequisites");
  const topic = (id: string, code = "", title = `Topic ${id}`) => ({
    id,
    code,
    title,
  });

  test("the skill is registered with no tools on sonnet, and its SKILL.md and schema.json are current", () => {
    expect(hl().tools).toEqual([]);
    expect(hl().model).toBe("sonnet");
    expect(hl().promptPath).toBe(
      ".claude/skills/planner-hl-prerequisites/SKILL.md",
    );
    expect(PENDING_SKILL_TEXT).not.toContain("planner-hl-prerequisites");
    expect(skillFileProblems(repoRoot(), PENDING_SKILL_TEXT)).toEqual([]);
  });

  test("it takes ids, codes and titles only, and returns one link per HL topic with a reason", () => {
    const given = {
      hlItems: [topic("h1", "6")],
      coreItems: [topic("k1", "1"), topic("k2")],
    };
    expect(hl().input.safeParse(given).success).toBe(true);
    // anything else is dropped before the model sees it
    expect(
      hl().input.parse({
        courseId: "ib-business",
        hlItems: [{ ...topic("h1", "6"), lessons: 2, note: "a note" }],
        coreItems: [
          { ...topic("k1", "1"), availableFrom: "2027-01-04" },
          topic("k2"),
        ],
      }),
    ).toEqual(given);

    const out = (link: Record<string, unknown>) =>
      hl().output.safeParse({
        links: [
          {
            hlItemId: "h1",
            prerequisiteItemIds: ["k2"],
            reason: "Needs k2.",
            ...link,
          },
        ],
      }).success;
    expect(out({})).toBe(true);
    expect(out({ prerequisiteItemIds: [] })).toBe(true);
    expect(out({ reason: "" })).toBe(false);
    expect(out({ reason: "x".repeat(300) })).toBe(true);
    expect(out({ reason: "x".repeat(301) })).toBe(false);
    expect(out({ hlItemId: "" })).toBe(false);
    expect(hl().output.safeParse({ links: [] }).success).toBe(true);
  });

  test("its SKILL.md says what the plan asks: only when it cannot be taught without, none before a weak link, one sentence in the syllabus's terms, core topics only", () => {
    const text = readSkillText(hl());
    expect(descriptionOf(text)).toMatch(
      /^Used by the AI Teacher Planner app \(headless\)\. Not for interactive use\./,
    );
    for (const words of [
      "cannot be taught without",
      "Prefer none to a weak link",
      "one sentence",
      "syllabus's own terms",
      "only ids from `coreItems`",
      "introduction",
      "every `hlItems` topic",
      "student's name",
    ])
      expect(text, words).toContain(words);
  });

  test("the input for `pnpm ai:try` matches the skill's input", () => {
    const file = resolve(
      repoRoot(),
      "prototypes/ai_teacher_planner/fixtures/ai/hl-prerequisites.input.json",
    );
    expect(
      hl().input.safeParse(JSON.parse(readFileSync(file, "utf8"))).success,
    ).toBe(true);
  });
});
