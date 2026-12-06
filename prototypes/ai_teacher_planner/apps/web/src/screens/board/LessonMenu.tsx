import { useId, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Disclosure } from "../../components/ui/disclosure.tsx";
import { OPEN_LESSON_LABEL } from "./LessonDrawer.tsx";
import type { LessonAction } from "./move-model.ts";

/**
 * The lesson's own menu on the board: "Open the lesson" (the drawer) when the
 * board has one, then its actions (`lessonActions`), one button each. An action that cannot be done for this lesson stays in the
 * list, dimmed and with its reason written under it, so she can read why.
 * Choosing one closes the menu and hands over the menu's button, so the
 * focus can go back there when its dialog closes (the panel's own button is
 * gone by then).
 */
export function LessonMenu({
  name,
  onLeft,
  actions,
  onChoose,
  onOpen,
}: {
  /** "13 3, Thursday 26 November, period 3": the menu's name. */
  name: string;
  onLeft: boolean;
  actions: readonly LessonAction[];
  onChoose: (id: LessonAction["id"], returnTo: HTMLElement | null) => void;
  /** Opens the lesson drawer (the board has one), listed first as "Open the lesson". */
  onOpen?: ((returnTo: HTMLElement | null) => void) | undefined;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const ids = useId();
  const triggerOf = () =>
    root.current?.querySelector<HTMLElement>("button[aria-expanded]") ?? null;
  return (
    <span ref={root} data-lesson-menu className="float-right">
      <Disclosure
        label={`Lesson menu, ${name}`}
        buttonLabel={
          <>
            <span aria-hidden="true">⋯</span>
            <span className="sr-only">Lesson menu</span>
          </>
        }
        buttonClassName="!px-1 !py-0 !text-xs"
        panelClassName={`!w-56 font-normal ${onLeft ? "!left-auto right-0" : ""}`}
      >
        {(close) => (
          <div className="flex flex-col gap-2">
            {onOpen ? (
              <Button
                type="button"
                className="w-full"
                onClick={() => {
                  const trigger = triggerOf();
                  close();
                  onOpen(trigger);
                }}
              >
                {OPEN_LESSON_LABEL}
              </Button>
            ) : null}
            {actions.map((action) => (
              <div key={action.id}>
                <Button
                  type="button"
                  className="w-full aria-disabled:opacity-60"
                  aria-disabled={action.unavailable !== null || undefined}
                  aria-describedby={
                    action.unavailable !== null
                      ? `${ids}-${action.id}`
                      : undefined
                  }
                  onClick={() => {
                    if (action.unavailable !== null) return;
                    const trigger = triggerOf();
                    close();
                    onChoose(action.id, trigger);
                  }}
                >
                  {action.label}
                </Button>
                {action.unavailable !== null ? (
                  <p id={`${ids}-${action.id}`} className="mt-1 text-xs">
                    {action.unavailable}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Disclosure>
    </span>
  );
}
