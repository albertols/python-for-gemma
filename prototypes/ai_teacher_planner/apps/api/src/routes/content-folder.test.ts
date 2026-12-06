import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AiProvider } from "@planner/ai";
import { TEACHER_PRINCIPAL } from "@planner/domain";
import { syntheticPack } from "@planner/fixtures";
import { lockPack } from "@planner/importers";
import ExcelJS from "exceljs";
import { afterAll, expect, test } from "vitest";
import { createApp } from "../app.ts";
import {
  createResourceGateway,
  ResourceDenied,
  type ResourceGateway,
} from "../gateway/resource-gateway.ts";
import { seededRepos, syntheticGateway, testConfig } from "../test-support.ts";

// Task B.6: her topic PowerPoints, through the API. Every name is invented.

// biome-ignore lint/suspicious/noExplicitAny: the tests read loose JSON
type Json = any;

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

const bytes = (text: string) => new TextEncoder().encode(text);
const IB_SLIDES = "ibdp/1. Content/Unit 4/4.1 Intro/PP/4.1 Canary slides.pptx";
const IB_PDF = "ibdp/1. Content/Unit 4/4.2 Next/PP/4.2 Canary handout.pdf";
const IAL_SLIDES = "ial/1. Content/Y13/26 Topic/PP/26 Canary TEACHER.pptx";
const DENIED = "ial/1. Content/Y13/Mock Exams/PP/mock canary.pptx";
const BELOW_PP =
  "ibdp/1. Content/Unit 4/4.1 Intro/PP/student1/student1 canary.pptx";
const FILES: Record<string, Uint8Array> = {
  [IB_SLIDES]: bytes("invented slides"),
  [IB_PDF]: bytes("%PDF-invented"),
  [IAL_SLIDES]: bytes("invented IAL slides"),
  [DENIED]: bytes("never"),
  [BELOW_PP]: bytes("never"),
};

/** m4-hl-map with the IB pack relocked with chapter numbers 4.1 to 4.6, on a gateway holding FILES. */
async function world(
  over: { gateway?: ResourceGateway; ai?: AiProvider | null } = {},
) {
  const s = await seededRepos("m4-hl-map");
  dirs.push(s.dataDir);
  const ib = {
    ...syntheticPack(),
    courseId: "ib-business",
    chapters: syntheticPack().chapters.map((c, i) => ({
      ...c,
      number: `4.${i + 1}`,
    })),
  };
  s.packs.saveDraft(ib);
  s.packs.saveLocked(await lockPack(ib, new Date("2026-11-24T10:00:00Z")));
  const app = await createApp({
    ai: over.ai ?? null,
    config: { ...testConfig, fixedToday: "2026-11-25", dataDir: s.dataDir },
    db: s.db,
    now: () => new Date("2026-11-24T10:00:00Z"),
    gateway: over.gateway ?? (await syntheticGateway(FILES)),
    principal: TEACHER_PRINCIPAL,
  });
  return { ...s, app };
}
const get = async (
  app: Awaited<ReturnType<typeof world>>["app"],
  url: string,
) => {
  const res = await app.request(url);
  return { status: res.status, body: (await res.json()) as Json };
};
const fileIdOf = (p: string) =>
  createHash("sha256").update(`file:${p}`).digest("hex").slice(0, 24);
