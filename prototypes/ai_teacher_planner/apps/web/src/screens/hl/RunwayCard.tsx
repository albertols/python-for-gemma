import type { Runway } from "@planner/domain";
import type { Paper3Data } from "../../api/queries.ts";
import { paper3Sentence, runwaySentence } from "./hl-helper-model.ts";

/** The icon beside the runway's words: the words carry the meaning, the icon helps the eye. */
function RunwayIcon({ enough }: { enough: boolean }) {
  return (
    <svg
      data-icon={enough ? "enough" : "short"}
      aria-hidden="true"
      focusable="false"
      width="20"
      height="20"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="mt-0.5 shrink-0"
    >
      {enough ? (
        <>
          <circle cx="8" cy="8" r="6" />
          <path d="m5 8 2 2 4-4" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M8 2 15 14H1Z" strokeLinejoin="round" />
          <path d="M8 6v4M8 12v.01" />
        </>
      )}
    </svg>
  );
}

/** The next fortnight's HL lessons against the lessons ready to fill them, in words and with an icon. */
export function RunwayCard({
  runway,
  hlGroupId,
}: {
  runway: Runway | null;
  hlGroupId: string;
}) {
  const { enough, text } = runwaySentence(runway, hlGroupId);
  return (
    <section
      aria-label="Runway"
      className="rounded-lg border border-border bg-card p-4 text-card-foreground"
    >
      <h2 className="text-lg font-semibold">Runway</h2>
      <p
        className={`mt-1 flex items-start gap-2 font-medium ${enough ? "" : "text-danger"}`}
      >
        <RunwayIcon enough={enough} />
        <span>{text}</span>
      </p>
    </section>
  );
}

/** The Paper 3 mock: its date (or "no date yet") and the HL lessons before it. */
export function Paper3Card({
  paper3,
  hlGroupId,
}: {
  paper3: Paper3Data;
  hlGroupId: string;
}) {
  return (
    <section aria-label="Paper 3 mock" className="space-y-1">
      <h2 className="text-xl font-semibold">Paper 3 mock</h2>
      <p>{paper3Sentence(paper3, hlGroupId)}</p>
    </section>
  );
}
