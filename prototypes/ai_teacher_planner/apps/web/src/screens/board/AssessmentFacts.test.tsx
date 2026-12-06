import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import type { AssessmentsData } from "../../api/queries.ts";
import {
  DATED_IN_SCHEME,
  schemeNote,
  UNDATED_PLACED,
} from "../assessments/assessments-model.ts";
import {
  AssessmentFacts,
  assessmentItemId,
  DrawerAssessment,
} from "./AssessmentFacts.tsx";

type Entry = AssessmentsData["entries"][number];
const entry = (over: Partial<Entry> = {}): Entry => ({
  courseId: "igcse-business",
  groupId: "11 1",
  itemId: "a-ch2",
  origin: "scheme",
  title: "Unit test",
  type: "Test",
  marks: 40,
  durationMinutes: 30,
  extraTimeMinutes: 37,
  extraTimeWarning: null,
  date: "2026-12-10",
  scheduledDate: "2026-12-08",
  slotKey: "11 1|2026-12-10|3",
  slotUse: "whole",
  state: "planned",
  termId: "T1",
  planned: true,
  noSlot: false,
  ...over,
});
const render = (
  e: Entry,
  today = "2026-12-01",
  covers: string[] = [],
  onAnswer = () => {},
  rule: { reason: string; notice: string | null } | null = null,
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <AssessmentFacts
        entry={e}
        covers={covers}
        today={today}
        busy={false}
        onAnswer={onAnswer}
        rule={rule}
      />
    </MemoryRouter>,
  );

test("the item id of an assessment card is read from its card id", () => {
  expect(assessmentItemId({ id: "11 1:assessment:a-ch2" })).toBe("a-ch2");
  expect(assessmentItemId({ id: "13 1:assessment:draft:c:r4" })).toBe(
    "draft:c:r4",
  );
});

test("a dated assessment of hers says its date is in the scheme, with a link to its row", () => {
  const html = render(entry());
  expect(schemeNote(entry())).toBe(DATED_IN_SCHEME);
  expect(html).toContain(DATED_IN_SCHEME);
  expect(html).toContain('href="/scheme/igcse-business#item-a-ch2"');
  expect(html).toContain("department date");
  expect(html).toContain("30 minutes, 37 with extra time");
  expect(html).toContain("40 marks");
  expect(html).not.toContain("Move to");
});

test("an undated one says it is placed by its order, with the same link", () => {
  const e = entry({ scheduledDate: null, date: "2026-12-10" });
  const html = render(e);
  expect(html).toContain(UNDATED_PLACED);
  expect(html).toContain('href="/scheme/igcse-business#item-a-ch2"');
});

test("a draft from her rule has no scheme note and lists what it covers", () => {
  const e = entry({
    origin: "rule",
    itemId: "draft:c:r4",
    scheduledDate: null,
  });
  expect(schemeNote(e)).toBeNull();
  const html = render(e, "2026-12-01", ["Markets", "Prices"]);
  expect(html).not.toContain("Open in the scheme");
  expect(html).toContain("Covers: Markets, Prices");
});

test("a past one shows the Sat box, the same as the Assessments screen", () => {
  const html = render(
    entry({ date: "2026-11-20", scheduledDate: "2026-11-20" }),
  );
  expect(html).toContain('type="checkbox"');
  expect(html).toContain("Sat");
  expect(render(entry())).not.toContain('type="checkbox"');
});

test("a draft's own reason and notice are in the drawer", () => {
  const e = entry({
    origin: "rule",
    itemId: "draft:c:r4",
    scheduledDate: null,
  });
  const html = render(e, "2026-12-01", [], () => {}, {
    reason: "Your rule: a test after every three chapters.",
    notice: "Two of these fall in the same week.",
  });
  expect(html).toContain("Your rule: a test after every three chapters.");
  expect(html).toContain("Two of these fall in the same week.");
  expect(render(entry())).not.toContain("Your rule");
});

const drawer = (entries: Entry[]) => {
  const qc = new QueryClient();
  qc.setQueryData(["board", "assessments"], { entries });
  qc.setQueryData(["today"], { date: "2026-12-01" });
  const card = {
    id: "11 1:assessment:a-ch2",
    groupId: "11 1",
  } as unknown as Parameters<typeof DrawerAssessment>[0]["card"];
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DrawerAssessment card={card} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

test("an assessment that is not in the plan any more says so, never Loading forever", () => {
  const html = drawer([]);
  expect(html).toContain("This assessment is not in the plan any more.");
  expect(html).not.toContain("Loading");
  expect(drawer([entry()])).toContain("Unit test");
});
