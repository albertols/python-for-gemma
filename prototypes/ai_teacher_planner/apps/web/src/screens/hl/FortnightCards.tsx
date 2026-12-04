import { type ReactNode, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { dayHeading, fullDay } from "../../lib/dates.ts";
import { SPARE_EXPLANATION } from "../../lib/plan-words.ts";
import { lessonsWord } from "../parity/ParityTable.tsx";
import {
  doublePins,
  type LessonCard,
  NOTHING_READY,
  periodsWord,
} from "./hl-helper-model.ts";
import { CheckIcon, PinIcon } from "./icons.tsx";

/** A topic chosen for a card: the lesson each of its slots gets (one pin per slot), and the pins there it replaces. */
export interface SlotChoice {
  slotKey: string;
  itemId: string;
  pins: { slotKey: string; lessonId: string }[];
  replacing: string[];
}

/** What the screen has open in the cards: a choice to preview, or a choice being taken back (the pins it removes). */
export type CardOpen =
  | ({ kind: "slot" } & SlotChoice)
  | { kind: "back"; slotKey: string; pinIds: string[] };

const whenOf = (c: LessonCard) =>
  `${fullDay(c.date)}, ${periodsWord(c.periods).toLowerCase()}`;

/** The topics that could be taught in this card's slot, as radio buttons, with "Use this". */
function ChangePanel({
  card,
  id,
  onUse,
  onBack,
}: {
  card: LessonCard;
  id: string;
  onUse: (choice: SlotChoice) => void;
  onBack: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const when = whenOf(card);
  const choice = card.ready.find((t) => t.itemId === picked);
  return (
    <div id={id} className="mt-3 space-y-3 border-t border-border pt-3">
      {card.ready.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No other HL topic can go here.
        </p>
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">
            {`Teach on ${when} instead`}
          </legend>
          {card.ready.map((t) => (
            <label
              key={t.itemId}
              className="flex cursor-pointer items-start gap-2 text-sm"
            >
              <input
                type="radio"
                name={`teach-${card.slotKey}`}
                value={t.itemId}
                checked={picked === t.itemId}
                onChange={() => setPicked(t.itemId)}
                className="mt-1"
              />
              <span>
                <span className="font-semibold">{t.title}</span>
                {` · ${lessonsWord(t.lessonsLeft)} left`}
                {card.slotKeys.length > 1 && t.lessonsLeft < 2 ? (
                  <span className="block">
                    1 lesson left: period 2 stays as planned
                  </span>
                ) : null}
                {t.why.length > 0 ? (
                  <span className="block text-muted-foreground">
                    {t.why.join("; ")}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        {card.ready.length > 0 ? (
          <Button
            type="button"
            variant="primary"
            disabled={choice === undefined || choice.pinLessonId === null}
            onClick={() =>
              choice?.pinLessonId
                ? onUse({
                    slotKey: card.slotKey,
                    itemId: choice.itemId,
                    pins: doublePins(
                      card.slotKeys,
                      choice.pinLessonId,
                      choice.lessonsLeft,
                    ),
                    replacing: card.chosenPinIds,
                  })
                : undefined
            }
          >
            Use this
            <span className="sr-only">{` on ${when}`}</span>
          </Button>
        ) : null}
        {card.chosen ? (
          <Button type="button" onClick={onBack}>
            Back to the planned topic
            <span className="sr-only">{` on ${when}`}</span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Card({
  card,
  panelOpen,
  open,
  onToggle,
  onUse,
  onBack,
  preview,
}: {
  card: LessonCard;
  panelOpen: boolean;
  open: CardOpen | null;
  onToggle: (opener: HTMLElement) => void;
  onUse: (choice: SlotChoice) => void;
  onBack: () => void;
  preview: ReactNode;
}) {
  const when = whenOf(card);
  const day = dayHeading(card.date);
  const panelId = `change-${card.slotKey.replace(/\W+/g, "-")}`;
  return (
    <li
      aria-label={when}
      className={`flex flex-col rounded-lg border border-border bg-card p-3 text-card-foreground ${panelOpen || open?.slotKey === card.slotKey ? "col-span-full" : ""}`}
    >
      <p className="text-xs font-medium text-muted-foreground">
        {`Week ${card.week.slice(1)} · ${periodsWord(card.periods)}`}
      </p>
      <p className="text-xl font-semibold">{`${day.weekday} ${day.date}`}</p>
      <p className="mt-2 font-semibold">{card.topic}</p>
      {card.progress ? (
        <p className="text-sm text-muted-foreground">{card.progress}</p>
      ) : null}
      {card.chosen ? (
        <p className="mt-1 flex items-center gap-1 text-sm font-medium">
          <PinIcon />
          Your choice
        </p>
      ) : null}
      {card.spare ? (
        <div className="mt-1 text-sm">
          {card.nothingReady ? (
            <p className="font-medium">{NOTHING_READY}.</p>
          ) : null}
          <p className="text-muted-foreground">{SPARE_EXPLANATION}</p>
        </div>
      ) : null}
      {card.reason ? (
        <p className="mt-1 flex items-start gap-1 text-sm">
          <span className="mt-0.5">
            <CheckIcon name="reason" />
          </span>
          <span>{card.reason}</span>
        </p>
      ) : null}
      <div className="mt-auto pt-3">
        <Button
          type="button"
          className="px-3 py-1"
          aria-expanded={panelOpen}
          aria-controls={panelOpen ? panelId : undefined}
          onClick={(e) => onToggle(e.currentTarget)}
        >
          Change
          <span className="sr-only">{` ${when}`}</span>
        </Button>
        {panelOpen ? (
          <ChangePanel card={card} id={panelId} onUse={onUse} onBack={onBack} />
        ) : null}
        {open && open.slotKey === card.slotKey ? (
          <div className="mt-3 border-t border-border pt-3">{preview}</div>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The next fortnight as lesson cards, Week 1 then Week 2 (a double of one
 * topic is one card). "Change" opens the topics that could go in that lesson;
 * choosing one and pressing "Use this" opens the change preview under the
 * card. Nothing is stored before she applies it. Under the grid, the other
 * topics ready now.
 */
export function FortnightCards({
  cards,
  hlGroupId,
  panel,
  open,
  onToggle,
  onUse,
  onBack,
  preview,
  also,
}: {
  cards: readonly LessonCard[];
  hlGroupId: string;
  /** The card whose "Change" is open. */
  panel: string | null;
  open: CardOpen | null;
  onToggle: (slotKey: string, opener: HTMLElement) => void;
  onUse: (choice: SlotChoice) => void;
  onBack: (slotKey: string) => void;
  preview: ReactNode;
  also: readonly { itemId: string; text: string }[];
}) {
  return (
    <section aria-label="Next fortnight" className="space-y-4">
      <h2 className="text-xl font-semibold">Next fortnight</h2>
      {cards.length === 0 ? (
        <p>{`${hlGroupId} has no lesson in the next fortnight.`}</p>
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
          {cards.map((c) => (
            <Card
              key={c.slotKey}
              card={c}
              panelOpen={panel === c.slotKey}
              open={open}
              onToggle={(el) => onToggle(c.slotKey, el)}
              onUse={onUse}
              onBack={() => onBack(c.slotKey)}
              preview={preview}
            />
          ))}
        </ul>
      )}
      {also.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Also ready now:</span>
          <ul className="contents">
            {also.map((a) => (
              <li
                key={a.itemId}
                className="rounded-full border border-border bg-muted px-3 py-1"
              >
                {a.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
