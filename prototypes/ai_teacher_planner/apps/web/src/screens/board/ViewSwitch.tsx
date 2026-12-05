import { type BoardView, VIEWS } from "./view-model.ts";

/**
 * The board's views as one group of radio buttons. The browser makes it one
 * stop for Tab and moves the choice with the arrow keys; moving it opens the
 * view. The chosen one has a ring and a bold label, not only a colour.
 */
export function ViewSwitch({
  view,
  onChange,
}: {
  view: BoardView;
  onChange: (view: BoardView) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="View"
      className="m-0 flex min-w-0 flex-wrap gap-1 border-0 p-0"
    >
      {VIEWS.map((v) => (
        <label
          key={v.id}
          className="inline-flex cursor-pointer items-center justify-center rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-card-foreground transition-colors hover:bg-muted has-[:checked]:bg-muted has-[:checked]:font-semibold has-[:checked]:ring-2 has-[:checked]:ring-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-foreground"
        >
          <input
            type="radio"
            name="board-view"
            className="sr-only"
            checked={v.id === view}
            onChange={() => onChange(v.id)}
          />
          {v.label}
        </label>
      ))}
    </div>
  );
}
