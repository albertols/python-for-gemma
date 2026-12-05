import type { Checkpoint, ParityReport } from "@planner/domain";
import { fullDayWithYear } from "../../lib/dates.ts";
import { cn } from "../../lib/utils.ts";

/** A slack in words: "level", "2 spare" or "1 short". */
export function slackWords(slack: number): string {
  if (slack === 0) return "level";
  return slack > 0 ? `${slack} spare` : `${-slack} short`;
}

/** "1 lesson", "3 lessons". */
export const lessonsWord = (n: number) =>
  n === 1 ? "1 lesson" : `${n} lessons`;

/** Said when no group is further apart than the timetable alone puts them. */
export const WITHIN_JITTER =
  "The groups are within the timetable's normal difference.";

/** The line that explains jitter: how far apart the timetable alone puts these groups. */
export function jitterSentence(jitter: number): string {
  return jitter === 0
    ? "These groups normally stay level during a fortnight, because of the timetable"
    : `These groups are normally up to ${lessonsWord(jitter)} apart during a fortnight, because of the timetable`;
}

/**
 * The gap today, named only when it is more than the timetable explains
 * (spec 10.7: a day-to-day gap inside the jitter is noise).
 */
export function gapSentence(gap: ParityReport["gapToday"]): string {
  if (gap === null || !gap.beyondJitter) return WITHIN_JITTER;
  return `${gap.ahead} is ${lessonsWord(gap.lessons)} ahead of ${gap.behind}. That is more than the timetable explains.`;
}

/** "12 mark" and "Friday 11 December 2026". */
export function checkpointName(cp: Checkpoint): {
  label: string;
  date: string;
} {
  return { label: cp.label, date: fullDayWithYear(cp.date) };
}

/** The icon beside the words: the words carry the meaning, the icon helps the eye. */
function SlackIcon({ slack }: { slack: number }) {
  // level: an equals sign; spare: a plus in a circle; short: a warning triangle
  const shape =
    slack === 0 ? (
      <path d="M3 6h10M3 10h10" />
    ) : slack > 0 ? (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5v6M5 8h6" />
      </>
    ) : (
      <>
        <path d="M8 2 15 14H1Z" strokeLinejoin="round" />
        <path d="M8 6v4M8 12v.01" />
      </>
    );
  return (
    <svg
      data-icon={slack === 0 ? "level" : slack > 0 ? "spare" : "short"}
      aria-hidden="true"
      focusable="false"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {shape}
    </svg>
  );
}

/** Which cell's options are open. */
export interface OpenCell {
  groupId: string;
  checkpointId: string;
}

/**
 * One row per checkpoint and one column per group: the group's slack before
 * the checkpoint in words, with an icon. A short cell has "See options".
 */
export function ParityTable({
  report,
  open,
  onSeeOptions,
}: {
  report: ParityReport;
  open: OpenCell | null;
  onSeeOptions: (cell: OpenCell, button: HTMLButtonElement) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="mb-2 text-left text-lg font-semibold">
          Slack before each checkpoint
        </caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="px-3 py-2">
              Checkpoint
            </th>
            {report.groupIds.map((g) => (
              <th key={g} scope="col" className="px-3 py-2">
                {g}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.checkpoints.map((c) => {
            const name = checkpointName(c.checkpoint);
            return (
              <tr key={c.checkpoint.id} className="border-b border-border">
                <th scope="row" className="px-3 py-2 font-medium">
                  {name.label}
                  <span className="block text-sm font-normal text-muted-foreground">
                    {name.date}
                  </span>
                </th>
                {report.groupIds.map((g) => {
                  const slack = c.slack[g] ?? 0;
                  const short = slack < 0;
                  const isOpen =
                    open?.groupId === g &&
                    open.checkpointId === c.checkpoint.id;
                  return (
                    <td key={g} className="px-3 py-2 align-top">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5",
                          short ? "font-semibold text-danger" : "",
                        )}
                      >
                        <SlackIcon slack={slack} />
                        {slackWords(slack)}
                      </span>
                      {short ? (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          className="mt-1 block text-sm text-link underline"
                          onClick={(e) =>
                            onSeeOptions(
                              { groupId: g, checkpointId: c.checkpoint.id },
                              e.currentTarget,
                            )
                          }
                        >
                          See options
                          <span className="sr-only">
                            {` for ${g} before ${name.label}`}
                          </span>
                        </button>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