const link = (
  app: Awaited<ReturnType<typeof world>>["app"],
  courseId: string,
  body: unknown,
) =>
  app.request(`/api/content-folder/courses/${courseId}/links`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("every lesson of an IB chapter lists the files of the topic folder with its number; names only, no paths", async () => {
  const w = await world();
  const { status, body } = await get(w.app, "/api/content-folder/lessons");
  expect(status).toBe(200);
  const of = (g: string, item: string) =>
    body.items.find((i: Json) => i.groupId === g && i.itemId === item);
  expect(of("IB S", "k1").files).toEqual([
    {
      id: fileIdOf(IB_SLIDES),
      name: "4.1 Canary slides.pptx",
      size: 15,
      modifiedAt: "2026-11-20T00:00:00.000Z",
    },
  ]);
  expect(of("IB H", "k2").files.map((f: Json) => f.name)).toEqual([
    "4.2 Canary handout.pdf",
  ]);
  const text = JSON.stringify(body);
  expect(text).not.toContain("1. Content");
  expect(text).not.toContain("Unit 4");
  expect(text).not.toContain("mock");
  expect(text).not.toContain("student1");
  // IAL waits for her link
  expect(body.items.some((i: Json) => i.groupId.startsWith("13"))).toBe(false);
});

test("Open sends the file through the gateway, as an attachment with its content type", async () => {
  const w = await world();
  const res = await w.app.request(
    `/api/content-folder/files/${fileIdOf(IB_SLIDES)}`,
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe(
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  );
  expect(res.headers.get("content-disposition")).toBe(
    "attachment; filename=\"4.1 Canary slides.pptx\"; filename*=UTF-8''4.1%20Canary%20slides.pptx",
  );
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(new TextDecoder().decode(await res.arrayBuffer())).toBe(
    "invented slides",
  );
  const pdf = await w.app.request(
    `/api/content-folder/files/${fileIdOf(IB_PDF)}`,
  );
  expect(pdf.headers.get("content-type")).toBe("application/pdf");
});

test("Open refuses anything outside the allowlist, a path, a folder or an unknown id", async () => {
  // a real gateway on an invented tree: a student folder, a denied folder and a file outside the root
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "content-open-"));
  dirs.push(base);
  const root = path.join(base, "resources");
  const put = (rel: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), "invented");
  };
  for (const rel of [
    IB_SLIDES,
    DENIED,
    BELOW_PP,
    "ial/1. Content/2025 student1/PP/x.pptx",
    "ial/1. Content/Y13/Unit 4 Assessments/student1/PP/work.pptx",
    "ibdp/IA/IA 2026/student1/PP/draft.pptx",
    "ibdp/1. Content/Unit 4/4.1 Intro/Planning/plan.pptx",
  ])
    put(rel);
  fs.writeFileSync(path.join(base, "outside.pptx"), "outside");
  fs.symlinkSync(
    path.join(base, "outside.pptx"),
    path.join(root, "ibdp/1. Content/Unit 4/4.1 Intro/PP/out.pptx"),
  );
  const w = await world({ gateway: createResourceGateway(root) });
  expect(
    (await w.app.request(`/api/content-folder/files/${fileIdOf(IB_SLIDES)}`))
      .status,
  ).toBe(200);
  for (const p of [
    DENIED,
    BELOW_PP,
    "ial/1. Content/2025 student1/PP/x.pptx",
    "ial/1. Content/Y13/Unit 4 Assessments/student1/PP/work.pptx",
    "ibdp/IA/IA 2026/student1/PP/draft.pptx",
    "ibdp/1. Content/Unit 4/4.1 Intro/Planning/plan.pptx",
    "ibdp/1. Content/Unit 4/4.1 Intro/PP/out.pptx",
  ]) {
    const res = await w.app.request(`/api/content-folder/files/${fileIdOf(p)}`);
    expect(res.status, p).toBe(404);
    expect(await res.text(), p).not.toContain("invented");
  }
  for (const id of [
    encodeURIComponent(IB_SLIDES),
    "..%2F..%2Foutside.pptx",
    "0".repeat(24),
  ])
    expect(
      (await w.app.request(`/api/content-folder/files/${id}`)).status,
      id,
    ).toBe(404);
});

test("a file the gateway refuses to read is a 404, never its bytes", async () => {
  const inner = await syntheticGateway(FILES);
  const refusing: ResourceGateway = {
    ...inner,
    read: async (p) => {
      throw new ResourceDenied(p);
    },
  };
  const w = await world({ gateway: refusing });
  const res = await w.app.request(
    `/api/content-folder/files/${fileIdOf(IB_SLIDES)}`,
  );
  expect(res.status).toBe(404);
  expect(await res.text()).not.toContain("invented");
});

test("IAL: Link a content folder to a chapter, then every lesson of it lists the files; the link can be removed", async () => {
  const w = await world();
  const before = await get(
    w.app,
    "/api/content-folder/courses/ial-business-u4",
  );
  expect(before.status).toBe(200);
  expect(before.body.pack).toBe("locked");
  expect(before.body.folders.map((f: Json) => f.label)).toEqual([
    "Y13 / 26 Topic",
  ]);
  expect(JSON.stringify(before.body)).not.toContain("Mock");
  const folderId = before.body.folders[0].id;
  const res = await link(w.app, "ial-business-u4", {
    chapterId: "ch3",
    folderId,
  });
  expect(res.status).toBe(200);
  const after = (await res.json()) as Json;
  expect(after.chapters.find((c: Json) => c.id === "ch3")).toMatchObject({
    matchedBy: "link",
    linkedFolderIds: [folderId],
    files: 1,
  });
  const lessons = await get(w.app, "/api/content-folder/lessons");
  expect(
    lessons.body.items
      .filter((i: Json) => i.groupId.startsWith("13"))
      .map((i: Json) => [i.groupId, i.itemId, i.files[0].name]),
  ).toEqual([
    ["13 1", "ch3", "26 Canary TEACHER.pptx"],
    ["13 3", "ch3", "26 Canary TEACHER.pptx"],
    ["13 5", "ch3", "26 Canary TEACHER.pptx"],
  ]);
  expect(
    (await link(w.app, "ial-business-u4", { chapterId: "ch3", folderId: null }))
      .status,
  ).toBe(200);
  expect(
    (await get(w.app, "/api/content-folder/lessons")).body.items.some(
      (i: Json) => i.groupId.startsWith("13"),
    ),
  ).toBe(false);
});

