import { isDeepStrictEqual } from "node:util";
import type {
  CourseId,
  CurriculumPack,
  IsoDate,
  SowItem,
} from "@planner/domain";
import {
  type ImportFinding,
  packToItems,
  planningToItems,
  readAssessmentSchedule,
  readPlanningSheet,
  type ScheduleRow,
} from "@planner/importers";
import { ApiError } from "../errors.ts";
import {
  ResourceDenied,
  type ResourceGateway,
} from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import { courseOrThrow, requireLockedPack } from "./plan-inputs.ts";

const BOARD_FOLDER = { IAL: "ial", IB: "ibdp", IGCSE: "igcse" } as const;

export interface ImportSources {
  /** Planning sheets (.xlsx) of the course's board folder. */
  planning: string[];
  /** Assessment schedules (.docx) of the course's board folder. */
  schedules: string[];
}
export interface ItemChange {
  id: string;
  title: string;
  /** "kept" is a row she added, which the import leaves in place. */
  change: "added" | "removed" | "changed" | "kept";
}
export interface SchemePreview {
  items: SowItem[];
  findings: ImportFinding[];
  changes: ItemChange[];
  /** With no schedule chosen, her stored assessments are carried through; how many. */
  keptAssessments: number;
}

/** The course's planning files, through the gateway: its board's folder only. */
async function planningFilesOf(
  gateway: ResourceGateway,
  repos: Repos,
  courseId: CourseId,
): Promise<string[]> {
  const folder = BOARD_FOLDER[courseOrThrow(repos, courseId).board];
  // No resources folder (as in CI, or before it is set up) means no files, not an error.
  const all = await gateway.find("planning-files").catch((error: unknown) => {
    if (error instanceof ResourceDenied) return [];
    throw error;
  });
  return all.filter((name) => name.split("/")[0]?.toLowerCase() === folder);
}

export async function importSources(
  gateway: ResourceGateway,
  repos: Repos,
  courseId: CourseId,
): Promise<ImportSources> {
  const files = await planningFilesOf(gateway, repos, courseId);
  const ext = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();
  return {
    planning: files.filter((f) => ext(f) === ".xlsx"),
    schedules: files.filter((f) => ext(f) === ".docx"),
  };
}

/** The academic year the calendar's terms start in; without terms, the one `today` is in (July starts it). */
function academicYearOf(repos: Repos, today: IsoDate) {
  const first = repos.settings
    .terms()
    .map((t) => t.firstPupilDay)
    .sort()[0];
  const start = first
    ? Number(first.slice(0, 4))
    : Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 7 ? 1 : 0);
  return { start, end: start + 1 };
}

function changesBetween(
  stored: readonly SowItem[],
  imported: readonly SowItem[],
  /** What the files themselves make: an imported item they did not make was carried over from the stored scheme. */
  made: readonly SowItem[] = imported,
): ItemChange[] {
  const fromFiles = new Set(made.map((i) => i.id));
  const old = new Map(stored.map((i) => [i.id, i]));
  const kept = new Set(imported.map((i) => i.id));
  const withoutOrder = ({ order: _order, ...rest }: SowItem) => rest;
  return [
    ...imported.flatMap((i): ItemChange[] => {
      const before = old.get(i.id);
      if (before !== undefined && !fromFiles.has(i.id))
        return addedByHer(i)
          ? [{ id: i.id, title: i.title, change: "kept" }]
          : [];
      if (before === undefined)
        return [{ id: i.id, title: i.title, change: "added" }];
      return isDeepStrictEqual(withoutOrder(before), withoutOrder(i))
        ? []
        : [{ id: i.id, title: i.title, change: "changed" }];
    }),
    ...stored
      .filter((i) => !kept.has(i.id))
      .map(
        (i): ItemChange => ({ id: i.id, title: i.title, change: "removed" }),
      ),
  ];
}

/** A row she added herself (a revision, project or assessment): nothing in a sheet makes it, so a re-import keeps it. */
const addedByHer = (item: SowItem): boolean =>
  item.provenance.origin === "teacher" && item.kind !== "teaching";

/**
 * `made` with the stored items that `keep` names put back after the item each followed (or
 * first), in their stored order, and the order renumbered. An item `made` already has is not
 * put back. `assessments` counts the assessments put back.
 */
function carryItems(
  stored: readonly SowItem[],
  made: readonly SowItem[],
  keep: (item: SowItem) => boolean,
): { items: SowItem[]; assessments: number } {
  const items = [...made];
  const madeIds = new Set(made.map((i) => i.id));
  let assessments = 0;
  stored.forEach((item, at) => {
    if (!keep(item) || madeIds.has(item.id)) return;
    if (item.kind === "assessment") assessments++;
    const before = stored
      .slice(0, at)
      .map((s) => items.findIndex((i) => i.id === s.id))
      .filter((n) => n >= 0)
      .at(-1);
    items.splice(before === undefined ? 0 : before + 1, 0, item);
  });
  return {
    items: items.map((item, n) => ({ ...item, order: n + 1 })),
    assessments,
  };
}

