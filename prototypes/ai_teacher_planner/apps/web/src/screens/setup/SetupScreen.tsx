import type { ReactNode } from "react";
import { CalendarImportCard } from "./CalendarImportCard.tsx";
import { ContentFoldersCard } from "./ContentFoldersCard.tsx";
import { DisruptionsCard } from "./DisruptionsCard.tsx";
import { EventsCard } from "./EventsCard.tsx";
import { ExamsCard } from "./ExamsCard.tsx";
import { PacksCard } from "./PacksCard.tsx";
import { PositionsCard } from "./PositionsCard.tsx";
import {
  SETUP_SECTIONS,
  SetupMenu,
  SetupOverview,
  type SetupSlug,
} from "./SetupSections.tsx";
import { TermsCard } from "./TermsCard.tsx";
import { TimetableEditor } from "./TimetableEditor.tsx";

/** The cards of each section, unchanged, in the order they show. */
const CARDS: Record<SetupSlug, ReactNode> = {
  calendar: (
    <>
      <CalendarImportCard />
      <TermsCard />
    </>
  ),
  groups: (
    <>
      <PositionsCard />
      <PacksCard />
      <ContentFoldersCard />
    </>
  ),
  "lessons-off": (
    <>
      <DisruptionsCard />
      <EventsCard />
    </>
  ),
  exams: <ExamsCard />,
  timetable: <TimetableEditor />,
};

/** /setup: the five parts, and what needs her in each. */
export function SetupScreen() {
  return (
    <section aria-labelledby="setup-title">
      <h1 id="setup-title" className="text-2xl font-semibold">
        Setup
      </h1>
      <p className="mt-2 text-muted-foreground">
        Everything the planner needs from you, in five parts.
      </p>
      <div className="mt-6">
        <SetupOverview />
      </div>
    </section>
  );
}

/** One part of Setup on its own page, with the menu to the others. */
export function SetupSectionScreen({ section }: { section: SetupSlug }) {
  const label = SETUP_SECTIONS.find((s) => s.slug === section)?.label;
  return (
    <section aria-labelledby="setup-title">
      <h1 id="setup-title" className="text-2xl font-semibold">
        Setup: {label}
      </h1>
      <SetupMenu current={section} />
      {/* keyed, so no card keeps its state from another section */}
      <div key={section} className="mt-6 space-y-6">
        {CARDS[section]}
      </div>
    </section>
  );
}