test("IAL: the suggested folders are offered, linked only when she accepts them, one or all", async () => {
  const files = {
    ...FILES,
    "ial/1. Content/Y13/3 Markets/PP/3 Canary.pptx": bytes("x"),
    "ial/1. Content/Y13/4 Prices/PP/4 Canary.pptx": bytes("x"),
  };
  const w = await world({ gateway: await syntheticGateway(files) });
  const view = await get(w.app, "/api/content-folder/courses/ial-business-u4");
  const suggested = view.body.chapters
    .filter((c: Json) => c.suggestedFolderIds.length > 0)
    .map((c: Json) => c.id);
  expect(suggested).toEqual(["ch3", "ch4"]);
  expect(w.repos.contentFolderLinks.list("ial-business-u4")).toEqual([]);
  const accept = (chapterIds: string[]) =>
    w.app.request(
      "/api/content-folder/courses/ial-business-u4/suggestions/accept",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chapterIds }),
      },
    );
  expect((await accept(["ch1"])).status).toBe(422);
  expect((await accept([])).status).toBe(422);
  const one = await accept(["ch3"]);
  expect(one.status).toBe(200);
  const after = (await one.json()) as Json;
  expect(
    after.chapters.map((c: Json) => [
      c.id,
      c.matchedBy,
      c.suggestedFolderIds.length > 0,
    ]),
  ).toEqual([
    ["ch1", null, false],
    ["ch2", null, false],
    ["ch3", "link", false],
    ["ch4", null, true],
    ["ch5", null, false],
    ["ch6", null, false],
  ]);
  expect((await accept(["ch4"])).status).toBe(200);
  const lessons = await get(w.app, "/api/content-folder/lessons");
  expect(
    lessons.body.items
      .filter((i: Json) => i.groupId === "13 1")
      .map((i: Json) => i.itemId),
  ).toEqual(["ch3", "ch4"]);
});

