import { extraWhy, WHY_HERE } from "../lib/plan-words.ts";
import type { CardModel } from "../screens/board/board-plan.ts";
import { Disclosure } from "./ui/disclosure.tsx";

type Extra = NonNullable<CardModel["extra"]>;

/**
 * "Why is this here?" on an extra lesson's card: the reason it was given (from
 * the list she locked), and which of the chapter's extra lessons this is. It
 * asks her nothing; she changes extras on the scheme screen.
 */
export function ExtraWhy({
  extra,
  onLeft,
  defaultOpen = false,
}: {
  extra: Extra;
  onLeft: boolean;
  defaultOpen?: boolean;
}) {
  return (
    <span className="mt-0.5 block">
      <Disclosure
        label={WHY_HERE}
        buttonClassName="!px-1 !py-0 !text-xs"
        panelClassName={`font-normal ${onLeft ? "!left-auto right-0" : ""}`}
        defaultOpen={defaultOpen}
      >
        <p>{extraWhy(extra.reason)}</p>
        <p className="mt-1">
          {`This is extra lesson ${extra.n} of ${extra.of} for this chapter. It takes one of your spare lessons.`}
        </p>
      </Disclosure>
    </span>
  );
}
