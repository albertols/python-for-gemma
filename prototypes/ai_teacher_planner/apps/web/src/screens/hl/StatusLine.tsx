import type { Runway } from "@planner/domain";
import { runwaySentence } from "./hl-helper-model.ts";
import { CheckIcon, WarnIcon } from "./icons.tsx";

/**
 * The runway as one line under the heading: the next fortnight's HL lessons
 * against the lessons ready, in words, with an icon that only helps the eye.
 */
export function StatusLine({
  runway,
  hlGroupId,
}: {
  runway: Runway | null;
  hlGroupId: string;
}) {
  const { enough, text } = runwaySentence(runway, hlGroupId);
  return (
    <p
      className={`flex items-start gap-2 text-lg font-medium ${enough ? "" : "text-danger"}`}
    >
      <span className="mt-1">
        {enough ? <CheckIcon name="enough" /> : <WarnIcon name="short" />}
      </span>
      <span>{text}</span>
    </p>
  );
}