test("Task B.6b: two folders with a chapter's number (one C-named with no PP folder) are both suggested; she accepts one, then the other", async () => {
  const U4 = "ial/1. Content/Y13 Content/Unit 4 Global Business/Content";
  const files = {
    ...FILES,
    [`${U4}/1/3 Trade/PP/3 Canary trade.pptx`]: bytes("x"),
    [`${U4}/2/C3 Blocs/C3 Canary blocs.pptx`]: bytes("y"),
    // beside it and below it: never offered
    [`${U4}/2/C3 Blocs/C3 Canary handout.pdf`]: bytes("never"),
    [`${U4}/2/C3 Blocs/student1/student1 canary.pptx`]: bytes("never"),
  };
  const w = await world({ gateway: await syntheticGateway(files) });
  const view = await get(w.app, "/api/content-folder/courses/ial-business-u4");
  expect(JSON.stringify(view.body)).not.toMatch(/handout|student1/);
  const labels = new Map(
    view.body.folders.map((f: Json) => [f.id, f.label] as const),
  );
  const ch3 = view.body.chapters.find((c: Json) => c.id === "ch3");
  expect(ch3.suggestedFolderIds.map((id: string) => labels.get(id))).toEqual([
    "Y13 Content / Unit 4 Global Business / Content / 1 / 3 Trade",
    "Y13 Content / Unit 4 Global Business / Content / 2 / C3 Blocs",
  ]);
  const [trade, blocs] = ch3.suggestedFolderIds;
  const accept = (body: unknown) =>
    w.app.request(
      "/api/content-folder/courses/ial-business-u4/suggestions/accept",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  expect(
    (await accept({ chapterIds: ["ch3"], folderId: "0".repeat(24) })).status,
  ).toBe(422);
  const one = await accept({ chapterIds: ["ch3"], folderId: blocs });
  expect(one.status).toBe(200);
  expect(
    ((await one.json()) as Json).chapters.find((c: Json) => c.id === "ch3"),
  ).toMatchObject({
    matchedBy: "link",
    linkedFolderIds: [blocs],
    suggestedFolderIds: [trade],
    files: 1,
  });
  expect((await accept({ chapterIds: ["ch3"], folderId: trade })).status).toBe(
    200,
  );
  const lessons = await get(w.app, "/api/content-folder/lessons");
  expect(
    lessons.body.items
      .find((i: Json) => i.groupId === "13 1" && i.itemId === "ch3")
      .files.map((f: Json) => f.name),
  ).toEqual(["3 Canary trade.pptx", "C3 Canary blocs.pptx"]);
  expect(JSON.stringify(lessons.body)).not.toContain("1. Content");
  // Open reads a PowerPoint with no PP folder through the gateway
  const file = lessons.body.items.find(
    (i: Json) => i.groupId === "13 1" && i.itemId === "ch3",
  ).files[1];
  const res = await w.app.request(`/api/content-folder/files/${file.id}`);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("y");
});

test("a link is refused for another board's folder, an unknown chapter or folder, or a course with no locked pack", async () => {
  const w = await world();
  const ib = await get(w.app, "/api/content-folder/courses/ib-business");
  const ibFolder = ib.body.folders[0].id;
  expect(
    (
      await link(w.app, "ial-business-u4", {
        chapterId: "ch3",
        folderId: ibFolder,
      })
    ).status,
  ).toBe(422);
  expect(
    (await link(w.app, "ial-business-u4", { chapterId: "zz", folderId: null }))
      .status,
  ).toBe(404);
  expect(
    (
      await link(w.app, "ial-business-u4", {
        chapterId: "ch3",
        folderId: "0".repeat(24),
      })
    ).status,
  ).toBe(404);
  expect(
    (await link(w.app, "igcse-business", { chapterId: "ch1", folderId: null }))
      .status,
  ).toBe(409);
  expect((await get(w.app, "/api/content-folder/courses/nope")).status).toBe(
    404,
  );
});

test("nothing from the content folder reaches a model, and only Open reads a file", async () => {
  const gateway = await syntheticGateway(FILES);
  const calls: string[] = [];
  const spyGateway = new Proxy(gateway, {
    get: (target, prop, receiver) => {
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function"
        ? (...args: unknown[]) => {
            calls.push(`gateway.${String(prop)}`);
            return value.apply(target, args);
          }
        : value;
    },
  });
  const spyAi = new Proxy(
    {},
    {
      get:
        (_t, prop) =>
        (..._args: unknown[]) => {
          calls.push(`ai.${String(prop)}`);
          return Promise.reject(new Error("the AI must not be called"));
        },
    },
  ) as AiProvider;
  const w = await world({ gateway: spyGateway, ai: spyAi });
  await new Promise((r) => setTimeout(r, 20)); // start-up checks settle
  calls.length = 0;
  const ial = await get(w.app, "/api/content-folder/courses/ial-business-u4");
  await link(w.app, "ial-business-u4", {
    chapterId: "ch3",
    folderId: ial.body.folders[0].id,
  });
  await get(w.app, "/api/content-folder/lessons");
  await get(w.app, "/api/content-folder/courses/ib-business");
  expect(calls.every((c) => c === "gateway.presentations")).toBe(true);
  await w.app.request(`/api/content-folder/files/${fileIdOf(IB_SLIDES)}`);
  expect(calls.filter((c) => !c.startsWith("gateway.presentations"))).toEqual([
    "gateway.read",
  ]);
});

test("the code of the content folder does not import the AI", () => {
  const here = import.meta.dirname;
  for (const file of [
    path.join(here, "content-folder.ts"),
    path.join(here, "..", "usecases", "content-folder.ts"),
    path.join(here, "..", "repos", "sqlite", "content-folder-link-repo.ts"),
  ])
    expect(fs.readFileSync(file, "utf8"), file).not.toMatch(
      /@planner\/ai|ai-provider|ai-jobs|AiProvider/,
    );
});

test("no content-folder file name goes into the Excel fortnight or the Teams post", async () => {
  const w = await world();
  const ial = await get(w.app, "/api/content-folder/courses/ial-business-u4");
  for (const chapterId of ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6"])
    await link(w.app, "ial-business-u4", {
      chapterId,
      folderId: ial.body.folders[0].id,
    });
  // the IAL groups' lessons now carry the files
  expect(
    (await get(w.app, "/api/content-folder/lessons")).body.items.filter(
      (i: Json) => i.groupId === "13 1",
    ).length,
  ).toBeGreaterThan(3);
  const fortnights = (await get(w.app, "/api/fortnights")).body as Json[];
  const texts: string[] = [];
  for (const f of fortnights.slice(0, 20)) {
    const res = await w.app.request(
      `/api/export/fortnight.xlsx?w1=${f.w1 ?? f.w2}`,
    );
    if (res.status !== 200) continue;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await res.arrayBuffer());
    wb.eachSheet((ws) =>
      ws.eachRow((row) =>
        row.eachCell((cell) => {
          texts.push(String(cell.value));
        }),
      ),
    );
  }
  for (const groupId of ["13 1", "IB S", "IB H"])
    for (const weekOf of ["2026-11-23", "2026-11-30", "2026-12-07"]) {
      const res = await w.app.request(
        `/api/export/teams?groupId=${encodeURIComponent(groupId)}&weekOf=${weekOf}`,
      );
      if (res.status === 200) texts.push(((await res.json()) as Json).text);
    }
  expect(texts.length).toBeGreaterThan(5);
  const all = texts.join("\n");
  expect(all).not.toMatch(/Canary|TEACHER|\.pptx|1\. Content/);
});
