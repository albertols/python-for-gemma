import { useState } from "react";
import { ApiError } from "../../api/client.ts";
import { useRecordCheckIn, useRecordSitting } from "../../api/queries.ts";
import {
  type AssessmentEntryData,
  answerRequest,
  type SittingBox,
} from "./assessments-model.ts";

/**
 * Answering "Sat" on one assessment, for the Assessments screen and the
 * board's lesson drawer: a sitting for one of hers, the lesson-log answer for
 * a draft. `said` and `problem` are the sentences to show.
 */
export function useAnswerAssessment() {
  const sitting = useRecordSitting();
  const checkIn = useRecordCheckIn();
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");
  const answer = (e: AssessmentEntryData, box: SittingBox, sat: boolean) => {
    setSaid("");
    setProblem("");
    const done = () =>
      setSaid(`Saved: ${e.groupId} ${sat ? "sat" : "did not sit"} ${e.title}.`);
    const failed = (err: unknown) =>
      setProblem(
        err instanceof ApiError
          ? err.message
          : "That could not be saved. Try again.",
      );
    const req = answerRequest(e, box, sat);
    if (req === null) return;
    const handlers = { onSuccess: done, onError: failed };
    if (req.kind === "sitting") sitting.mutate(req, handlers);
    else checkIn.mutate({ entries: req.entries }, handlers);
  };
  return {
    answer,
    said,
    problem,
    busy: sitting.isPending || checkIn.isPending,
  };
}
