import { Link } from "react-router";
import { useAssessments, useToday } from "../../api/queries.ts";
import { SatBox } from "../assessments/AssessmentTable.tsx";
import {
  type AssessmentEntryData,
  dateWords,
  kindWords,
  lengthWords,
  type SittingBox,
  schemeNote,
  stateWords,
} from "../assessments/assessments-model.ts";
import { useAnswerAssessment } from "../assessments/use-answer-assessment.ts";
import { schemeLink } from "../assessments/WarningsPanel.tsx";
import type { CardModel } from "./board-plan.ts";

/** The item (or draft) id of an assessment card: its card id is "group:assessment:item". */
export function assessmentItemId(card: Pick<CardModel, "id">): string {
  const at = card.id.indexOf(":assessment:");
  return at < 0 ? "" : card.id.slice(at + ":assessment:".length);
}

/**
 * What the drawer says about an assessment card: its title, type, date (and
 * the department's), marks and minutes with extra time, what it covers, its
 * state with the Sat box, and, for one of hers, why the board cannot move it
 * with a link to its row in the scheme.
 */
export function AssessmentFacts({
  entry,
  covers,
  rule = null,
  today,
  busy,
  onAnswer,
  said = "",
  problem = "",
}: {
  entry: AssessmentEntryData;
  covers: readonly string[];
  /** A draft's own reason and notice, from the card; null for one of hers. */
  rule?: { reason: string; notice: string | null } | null;
  today: string;
  busy: boolean;
  onAnswer: (e: AssessmentEntryData, box: SittingBox, sat: boolean) => void;
  said?: string;
  problem?: string;
}) {
  const note = schemeNote(entry);
  return (
    <section
      aria-label="The assessment"
      data-assessment-facts
      className="space-y-1"
    >
      <h3 className="font-semibold">{entry.title}</h3>
      <p>{kindWords(entry)}</p>
      <p>{dateWords(entry)}</p>
      <p className="text-muted-foreground">{lengthWords(entry)}</p>
      {entry.extraTimeWarning === null ? null : (
        <p className="font-medium">{entry.extraTimeWarning}</p>
      )}
      {covers.length === 0 ? null : <p>Covers: {covers.join(", ")}</p>}
      {rule === null ? null : <p>{rule.reason}</p>}
      {rule?.notice ? <p className="font-medium">{rule.notice}</p> : null}
      <p>{stateWords(entry)}</p>
      <SatBox entry={entry} today={today} busy={busy} onAnswer={onAnswer} />
      <div aria-live="polite">
        {said ? <p role="status">{said}</p> : null}
        {problem ? (
          <p role="alert" className="font-medium text-danger">
            {problem}
          </p>
        ) : null}
      </div>
      {note === null ? null : (
        <p>
          {note}{" "}
          <Link
            to={schemeLink(entry.courseId, entry.itemId)}
            className="text-link underline"
          >
            Open in the scheme
            <span className="sr-only">: {entry.title}</span>
          </Link>
        </p>
      )}
    </section>
  );
}

/** The drawer's assessment facts, read from the Assessments data and answered the way that screen answers. */
export function DrawerAssessment({ card }: { card: CardModel }) {
  const assessments = useAssessments();
  const today = useToday();
  const { answer, said, problem, busy } = useAnswerAssessment();
  const itemId = assessmentItemId(card);
  const entry = assessments.data?.entries.find(
    (e) => e.groupId === card.groupId && e.itemId === itemId,
  );
  if (assessments.error)
    return (
      <p role="alert" className="text-danger">
        {assessments.error.message}
      </p>
    );
  if (!assessments.data || !today.data)
    return (
      <p role="status" className="text-muted-foreground">
        Loading the assessment...
      </p>
    );
  if (!entry)
    return <p role="status">This assessment is not in the plan any more.</p>;
  return (
    <AssessmentFacts
      entry={entry}
      covers={card.rule?.covers ?? []}
      rule={card.rule ?? null}
      today={today.data.date}
      busy={busy}
      onAnswer={answer}
      said={said}
      problem={problem}
    />
  );
}
