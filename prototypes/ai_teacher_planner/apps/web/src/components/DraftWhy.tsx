import { reportNameOf, shortReportName } from "@planner/domain";
import { ApiError } from "../api/client.ts";
import { useMakeItMine, useSetSkip } from "../api/queries.ts";
import { MAKE_IT_MINE, NOT_THIS_TIME, WHY_HERE } from "../lib/plan-words.ts";
import type { CardModel } from "../screens/board/board-plan.ts";
import { Button } from "./ui/button.tsx";
import { Disclosure } from "./ui/disclosure.tsx";

type Rule = NonNullable<CardModel["rule"]>;

/** "Covers Prices and Markets": the lessons a draft is about, in the scheme's own titles. */
function coversLine(titles: readonly string[]): string {
  if (titles.length === 0) return "";
  if (titles.length === 1) return `Covers ${titles[0]}`;
  if (titles.length === 2) return `Covers ${titles[0]} and ${titles[1]}`;
  return `Covers ${titles[0]} to ${titles.at(-1)} (${titles.length} topics)`;
}

/** What a successful answer says: where to review it and how to take it back. */
export function DraftAnswered({
  kind,
  reportName,
}: {
  kind: "mine" | "skip";
  reportName: string;
}) {
  return (
    <p role="status" className="mt-1">
      {kind === "mine"
        ? `${reportName} is now your own assessment.`
        : `${reportName} is left out this time.`}{" "}
      Press See what changes to review the plan. You can undo this on the scheme
      of work.
    </p>
  );
}

/**
 * "Why is this here?" on a drafted assessment's card: the reason, the notice
 * when the draft had to be placed early, and what it covers. While the draft is
 * still to come, her two answers are here too: make it hers, or not this time.
 */
export function DraftWhy({
  rule,
  onLeft,
  defaultOpen = false,
}: {
  rule: Rule;
  onLeft: boolean;
  defaultOpen?: boolean;
}) {
  const mine = useMakeItMine(rule.courseId);
  const skip = useSetSkip(rule.courseId);
  const busy = mine.isPending || skip.isPending;
  const failure = mine.error ?? skip.error;
  const covers = coversLine(rule.covers);
  const reportName = shortReportName(reportNameOf(rule.reportKey));
  return (
    <span className="mt-0.5 block">
      <Disclosure
        label={WHY_HERE}
        buttonClassName="!px-1 !py-0 !text-xs"
        panelClassName={`font-normal ${onLeft ? "!left-auto right-0" : ""}`}
        defaultOpen={defaultOpen}
      >
        <p>{rule.reason}</p>
        {rule.notice ? <p className="mt-1">{rule.notice}</p> : null}
        {covers ? <p className="mt-1">{covers}</p> : null}
        {rule.state === "planned" ? (
          <p className="mt-2 font-medium">
            {`These answer ${reportName} for all your groups`}
          </p>
        ) : null}
        {rule.state === "planned" ? (
          <div className="mt-1 flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => mine.mutate(rule.reportKey)}
            >
              {MAKE_IT_MINE}
              <span className="sr-only">{` for ${reportName}`}</span>
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                skip.mutate({ reportKey: rule.reportKey, skipped: true })
              }
            >
              {NOT_THIS_TIME}
              <span className="sr-only">{` for ${reportName}`}</span>
            </Button>
          </div>
        ) : null}
        {mine.isSuccess ? (
          <DraftAnswered kind="mine" reportName={reportName} />
        ) : skip.isSuccess ? (
          <DraftAnswered kind="skip" reportName={reportName} />
        ) : null}
        {failure ? (
          <p role="alert" className="mt-1 text-danger">
            {failure instanceof ApiError
              ? failure.message
              : "The planner could not be reached."}
          </p>
        ) : null}
      </Disclosure>
    </span>
  );
}