async function readThroughGateway(
  gateway: ResourceGateway,
  file: string,
): Promise<Uint8Array> {
  try {
    return await gateway.read(file);
  } catch (error) {
    if (error instanceof ResourceDenied)
      throw new ApiError(
        422,
        "unreadable-file",
        "That file could not be read.",
      );
    throw error;
  }
}

/**
 * A preview of her planning sheet (and assessment schedule) as a scheme of
 * work: the items it would make, what the files raise, and what would change
 * in the stored scheme. Nothing is stored; she accepts it by saving the items.
 * Refused (422) when a file is not one of the course's planning files or
 * cannot be read as what it should be, and (409) until the pack is locked.
 */
export async function importScheme(
  deps: { repos: Repos; packs: PackStore; gateway: ResourceGateway },
  courseId: CourseId,
  request: { planningFile: string; scheduleFile: string | null },
  today: IsoDate,
): Promise<SchemePreview> {
  const { repos, packs, gateway } = deps;
  const course = courseOrThrow(repos, courseId);
  requireLockedPack(packs, courseId);
  const pack = packs.locked(courseId);
  if (pack === null)
    throw new ApiError(409, "pack-not-locked", "Lock the pack first.");
  const sources = await importSources(gateway, repos, courseId);
  const chosen: [string, string[]][] = [
    [request.planningFile, sources.planning],
    ...(request.scheduleFile === null
      ? []
      : [[request.scheduleFile, sources.schedules] as [string, string[]]]),
  ];
  for (const [file, allowed] of chosen)
    if (!allowed.includes(file))
      throw new ApiError(
        422,
        "not-a-planning-file",
        "That file is not one of the planning files for this course.",
      );

  const planning = await readPlanningSheet(
    await readThroughGateway(gateway, request.planningFile),
  );
  const schedule: { rows: ScheduleRow[]; findings: ImportFinding[] } =
    request.scheduleFile === null
      ? { rows: [], findings: [] }
      : await readAssessmentSchedule(
          await readThroughGateway(gateway, request.scheduleFile),
          academicYearOf(repos, today),
        );
  const refused = [...planning.findings, ...schedule.findings].filter(
    (f) => f.severity === "error",
  );
  if (refused.length > 0)
    throw new ApiError(
      422,
      "unreadable-planning-file",
      "That file could not be read as a planning sheet or an assessment schedule.",
      refused.map((f) => f.message),
    );

  const made = planningToItems({
    courseId,
    board: course.board,
    planning,
    schedule: schedule.rows,
    pack,
    today,
  });
  // A schedule is the only thing that says what her assessments are. Without one, the ones she
  // has are kept, each after the item it followed, and only the chapters are replaced.
  const stored = repos.scheme.items(courseId);
  // Without one, her stored assessments are kept; with or without, so is every row she added.
  const kept = carryItems(
    stored,
    made.items,
    request.scheduleFile === null
      ? (item) => item.kind === "assessment" || addedByHer(item)
      : addedByHer,
  );
  return {
    items: kept.items,
    findings: [...planning.findings, ...schedule.findings, ...made.findings],
    changes: changesBetween(stored, kept.items, made.items),
    keptAssessments: kept.assessments,
  };
}

/** Refused (422) when an order names a unit the pack does not have, or the same unit twice. */
export function checkUnitIds(
  pack: CurriculumPack,
  unitIds: readonly string[],
): void {
  const known = new Set(pack.units.map((u) => u.id));
  const seen = new Set<string>();
  for (const id of unitIds) {
    if (!known.has(id))
      throw new ApiError(422, "unknown-unit", `The pack has no unit "${id}".`);
    if (seen.has(id))
      throw new ApiError(422, "unit-twice", `The unit "${id}" is named twice.`);
    seen.add(id);
  }
}

/**
 * A preview of the scheme the locked pack gives (`packToItems`): one topic per chapter
 * of her units, in her unit order, HL-only chapters as HL topics in the HL order. Built
 * over the stored scheme, so the counts, tracks, order, prerequisites and dates she has
 * set are kept and her own items stay. Nothing is stored; she accepts it by saving the
 * items. Refused (409) until the pack is locked, and (422) for an unknown or repeated unit.
 */
export function buildFromPack(
  deps: { repos: Repos; packs: PackStore },
  courseId: CourseId,
  request: { unitOrder: string[]; hlUnitOrder?: string[] | undefined },
): SchemePreview {
  const { repos, packs } = deps;
  courseOrThrow(repos, courseId);
  requireLockedPack(packs, courseId);
  const pack = packs.locked(courseId);
  if (pack === null)
    throw new ApiError(409, "pack-not-locked", "Lock the pack first.");
  checkUnitIds(pack, request.unitOrder);
  if (request.hlUnitOrder !== undefined)
    checkUnitIds(pack, request.hlUnitOrder);
  const stored = repos.scheme.items(courseId);
  const items = packToItems(
    pack,
    courseId,
    request.unitOrder,
    request.hlUnitOrder,
    stored,
  );
  return {
    items,
    findings: [],
    changes: changesBetween(stored, items),
    keptAssessments: 0,
  };
}
