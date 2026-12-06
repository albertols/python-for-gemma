import type { Explanation } from "@planner/domain";
import { WHY_HERE } from "../lib/plan-words.ts";
import { Disclosure } from "./ui/disclosure.tsx";

/**
 * "Why is this here?" in the lesson drawer: the planner's one reason for the
 * lesson's place (`explainPlacement`), and the facts it rests on: the date
 * with the calendar's week label, the timetable cell and the lesson's place
 * in the scheme. It asks her nothing.
 */
export function WhyPopover({
  explanation,
  defaultOpen = false,
}: {
  explanation: Pick<Explanation, "sentence" | "inputs">;
  /** Opens at the start (for a picture or a test). */
  defaultOpen?: boolean;
}) {
  return (
    <Disclosure label={WHY_HERE} defaultOpen={defaultOpen}>
      <p>{explanation.sentence}</p>
      <h3 className="mt-3 font-semibold">What this rests on</h3>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {explanation.inputs.map((i) => (
          <div key={i.label} className="contents">
            <dt className="text-muted-foreground">{i.label}</dt>
            <dd>{i.value}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}
