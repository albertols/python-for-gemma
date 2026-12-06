import {
  type CalendarChange,
  diffCalendar,
  type EventCandidate,
  type IsoDate,
  newCandidates,
} from "@planner/domain";
import type { ImportFinding } from "@planner/importers";
import { ApiError } from "../errors.ts";
import type { ResourceGateway } from "../gateway/resource-gateway.ts";
import type { PackStore, Repos } from "../repos/ports.ts";
import type { Principal } from "../routes/require-access.ts";
import {
  type ApplyChangeBody,
  type ApplyChangeResult,
  applyResolved,
} from "./apply-change.ts";
import {
  importSummary,
  readImport,
  type SchoolChangedDate,
} from "./import-calendar.ts";
import { loadPlanning } from "./planning.ts";
import {
  type ChangePreviewResult,
  previewResolved,
  reimportChange,
  requireCalendarAccess,
  withChange,
} from "./preview-change.ts";

/** What a re-import would change, before anything is stored (spec 10.13). */
export interface ReimportPreview {
  /** False when the workbook has an error: nothing can be stored, and the old calendar stays. */
  ok: boolean;
  /** The very file of the latest import: nothing would change, and nothing is stored. */
  unchanged: boolean;
  /** The file it read; the apply sends it back, and is refused if the file has changed since. */
  fileHash: string;
  /** What Setup's import report will show once it is stored, her decisions applied; the reader's own findings when not ok. */
  findings: ImportFinding[];
  /** The days the new file reads differently from the stored calendar. */
  changes: CalendarChange[];
  /** Wordings she could confirm that the stored calendar did not have. */
  newEvents: EventCandidate[];
  /** Report and parents' evening dates she fixed by hand whose text the school has since changed: the school's date is taken, and she should check it. */
  schoolChangedDates: SchoolChangedDate[];
  /** What it does to every plan. */
  preview: ChangePreviewResult;
}

const NO_PREVIEW: ChangePreviewResult = {
  proposals: [],
  affected: [],
  teacherLedLost: {},
  corrections: 0,
  logChanges: [],
};

/** A re-import compares with the stored calendar: the first import goes through `importCalendar`. Returns the latest import's file hash. */
function requireStoredCalendar(repos: Repos): string {
  const latest = repos.calendar.latestImport();
  if (latest === null)
    throw new ApiError(
      409,
      "no-calendar",
      "Import the calendar first. There is no calendar yet to compare a new file with.",
    );
  return latest.fileHash;
}

interface ReimportDeps {
  gateway: ResourceGateway;
  repos: Repos;
  packs: PackStore;
  now: () => Date;
}

/**
 * Reads the workbook again and shows what storing it would change: the days
 * it changes, the new wordings, the hand-fixed dates the school rewrote, the
 * import report it would give, and the proposal for each plan its slot
 * changes touch. The file of the latest import again is `unchanged`. Stores
 * nothing.
 */
export async function previewReimport(
  deps: ReimportDeps,
  principal: Principal,
  today: IsoDate,
): Promise<ReimportPreview> {
  const { repos, packs } = deps;
  requireCalendarAccess(principal);
  const latestHash = requireStoredCalendar(repos);
  const read = await readImport(deps);
  const nothing = {
    fileHash: read.fileHash,
    changes: [],
    newEvents: [],
    schoolChangedDates: [],
    preview: NO_PREVIEW,
  };
  if (read.fileHash === latestHash)
    return {
      ...nothing,
      ok: true,
      unchanged: true,
      findings: importSummary(repos)?.shown ?? [],
    };
  if (!read.ok)
    return { ...nothing, ok: false, unchanged: false, findings: read.findings };
  const resolved = reimportChange(read.imported);
  const after = withChange(repos, resolved);
  const summary = importSummary(after);
  if (summary === null) throw new Error("The import was not overlaid.");
  return {
    ok: true,
    unchanged: false,
    fileHash: read.fileHash,
    findings: summary.shown,
    changes: diffCalendar(repos.calendar.rows(), read.imported.rows),
    newEvents: newCandidates(
      loadPlanning(repos).candidates,
      loadPlanning(after).candidates,
    ),
    schoolChangedDates: read.schoolChanged,
    preview: previewResolved(repos, packs, principal, resolved, today),
  };
}

export interface ApplyReimportBody {
  /** The file she previewed (`ReimportPreview.fileHash`). */
  fileHash: string;
  mode: ApplyChangeBody["mode"];
  accept: ApplyChangeBody["accept"];
}

/**
 * Stores the re-import she previewed, as `applyPlanChange` stores a change:
 * the new calendar and, in "apply" mode, the proposals she accepted, in one
 * transaction (409 and nothing stored when a proposal is stale). Refused
 * when the file is no longer the one she previewed, or has an error. The
 * file of the latest import again stores nothing.
 */
export async function applyReimport(
  deps: ReimportDeps,
  principal: Principal,
  body: ApplyReimportBody,
  today: IsoDate,
): Promise<ApplyChangeResult> {
  const { repos, packs, now } = deps;
  requireCalendarAccess(principal);
  const latestHash = requireStoredCalendar(repos);
  const read = await readImport(deps);
  if (read.fileHash !== body.fileHash)
    throw new ApiError(
      409,
      "calendar-changed",
      "The calendar file changed after you looked at it. Look at the changes again before you apply them.",
    );
  if (read.fileHash === latestHash)
    return { disruptions: [], corrections: 0, accepted: [] };
  if (!read.ok)
    throw new ApiError(
      422,
      "calendar-has-errors",
      "This calendar file has errors, so nothing was saved. The calendar you had is still in use.",
    );
  const resolved = reimportChange(read.imported);
  return applyResolved(
    repos,
    packs,
    principal,
    { change: resolved.change, mode: body.mode, accept: body.accept },
    () => resolved,
    today,
    now(),
  );
}
