import type { FlexEdit, PlacementState } from "@planner/domain";

/**
 * The words the board, Today and the proposal dialog use for a plan. Kept
 * here so shared components do not reach into a screen for them.
 */

/** The words for each state, so colour is never the only difference. */
export const STATE_LABEL: Record<PlacementState, string> = {
  planned: "Planned",
  assumed: "Assumed taught",
  taught: "Taught",
  cover: "Cover",
  homework: "Set as homework",
  skipped: "Not finished: teach it again",
  half: "Half done: carry on next lesson",
  declared: "Declared",
};

/** The index's explanation of a spare lesson, the revision block's, and an extra lesson's "why": the domain's, so "Why is this here?" and the cards say the same words. */
export {
  extraWhy,
  REVISION_EXPLANATION,
  SPARE_EXPLANATION,
} from "@planner/domain";

/** A spare lesson's name on the board when she has not renamed it. */
export const SPARE_WORD = "Spare lesson";

export const PURPOSE_LABEL: Record<NonNullable<FlexEdit["purpose"]>, string> = {
  "exam-practice": "Exam practice",
  support: "Support activities",
  "independent-study": "Independent study",
  revision: "Revision and exam practice",
};

/** The second line of a drafted assessment's card, and its label on Today. */
export const DRAFT_LABEL = "Assessment (from your rule)";

/** The disclosure on a draft's card: why the planner put it there. */
export const WHY_HERE = "Why is this here?";

/** "3 of 3 · extra": an extra lesson's second line, which reads like her own lesson's "2 of 3". */
export const EXTRA_MARK = "extra";
export const extraSub = (
  index: number,
  of: number | null,
  extra = true,
): string => `${index} of ${of}${extra ? ` · ${EXTRA_MARK}` : ""}`;

/** The two answers to a draft: keep it as her own, or leave it out for this report. */
export const MAKE_IT_MINE = "Make it mine";
export const NOT_THIS_TIME = "Not this time";

/** What a drafted assessment's check-in row can say, and the question it asks. */
export const SAT_AS_PLANNED = "Sat as planned";
export const NOT_SAT = "Not sat";

/** Today's words for an assessment in a lesson's place: its title, and where it came from. */
export function todayAssessmentWords(a: {
  title: string;
  slotUse: "whole" | "in-lesson";
  fromRule: boolean;
}): { chip: string; whole: string } {
  const source = a.fromRule ? ` · ${DRAFT_LABEL}` : "";
  return {
    chip: `with ${a.title}${source}`,
    whole: `${a.title} (assessment, whole lesson)${source}`,
  };
}

/** M3: a lesson whose slot was hit after the plan was accepted, waiting for her choice. */
export const NEEDS_DECISION = "Needs a decision";
