import { useId } from "react";
import { Button } from "../../components/ui/button.tsx";

export type Step = {
  /** The button's name: "Previous day". */
  name: string;
  go: () => void;
  /** Why the arrow is stopped ("Nothing before 4 September"); null while it can move. */
  reason: string | null;
};

/**
 * An arrow either side of the date the board shows, and the one button back to
 * today. A stopped arrow stays in the page, disabled, with its reason in words
 * beside it (a tooltip is not enough for a keyboard or a phone).
 */
export function BoardNav({
  label,
  previous,
  next,
  back,
}: {
  /** The date the board is on, in words. The panel below carries the real heading. */
  label: string;
  previous: Step;
  next: Step;
  /** "Today", "This week"…: one button. */
  back: { name: string; go: () => void };
}) {
  const id = useId();
  const arrow = (step: Step, glyph: string, side: "prev" | "next") => (
    <Button
      type="button"
      disabled={step.reason !== null}
      aria-label={step.name}
      aria-describedby={step.reason ? `${id}-${side}` : undefined}
      onClick={step.go}
      className="min-w-11"
    >
      <span aria-hidden="true">{glyph}</span>
    </Button>
  );
  const reasons = [previous, next]
    .map((s) => s.reason)
    .filter((r): r is string => r !== null);
  return (
    <div data-board-nav className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {arrow(previous, "←", "prev")}
        <span
          data-board-nav-label
          aria-hidden="true"
          className="min-w-[8rem] text-center text-sm font-semibold"
        >
          {label}
        </span>
        {arrow(next, "→", "next")}
        <Button type="button" onClick={back.go}>
          {back.name}
        </Button>
      </div>
      {reasons.map((r) => (
        <p
          key={r}
          id={`${id}-${r === previous.reason ? "prev" : "next"}`}
          className="text-xs text-muted-foreground"
        >
          {r}
        </p>
      ))}
    </div>
  );
}
