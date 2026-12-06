import { createContext } from "react";

/**
 * Which lesson card on the board is opened in place, if any: one at a time. A
 * click or Enter on a card's title opens it to show her plan and files, and a
 * second one closes it. The board provides it; without it (Today, a picture, a
 * test) a title opens the drawer or nothing.
 */
export const LessonExpansion = createContext<{
  expanded: string | null;
  toggle: (key: string) => void;
} | null>(null);

/** What names one card across weeks: its group and its card id. */
export const expansionKey = (groupId: string, cardId: string): string =>
  `${groupId}|${cardId}`;
