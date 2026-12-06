import {
  type AssessmentRule,
  type CatchUpOption,
  lastDaysBeforeBreaks,
  type ParityReport,
  type PlanInputs,
  type Position,
  type Proposal,
  type SowItem,
} from "@planner/domain";
import {
  keepPreviousData,
  QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { InferRequestType, InferResponseType } from "hono/client";
import type { RuleView } from "../screens/scheme/assessment-rule-model.ts";
import type { ExtraTimeView } from "../screens/scheme/extra-time-model.ts";
import { ApiError, api, call, PlannerNotRunning } from "./client.ts";

/** One try: when the planner is not running, say so at once instead of waiting. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

export type PlannerConfig = InferResponseType<typeof api.api.config.$get, 200>;

export function useConfig() {
  return useQuery({
    queryKey: ["config"],
    queryFn: () => call<PlannerConfig>(() => api.api.config.$get()),
  });
}

/** What the board shows is built from these, so anything that changes the calendar or timetable refreshes them. */
function invalidateBoard(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["fortnights"] });
  void qc.invalidateQueries({ queryKey: ["board"] });
  void qc.invalidateQueries({ queryKey: ["today"] });
}

export type ImportSummary = NonNullable<
  InferResponseType<(typeof api.api.calendar.import)["$get"], 200>
>;
export type Term = InferResponseType<typeof api.api.terms.$get, 200>[number];
export type TimetableData = InferResponseType<
  typeof api.api.timetable.$get,
  200
>;
export type ReportIssue = ImportSummary["reportIssues"][number];

export function useImportSummary() {
  return useQuery({
    queryKey: ["calendar-import"],
    queryFn: () =>
      call<ImportSummary | null>(() => api.api.calendar.import.$get()),
  });
}

/** The import changes the calendar, so everything built from it is stale. */
export function useRunImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<ImportSummary>(() => api.api.calendar.import.$post()),
    onSuccess: (summary) => {
      qc.setQueryData(["calendar-import"], summary);
      void qc.invalidateQueries({ queryKey: ["audit"] });
      invalidateBoard(qc);
    },
  });
}

export function useSaveReportDate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ issue, date }: { issue: ReportIssue; date: string }) =>
      issue.kind === "report-window"
        ? call<ImportSummary>(() =>
            api.api.reports.windows[":id"].date.$put({
              param: { id: issue.id },
              json: {
                field: issue.field as "dataDeadline" | "hodReview" | "sentHome",
                date,
              },
            }),
          )
        : call<ImportSummary>(() =>
            api.api.reports.evenings[":id"].date.$put({
              param: { id: issue.id },
              json: { date },
            }),
          ),
    onSuccess: (summary) => {
      qc.setQueryData(["calendar-import"], summary);
      void qc.invalidateQueries({ queryKey: ["today"] });
    },
  });
}

export function useTerms() {
  return useQuery({
    queryKey: ["terms"],
    queryFn: () => call<Term[]>(() => api.api.terms.$get()),
  });
}

export function useSaveTerms() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (terms: Term[]) =>
      call<Term[]>(() => api.api.terms.$put({ json: terms })),
    onSuccess: (terms) => {
      qc.setQueryData(["terms"], terms);
      invalidateBoard(qc);
    },
  });
}

export function useTimetable() {
  return useQuery({
    queryKey: ["timetable"],
    queryFn: () => call<TimetableData>(() => api.api.timetable.$get()),
  });
}

export type TimetableVersionData = TimetableData["versions"][number];

export function useSaveTimetable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      entries,
      duties,
    }: Pick<TimetableVersionData, "id" | "entries" | "duties">) =>
      call<TimetableVersionData>(() =>
        api.api.timetable[":id"].$put({
          param: { id },
          json: { entries, duties },
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["timetable"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      invalidateBoard(qc);
    },
  });
}

/** A reviewed grid replaced the stored one: the timetable is fetched again (the promise settles when it has arrived), and what is built from it is stale. */
export function refreshAfterTimetableChange(qc: QueryClient): Promise<void> {
  void qc.invalidateQueries({ queryKey: ["audit"] });
  invalidateBoard(qc);
  return qc.refetchQueries({ queryKey: ["timetable"] });
}

/** A picture of her timetable goes up as a multipart form, so this call is made by hand; the `x-planner-upload` header is what the API checks. The job it starts only suggests a grid. */
export function useUploadTimetablePicture(versionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return call<{ id: string }>(() =>
        fetch(
          `/api/timetable/image?versionId=${encodeURIComponent(versionId)}`,
          {
            method: "POST",
            headers: { "x-planner-upload": "1" },
            body: form,
          },
        ),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai"] }),
  });
}

export function useCreateTimetableVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { validFrom: string; copyOf: string }) =>
      call<TimetableVersionData>(() =>
        api.api.timetable.versions.$post({ json: input }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["timetable"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      invalidateBoard(qc);
    },
  });
}

export type Fortnights = InferResponseType<typeof api.api.fortnights.$get, 200>;
export type BoardDays = InferResponseType<
  typeof api.api.calendar.days.$get,
  200
>;
export type BoardSlots = InferResponseType<typeof api.api.slots.$get, 200>;

export function useFortnights() {
  return useQuery({
    queryKey: ["fortnights"],
    queryFn: () => call<Fortnights>(() => api.api.fortnights.$get()),
  });
}

/** Only the dates of the fortnight on screen, not the whole year. */
export function useBoardDays(from: string | null, to: string | null) {
  return useQuery({
    queryKey: ["board", "days", from, to],
    enabled: from !== null && to !== null,
    queryFn: () =>
      call<BoardDays>(() =>
        api.api.calendar.days.$get({
          query: { from: from ?? "", to: to ?? "" },
        }),
      ),
  });
}

const breakDaysOf = (days: BoardDays): ReadonlySet<string> =>
  new Set(lastDaysBeforeBreaks(days));

/** The days that end before a break of a week or more, found in the whole calendar. */
export function useLastDaysBeforeBreaks() {
  return useQuery({
    queryKey: ["board", "days", "all"],
    queryFn: () =>
      call<BoardDays>(() => api.api.calendar.days.$get({ query: {} })),
    select: breakDaysOf,
  });
}

export function useBoardSlots(from: string | null, to: string | null) {
  return useQuery({
    queryKey: ["board", "slots", from, to],
    enabled: from !== null && to !== null,
    queryFn: () =>
      call<BoardSlots>(() =>
        api.api.slots.$get({ query: { from: from ?? "", to: to ?? "" } }),
      ),
  });
}

export type TodayData = InferResponseType<typeof api.api.today.$get, 200>;
export type AuditData = InferResponseType<typeof api.api.audit.$get, 200>;

export function useToday() {
  return useQuery({
    queryKey: ["today"],
    queryFn: () => call<TodayData>(() => api.api.today.$get()),
  });
}

export function useAudit() {
  return useQuery({
    queryKey: ["audit"],
    queryFn: () => call<AuditData>(() => api.api.audit.$get()),
  });
}

/** The calendar's own words for one day (a holiday's name), if it has any. */
export function useDayText(date: string | null) {
  return useQuery({
    queryKey: ["board", "days", date, date],
    enabled: date !== null,
    queryFn: () =>
      call<BoardDays>(() =>
        api.api.calendar.days.$get({
          query: { from: date ?? "", to: date ?? "" },
        }),
      ),
    select: (days) => days[0]?.text ?? null,
  });
}

export type Disruption = InferResponseType<
  typeof api.api.disruptions.$get,
  200
>[number];
export type DisruptionBody = InferRequestType<
  typeof api.api.disruptions.$post
>["json"];
export type DisruptionHits = InferResponseType<
  (typeof api.api.disruptions.preview)["$post"],
  200
>["hits"];

/** Cancelling or restoring lessons changes what the board, Today and the audit show. */
function invalidateLessons(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["disruptions"] });
  void qc.removeQueries({ queryKey: ["disruption-preview"] });
  void qc.invalidateQueries({ queryKey: ["audit"] });
  invalidateBoard(qc);
}

export function useDisruptions() {
  return useQuery({
    queryKey: ["disruptions"],
    queryFn: () => call<Disruption[]>(() => api.api.disruptions.$get()),
  });
}

/** Every slot of the year, to count the lessons each cancellation took. */
export function useAllSlots() {
  return useQuery({
    queryKey: ["board", "slots", "all"],
    queryFn: () => call<BoardSlots>(() => api.api.slots.$get({ query: {} })),
  });
}

/** The lessons a cancellation would take. Nothing is stored. */
export function useDisruptionPreview(body: DisruptionBody | null) {
  return useQuery({
    queryKey: ["disruption-preview", body],
    enabled: body !== null,
    queryFn: () =>
      call<{ hits: DisruptionHits }>(() =>
        api.api.disruptions.preview.$post({
          json: body as DisruptionBody,
        }),
      ),
    select: (r) => r.hits,
  });
}

export function useCreateDisruption() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DisruptionBody) =>
      call<Disruption[]>(() => api.api.disruptions.$post({ json: body })),
    onSuccess: () => invalidateLessons(qc),
  });
}

export function useRemoveDisruptionBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) =>
      call<{ removed: number }>(() =>
        api.api.disruptions.batch[":batchId"].$delete({ param: { batchId } }),
      ),
    onSuccess: () => invalidateLessons(qc),
  });
}

export type Corrections = InferResponseType<
  typeof api.api.calendar.corrections.$get,
  200
>;
export type LabelCorrectionBody = InferRequestType<
  (typeof api.api.calendar.corrections.labels)[":date"]["$put"]
>["json"];
export type ResolutionBody = InferRequestType<
  (typeof api.api.calendar.corrections.resolutions)[":date"]["$put"]
>["json"];

export function useCorrections() {
  return useQuery({
    queryKey: ["corrections"],
    queryFn: () => call<Corrections>(() => api.api.calendar.corrections.$get()),
  });
}

/** One day as the calendar and her corrections make it. */
export function useDay(date: string) {
  return useQuery({
    queryKey: ["board", "days", date, date],
    queryFn: () =>
      call<BoardDays>(() =>
        api.api.calendar.days.$get({ query: { from: date, to: date } }),
      ),
    select: (days) => days[0] ?? null,
  });
}

/** A correction or decision changes the report, the board, Today, the audit and the cancelled lessons. */
function invalidateCorrections(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["calendar-import"] });
  void qc.invalidateQueries({ queryKey: ["corrections"] });
  invalidateLessons(qc);
}

export function useSetLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ date, ...json }: { date: string } & LabelCorrectionBody) =>
      call<unknown>(() =>
        api.api.calendar.corrections.labels[":date"].$put({
          param: { date },
          json,
        }),
      ),
    onSuccess: () => invalidateCorrections(qc),
  });
}

export function useRemoveLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string) =>
      call<unknown>(() =>
        api.api.calendar.corrections.labels[":date"].$delete({
          param: { date },
        }),
      ),
    onSuccess: () => invalidateCorrections(qc),
  });
}

export function useSetResolution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ date, ...json }: { date: string } & ResolutionBody) =>
      call<unknown>(() =>
        api.api.calendar.corrections.resolutions[":date"].$put({
          param: { date },
          json,
        }),
      ),
    onSuccess: () => invalidateCorrections(qc),
  });
}

export function useRemoveResolution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string) =>
      call<unknown>(() =>
        api.api.calendar.corrections.resolutions[":date"].$delete({
          param: { date },
        }),
      ),
    onSuccess: () => invalidateCorrections(qc),
  });
}

export type EventItem = InferResponseType<
  typeof api.api.events.$get,
  200
>[number];
export type StaleEvent = InferResponseType<
  typeof api.api.events.stale.$get,
  200
>[number];
export type ClassificationBody = InferRequestType<
  (typeof api.api.events.classifications)[":id"]["$put"]
>["json"];

export function useEvents() {
  return useQuery({
    queryKey: ["events"],
    queryFn: () => call<EventItem[]>(() => api.api.events.$get()),
  });
}

export function useStaleEvents() {
  return useQuery({
    queryKey: ["events", "stale"],
    queryFn: () => call<StaleEvent[]>(() => api.api.events.stale.$get()),
  });
}

/** Confirming or undoing an event changes the list, the lessons, the board, Today and the audit. */
function invalidateEvents(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["events"] });
  void qc.invalidateQueries({ queryKey: ["calendar-import"] });
  void qc.invalidateQueries({ queryKey: ["audit"] });
  void qc.invalidateQueries({ queryKey: ["board", "slots"] });
  invalidateBoard(qc);
}

export function useSaveClassification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: { id: string } & ClassificationBody) =>
      call<unknown>(() =>
        api.api.events.classifications[":id"].$put({ param: { id }, json }),
      ),
    onSuccess: () => invalidateEvents(qc),
  });
}

export function useRemoveClassification() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call<unknown>(() =>
        api.api.events.classifications[":id"].$delete({ param: { id } }),
      ),
    onSuccess: () => invalidateEvents(qc),
  });
}

export type Exam = InferResponseType<typeof api.api.exams.$get, 200>[number];
export type ExamBody = InferRequestType<typeof api.api.exams.$post>["json"];

export function useExams() {
  return useQuery({
    queryKey: ["exams"],
    queryFn: () => call<Exam[]>(() => api.api.exams.$get()),
  });
}

/** An exam shows in Coming up on Today and in the audit's last-lesson list. */
function invalidateExams(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["exams"] });
  void qc.invalidateQueries({ queryKey: ["today"] });
}

export function useCreateExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ExamBody) =>
      call<Exam>(() => api.api.exams.$post({ json: body })),
    onSuccess: () => invalidateExams(qc),
  });
}

export function useUpdateExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...json }: { id: string } & ExamBody) =>
      call<Exam>(() => api.api.exams[":id"].$put({ param: { id }, json })),
    onSuccess: () => invalidateExams(qc),
  });
}

export function useRemoveExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call<unknown>(() => api.api.exams[":id"].$delete({ param: { id } })),
    onSuccess: () => invalidateExams(qc),
  });
}

export type TodoLists = InferResponseType<typeof api.api.todos.$get, 200>;
export type TodoNoteData = TodoLists["today"][number];
export type TodoBody = InferRequestType<typeof api.api.todos.$post>["json"];

export function useTodos(date: string) {
  return useQuery({
    queryKey: ["todos", date],
    queryFn: () =>
      call<TodoLists>(() => api.api.todos.$get({ query: { date } })),
  });
}

export function useAddTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: TodoBody) =>
      call<TodoNoteData>(() => api.api.todos.$post({ json })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["todos"] }),
  });
}

/** The box ticks at once; the lists are fetched again after the API answers, and put right if it refused. */
export function useUpdateTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, done }: { id: string; done: boolean }) =>
      call<TodoNoteData>(() =>
        api.api.todos[":id"].$patch({ param: { id }, json: { done } }),
      ),
    onMutate: ({ id, done }) => {
      void qc.cancelQueries({ queryKey: ["todos"] });
      qc.setQueriesData<TodoLists>({ queryKey: ["todos"] }, (lists) => {
        if (!lists) return lists;
        const mark = (notes: TodoNoteData[]) =>
          notes.map((n) => (n.id === id ? { ...n, done } : n));
        return {
          today: mark(lists.today),
          week: mark(lists.week),
          stillToDo: mark(lists.stillToDo),
        };
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["todos"] }),
  });
}

export function useRemoveTodo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call<{ ok: true }>(() => api.api.todos[":id"].$delete({ param: { id } })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["todos"] }),
  });
}

export type HomeworkData = InferResponseType<
  typeof api.api.homework.$get,
  200
>["items"][number];
export type HomeworkBody = InferRequestType<
  typeof api.api.homework.$post
>["json"];

/**
 * Every homework she set, each resolved to the lesson she checks it in. Under
 * the board's key: a plan change (a move) can change that lesson, so anything
 * that refreshes the board refreshes this too.
 */
export function useHomework() {
  return useQuery({
    queryKey: ["board", "homework"],
    queryFn: () =>
      call<{ items: HomeworkData[] }>(() => api.api.homework.$get()),
  });
}

export function useAddHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: HomeworkBody) =>
      call<HomeworkData>(() => api.api.homework.$post({ json })),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ["board", "homework"] }),
  });
}

/** "Checked" or "Not checked yet": a note she saves, not a plan change, so no preview. */
export function useCheckHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, checked }: { id: string; checked: boolean }) =>
      call<HomeworkData>(() =>
        api.api.homework[":id"].$patch({ param: { id }, json: { checked } }),
      ),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ["board", "homework"] }),
  });
}

export function useRemoveHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call<{ ok: true }>(() =>
        api.api.homework[":id"].$delete({ param: { id } }),
      ),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ["board", "homework"] }),
  });
}

export type CourseRow = InferResponseType<
  typeof api.api.courses.$get,
  200
>[number];
export type PackData = InferResponseType<
  (typeof api.api.packs)[":courseId"]["$get"],
  200
>;
export type PackReviewNotes = NonNullable<PackData["review"]>;

export function useCourses() {
  return useQuery({
    queryKey: ["courses"],
    queryFn: () => call<CourseRow[]>(() => api.api.courses.$get()),
  });
}

/** The draft, the locked pack and the AI's notes beside the draft. */
export function usePack(courseId: string) {
  return useQuery({
    queryKey: ["packs", courseId],
    queryFn: () =>
      call<PackData>(() =>
        api.api.packs[":courseId"].$get({ param: { courseId } }),
      ),
  });
}

/** Her corrections to the draft. The answer is the stored draft, so the screen shows what was saved. */
export function useSaveDraftPack(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (pack: NonNullable<PackData["draft"]>) =>
      call<NonNullable<PackData["draft"]>>(() =>
        api.api.packs[":courseId"].draft.$put({
          param: { courseId },
          json: pack,
        }),
      ),
    onSuccess: (draft) => {
      qc.setQueryData<PackData>(["packs", courseId], (old) =>
        old ? { ...old, draft } : old,
      );
      // saving can clear the ticks of units she changed, so the stored list is read again
      void qc.invalidateQueries({ queryKey: ["packs", courseId] });
    },
  });
}

/** Locking is her review of the draft. A locked pack is what planning needs, so the course list is stale too. */
export function useLockPack(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<NonNullable<PackData["locked"]>>(() =>
        api.api.packs[":courseId"].lock.$post({ param: { courseId } }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["packs", courseId] });
      void qc.invalidateQueries({ queryKey: ["courses"] });
    },
  });
}

const NO_NOTES: PackReviewNotes = {
  linkReasons: [],
  unsure: [],
  meta: null,
  checkedUnits: [],
};

/** Ticks or unticks a unit. The box follows at once; if the planner refuses, the stored list comes back. */
export function useSetUnitChecked(courseId: string) {
  const qc = useQueryClient();
  const key = ["packs", courseId];
  return useMutation({
    mutationFn: ({ unitId, checked }: { unitId: string; checked: boolean }) =>
      call<{ checkedUnits: string[] }>(() =>
        api.api.packs[":courseId"].draft.checked.$put({
          param: { courseId },
          json: { unitId, checked },
        }),
      ),
    onMutate: ({ unitId, checked }) => {
      qc.setQueryData<PackData>(key, (old) => {
        if (!old) return old;
        const notes = old.review ?? NO_NOTES;
        const others = notes.checkedUnits.filter((id) => id !== unitId);
        return {
          ...old,
          review: {
            ...notes,
            checkedUnits: checked ? [...others, unitId] : others,
          },
        };
      });
    },
    onError: () => void qc.invalidateQueries({ queryKey: key }),
  });
}

type RawSchemeData = InferResponseType<
  (typeof api.api.scheme)[":courseId"]["$get"],
  200
>;
/** The scheme as the API sends it, with its items as the domain types them (`forReport` is absent, never `undefined`). */
export type SchemeData = Omit<RawSchemeData, "items"> & { items: SowItem[] };

/** The response type of a JSON route says `forReport?: string | undefined`; JSON has no `undefined`, so dropping the key changes nothing. */
export function exactItem(item: RawSchemeData["items"][number]): SowItem {
  const { prerequisitesProvenance, addedByHer, ...own } = item;
  const base = {
    ...own,
    ...(prerequisitesProvenance === undefined
      ? {}
      : { prerequisitesProvenance }),
    ...(addedByHer === undefined ? {} : { addedByHer }),
  };
  if (item.assessment === null) return { ...base, assessment: null };
  const { forReport, ...rest } = item.assessment;
  return {
    ...base,
    assessment: forReport === undefined ? rest : { ...rest, forReport },
  };
}
export type SchemeBody = InferRequestType<
  (typeof api.api.scheme)[":courseId"]["$put"]
>["json"];
export type ImportSources = InferResponseType<
  (typeof api.api.scheme)[":courseId"]["import-sources"]["$get"],
  200
>;
export type ImportPreview = InferResponseType<
  (typeof api.api.scheme)[":courseId"]["import"]["$post"],
  200
>;

const schemeQuery = (courseId: string) => ({
  queryKey: ["scheme", courseId],
  queryFn: () =>
    call<RawSchemeData>(() =>
      api.api.scheme[":courseId"].$get({ param: { courseId } }),
    ).then(
      (data): SchemeData => ({ ...data, items: data.items.map(exactItem) }),
    ),
});

export function useScheme(courseId: string, enabled: boolean) {
  return useQuery({ ...schemeQuery(courseId), enabled });
}

/** The schemes of several courses at once: a change's preview names the lessons of every plan it touches. */
export function useSchemes(courseIds: readonly string[]) {
  return useQueries({ queries: courseIds.map((id) => schemeQuery(id)) });
}

/** What the engine is given to plan the course today. The scheme screen works its totals from this. */
export function usePlanInputs(courseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["plan-inputs", courseId],
    enabled,
    queryFn: () =>
      call<PlanInputs>(() =>
        api.api.plans[":courseId"].inputs.$get({ param: { courseId } }),
      ),
  });
}

/** A changed scheme or revision length changes the totals, the plan's freshness, the board, Today and the audit. */
export function invalidateScheme(qc: QueryClient, courseId: string) {
  void qc.invalidateQueries({ queryKey: ["scheme", courseId] });
  // the HL prerequisite map shows the scheme's prerequisites
  void qc.invalidateQueries({ queryKey: ["hl-map", courseId] });
  void qc.invalidateQueries({ queryKey: ["plan-inputs", courseId] });
  // her own assessments decide which drafts the rule still makes
  void qc.invalidateQueries({ queryKey: ["assessment-rule", courseId] });
  void qc.invalidateQueries({ queryKey: ["courses"] });
  void qc.invalidateQueries({ queryKey: ["audit"] });
  invalidateBoard(qc);
}

export function useSaveScheme(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SchemeBody) =>
      call<{ ok: true }>(() =>
        api.api.scheme[":courseId"].$put({ param: { courseId }, json: body }),
      ),
    onSuccess: (_ok, body) => {
      // what she saved is what the screen shows until the stored scheme has been read again
      qc.setQueryData<SchemeData>(["scheme", courseId], (old) =>
        old ? { ...old, items: body.items, overrides: body.overrides } : old,
      );
      invalidateScheme(qc, courseId);
    },
  });
}

export function useSetCourseEnd(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (endsOn: string | null) =>
      call<unknown>(() =>
        api.api.courses[":courseId"].$put({
          param: { courseId },
          json: { endsOn },
        }),
      ),
    onSuccess: () => invalidateScheme(qc, courseId),
  });
}

export function useSetRevisionWeeks(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (revisionWeeks: number) =>
      call<unknown>(() =>
        api.api.courses[":courseId"].$put({
          param: { courseId },
          json: { revisionWeeks },
        }),
      ),
    onSuccess: () => invalidateScheme(qc, courseId),
  });
}

/** The planning files she can import from. Asked only when the import is opened. */
export function useImportSources(courseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["scheme", courseId, "import-sources"],
    enabled,
    queryFn: () =>
      call<ImportSources>(() =>
        api.api.scheme[":courseId"]["import-sources"].$get({
          param: { courseId },
        }),
      ),
  });
}

/** A preview of the import. Nothing is stored. */
export function useImportPreview(courseId: string) {
  return useMutation({
    mutationFn: (body: { planningFile: string; scheduleFile: string | null }) =>
      call<ImportPreview>(() =>
        api.api.scheme[":courseId"].import.$post({
          param: { courseId },
          json: body,
        }),
      ),
  });
}

/** A preview of the scheme the locked pack gives, built over the stored one. Nothing is stored. */
export function usePackPreview(courseId: string) {
  return useMutation({
    mutationFn: (body: { unitOrder: string[]; hlUnitOrder?: string[] }) =>
      call<ImportPreview>(() =>
        api.api.scheme[":courseId"]["from-pack"].$post({
          param: { courseId },
          json: body,
        }),
      ),
  });
}

/** Stores her lessons per unit, replacing the course's totals. */
export function useSaveUnitTotals(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (unitTotals: Record<string, number>) =>
      call<{ ok: true }>(() =>
        api.api.scheme[":courseId"]["unit-totals"].$put({
          param: { courseId },
          json: { unitTotals },
        }),
      ),
    onSuccess: () => invalidateScheme(qc, courseId),
  });
}

/**
 * Starts the lesson-count job: "differences" (her counts, changed only where they look
 * wrong) or "split" (her unit totals shared across each unit's topics). The suggestions
 * arrive as AI items; the scheme itself is not touched.
 */
export function useSuggestCounts(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (mode: "differences" | "split" = "differences") =>
      call<{ id: string }>(() =>
        api.api.scheme[":courseId"]["suggest-counts"].$post({
          param: { courseId },
          json: { mode },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai"] }),
  });
}

// ---- M4: the HL prerequisite map ----

export type HlMapData = InferResponseType<
  (typeof api.api)["hl-map"][":courseId"]["$get"],
  200
>;

/** GET /api/hl-map/{courseId}: the HL topics, what each needs first, its newest suggestion and the lock. */
export function useHlMap(courseId: string) {
  return useQuery({
    queryKey: ["hl-map", courseId],
    queryFn: () =>
      call<HlMapData>(() =>
        api.api["hl-map"][":courseId"].$get({ param: { courseId } }),
      ),
  });
}

/** Every write to the map answers with the map as it is now. */
function useMapWrite<V>(
  courseId: string,
  request: (vars: V) => Promise<Response>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: V) => call<HlMapData>(() => request(vars)),
    onSuccess: (view) => {
      qc.setQueryData(["hl-map", courseId], view);
      invalidateScheme(qc, courseId);
    },
  });
}

/** "Ask Claude for a map": the job is followed with `useJob`; the suggestions arrive as AI items. */
export function useProposeHlMap(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<{ id: string }>(() =>
        api.api["hl-map"][":courseId"].propose.$post({ param: { courseId } }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai"] }),
  });
}

/** Her own change to what one HL topic needs first. */
export function useSaveHlPrerequisites(courseId: string) {
  return useMapWrite(
    courseId,
    ({ itemId, prerequisites }: { itemId: string; prerequisites: string[] }) =>
      api.api["hl-map"][":courseId"][":itemId"].$put({
        param: { courseId, itemId },
        json: { prerequisites },
      }),
  );
}

export function useLockHlMap(courseId: string) {
  return useMapWrite(courseId, (_: undefined) =>
    api.api["hl-map"][":courseId"].lock.$post({ param: { courseId } }),
  );
}

export function useUnlockHlMap(courseId: string) {
  return useMapWrite(courseId, (_: undefined) =>
    api.api["hl-map"][":courseId"].unlock.$post({ param: { courseId } }),
  );
}

// ---- Plans: positions, proposals, accept, undo, and what the board shows ----

export type PlacementsData = InferResponseType<
  typeof api.api.placements.$get,
  200
>;
export type PlacementView = PlacementsData["placements"][number];
export type AssessmentView = PlacementsData["assessments"][number];
export type DeclaredView = PlacementsData["declared"][number];
export type PlanStatusData = InferResponseType<
  (typeof api.api.plans)[":courseId"]["$get"],
  200
>;
/** The engine's Proposal (the API passes it through) and the key the accept sends back. */
export type PlanProposal = Proposal & { candidateKey: string };

/** What every plan puts in the days on screen. Under "board", so whatever refreshes the board refreshes it. */
export function useBoardPlacements(from: string | null, to: string | null) {
  return useQuery({
    queryKey: ["board", "placements", from, to],
    enabled: from !== null && to !== null,
    queryFn: () =>
      call<PlacementsData>(() =>
        api.api.placements.$get({ query: { from: from ?? "", to: to ?? "" } }),
      ),
  });
}

const planStatusQuery = (courseId: string) => ({
  // under "board": a changed calendar, scheme or timetable can leave the plan out of date
  queryKey: ["board", "plans", courseId],
  queryFn: () =>
    call<PlanStatusData>(() =>
      api.api.plans[":courseId"].$get({ param: { courseId } }),
    ),
});

/** The accepted plan of each course that has one: undo, and whether it is still up to date. */
export function usePlanStatuses(courseIds: readonly string[]) {
  return useQueries({
    queries: courseIds.map((id) => planStatusQuery(id)),
  });
}

export type CheckInData = InferResponseType<typeof api.api.checkin.$get, 200>;
export type CheckInBody = InferRequestType<
  typeof api.api.checkin.$post
>["json"];
export type CheckInResult = InferResponseType<
  typeof api.api.checkin.$post,
  200
>;

/** The past lessons she has not said anything about yet, by week, oldest first. */
export function useCheckIn() {
  return useQuery({
    queryKey: ["checkin"],
    queryFn: () => call<CheckInData>(() => api.api.checkin.$get()),
  });
}

/**
 * Writes her answers to the lesson log. The list shrinks, the board shows the
 * new states and the plan may now be out of date, so all of them are fetched
 * again, also after a refusal (the lesson may have been answered elsewhere).
 */
export function useRecordCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: CheckInBody) =>
      call<CheckInResult>(() => api.api.checkin.$post({ json })),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["checkin"] });
      invalidateBoard(qc);
    },
  });
}

const positionsQuery = (courseId: string) => ({
  queryKey: ["positions", courseId],
  queryFn: () =>
    call<Position[]>(() =>
      api.api.positions[":courseId"].$get({ param: { courseId } }),
    ),
});

export function usePositions(courseId: string, enabled: boolean) {
  return useQuery({ ...positionsQuery(courseId), enabled });
}

/** The stored positions of several courses at once: the Setup overview says which groups still need one. */
export function useCoursePositions(courseIds: readonly string[]) {
  return useQueries({ queries: courseIds.map((id) => positionsQuery(id)) });
}

/** A plan change: the board, Today, the scheme's totals and the course list all follow it. */
function invalidatePlan(qc: QueryClient, courseId: string) {
  void qc.invalidateQueries({ queryKey: ["courses"] });
  void qc.invalidateQueries({ queryKey: ["plan-inputs", courseId] });
  invalidateBoard(qc);
}

export function useSavePositions(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (positions: Position[]) =>
      call<Position[]>(() =>
        api.api.positions[":courseId"].$put({
          param: { courseId },
          json: { positions },
        }),
      ),
    onSuccess: (stored) => {
      qc.setQueryData(["positions", courseId], stored);
      invalidatePlan(qc, courseId);
    },
  });
}

/** A proposal from what is stored now. Nothing is stored. */
export function useProposePlan(courseId: string) {
  return useMutation({
    mutationFn: () =>
      call<PlanProposal>(() =>
        api.api.plans[":courseId"].proposals.$post({ param: { courseId } }),
      ),
  });
}

/** Stores the proposal she saw; refused (409 stale-proposal) when the plan changed meanwhile. */
export function useAcceptPlan(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: Pick<PlanProposal, "baseRevisionId" | "candidateKey">) =>
      call<PlanStatusData>(() =>
        api.api.plans[":courseId"].accept.$post({
          param: { courseId },
          json: {
            baseRevisionId: p.baseRevisionId,
            candidateKey: p.candidateKey,
          },
        }),
      ),
    onSuccess: () => invalidatePlan(qc, courseId),
  });
}

/**
 * An undo or a redo answers with the plan's new status: it is shown at once,
 * so the buttons never lag behind the line that says what happened (a stale
 * Redo pressed twice), and everything else that reads the plan is refreshed.
 */
function settlePlanStatus(
  qc: QueryClient,
  courseId: string,
  { restored: _restored, ...status }: PlanStatusData & { restored: number },
) {
  qc.setQueryData(planStatusQuery(courseId).queryKey, status);
  invalidatePlan(qc, courseId);
}

/**
 * The plan she sees (`baseRevisionId`, the head) goes back to its parent, and
 * the decisions its change stored go with it. Facts (cancelled lessons, the
 * log) stay. Refused if the head moved or she changed one of those decisions since.
 * The answer says how many decision rows were put back (`restored`).
 */
export function useUndoPlan(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (baseRevisionId: string) =>
      call<PlanStatusData & { restored: number }>(() =>
        api.api.plans[":courseId"].undo.$post({
          param: { courseId },
          json: { baseRevisionId },
        }),
      ),
    onSuccess: (data) => settlePlanStatus(qc, courseId, data),
  });
}

/**
 * M6b: the change she undid (`redo` in the plan status) becomes the head again,
 * with the decisions it stored. Refused once a newer plan was accepted, or if
 * she changed one of those decisions after the undo. The answer says how many
 * decision rows were put back (`restored`).
 */
export function useRedoPlan(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (revisionId: string) =>
      call<PlanStatusData & { restored: number }>(() =>
        api.api.plans[":courseId"].redo.$post({
          param: { courseId },
          json: { revisionId },
        }),
      ),
    onSuccess: (data) => settlePlanStatus(qc, courseId, data),
  });
}

export type MoveTargetsData = InferResponseType<
  (typeof api.api.plans)[":courseId"]["move-targets"]["$get"],
  200
>;
export type MoveTargetData = MoveTargetsData["targets"][number];

/**
 * Where one lesson can go ("Move to…"). Asked afresh each time the dialog
 * opens (`enabled`), never served from an older look at the board; under
 * "board" so any change of the plan drops it.
 */
export function useMoveTargets(
  courseId: string,
  groupId: string,
  lessonId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["board", "move-targets", courseId, groupId, lessonId],
    enabled,
    gcTime: 0,
    staleTime: 0,
    queryFn: () =>
      call<MoveTargetsData>(() =>
        api.api.plans[":courseId"]["move-targets"].$get({
          param: { courseId },
          query: { groupId, lessonId },
        }),
      ),
  });
}

export type PinsData = InferResponseType<
  (typeof api.api.plans)[":courseId"]["pins"]["$get"],
  200
>;
export type PinRowData = PinsData["pins"][number];

/**
 * The pins panel of one course (M5 Task 5.4): her pins, those the plan cannot
 * honour first, her spare-lesson edits that reserve nothing, and her homework.
 * Under "board", so any change of the plan drops it.
 */
export function usePins(courseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["board", "pins", courseId],
    enabled,
    staleTime: 0,
    queryFn: () =>
      call<PinsData>(() =>
        api.api.plans[":courseId"].pins.$get({ param: { courseId } }),
      ),
  });
}

export type ExplainData = InferResponseType<
  (typeof api.api.plans)[":courseId"]["explain"]["$get"],
  200
>;

/**
 * The lesson drawer's facts (M5 Task 5.6): why the plan put the lesson there,
 * its state as the board shows it, its specification points, its log and her
 * notes. The notes it brings fill the lesson's own note query when that has
 * not been read yet, so the drawer's plan box does not ask again. Under
 * "board", so any change of the plan drops it.
 */
export function useExplain(
  courseId: string,
  lesson: { groupId: string; lessonId: string; slotKey: string } | null,
) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: [
      "board",
      "explain",
      courseId,
      lesson?.groupId,
      lesson?.lessonId,
      lesson?.slotKey,
    ],
    enabled: lesson !== null && courseId !== "",
    staleTime: 0,
    queryFn: async () => {
      const data = await call<ExplainData>(() =>
        api.api.plans[":courseId"].explain.$get({
          param: { courseId },
          query: {
            groupId: lesson?.groupId ?? "",
            lessonId: lesson?.lessonId ?? "",
            slotKey: lesson?.slotKey ?? "",
          },
        }),
      );
      const key = ["lesson-note", lesson?.groupId, lesson?.lessonId];
      if (data.notes && qc.getQueryData(key) === undefined)
        qc.setQueryData(key, data.notes);
      return data;
    },
  });
}

export type SpansData = InferResponseType<
  (typeof api.api.plans)[":courseId"]["spans"]["$get"],
  200
>;

/**
 * The unit view's table: each item of a course's scheme and when each group
 * covers it. Under "board", so any change of the plan drops it.
 */
export function useItemSpans(courseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["board", "spans", courseId],
    enabled: enabled && courseId !== "",
    queryFn: () =>
      call<SpansData>(() =>
        api.api.plans[":courseId"].spans.$get({ param: { courseId } }),
      ),
  });
}

// ---- M3: a change she previews, then records and applies or decides later ----

export type ChangeBody = InferRequestType<
  typeof api.api.changes.preview.$post
>["json"];
/**
 * The preview as the API sends it. Its proposals are the engine's `Proposal`
 * with the candidate's key, as for a plan's own proposal (`PlanProposal`): the
 * JSON type of an optional field would say `| undefined`, which the engine's
 * types do not allow.
 */
export type ChangePreviewData = Omit<
  InferResponseType<typeof api.api.changes.preview.$post, 200>,
  "proposals"
> & { proposals: PlanProposal[] };
export type ApplyChangeBody = InferRequestType<
  typeof api.api.changes.apply.$post
>["json"];
export type ApplyChangeResult = InferResponseType<
  typeof api.api.changes.apply.$post,
  200
>;

/**
 * What a change would do to every plan. Nothing is stored. While a new answer
 * is on its way the last one stays on screen (`isPlaceholderData`), so the
 * preview does not flash as she chooses.
 */
export function useChangePreview(change: ChangeBody | null) {
  return useQuery({
    queryKey: ["change-preview", change],
    enabled: change !== null,
    placeholderData: keepPreviousData,
    queryFn: () =>
      call<ChangePreviewData>(() =>
        api.api.changes.preview.$post({ json: change as ChangeBody }),
      ),
  });
}

/**
 * Stores the change: "apply" accepts the proposals she saw, "record-only"
 * stores the fact or decision and accepts nothing. Refused with 409
 * stale-proposal, storing nothing, when a plan changed after the preview.
 * Either way the lessons, the plans and every screen built on them are
 * fetched again.
 */
export function useApplyChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: ApplyChangeBody) =>
      call<ApplyChangeResult>(() => api.api.changes.apply.$post({ json })),
    onSuccess: () => {
      invalidateLessons(qc);
      void qc.removeQueries({ queryKey: ["change-preview"] });
      void qc.invalidateQueries({ queryKey: ["courses"] });
      void qc.invalidateQueries({ queryKey: ["plan-inputs"] });
      // a calendar confirmation changes the events list and the import report too
      void qc.invalidateQueries({ queryKey: ["events"] });
      void qc.invalidateQueries({ queryKey: ["calendar-import"] });
    },
  });
}

export type ReimportPreviewData = Omit<
  InferResponseType<typeof api.api.calendar.import.preview.$post, 200>,
  "preview"
> & { preview: ChangePreviewData };
export type CalendarChangeView = ReimportPreviewData["changes"][number];
export type SchoolChangedDate =
  ReimportPreviewData["schoolChangedDates"][number];

/**
 * What importing the calendar file again would change. Nothing is stored.
 * Asked afresh each time the panel opens (`opened` changes), never served
 * from an older look at the file.
 */
export function useReimportPreview(opened: number | null) {
  return useQuery({
    queryKey: ["calendar-reimport", opened],
    enabled: opened !== null,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: () =>
      call<ReimportPreviewData>(() => api.api.calendar.import.preview.$post()),
  });
}

/**
 * Stores the re-import she previewed: the file she saw (`fileHash`) and, with
 * "apply", the proposals she saw. Refused when the file or a plan changed
 * since. Everything built from the calendar is fetched again.
 */
export function useApplyReimport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      json: InferRequestType<
        typeof api.api.calendar.import.apply.$post
      >["json"],
    ) =>
      call<ApplyChangeResult>(() =>
        api.api.calendar.import.apply.$post({ json }),
      ),
    onSuccess: () => {
      invalidateLessons(qc);
      invalidateEvents(qc);
      void qc.invalidateQueries({ queryKey: ["courses"] });
      void qc.invalidateQueries({ queryKey: ["plan-inputs"] });
    },
  });
}

/** Asks Claude about the events marked not sure. Its suggestions arrive on the events list, for her to review; nothing is confirmed. */
export function useSuggestEvents() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<{ id: string }>(() => api.api.events.suggest.$post()),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["ai"] }),
  });
}

export type LessonNoteData = InferResponseType<
  (typeof api.api)["lesson-notes"]["$get"],
  200
>;
export type MaterialData = LessonNoteData["materials"][number];
export type LessonNoteSummary = InferResponseType<
  (typeof api.api)["lesson-notes"]["summary"]["$get"],
  200
>["items"][number];
export type RemovedLessonNote = InferResponseType<
  (typeof api.api)["lesson-notes"]["removed"]["$get"],
  200
>["items"][number];

/** A lesson's note and files; the board's paper clips and the removed list are built from them too. */
function invalidateLessonNotes(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["lesson-note"] });
  void qc.invalidateQueries({ queryKey: ["lesson-notes-summary"] });
  void qc.invalidateQueries({ queryKey: ["lesson-notes-removed"] });
  void qc.invalidateQueries({ queryKey: ["lesson-notes-all"] });
}

export function useLessonNote(groupId: string, lessonId: string) {
  return useQuery({
    queryKey: ["lesson-note", groupId, lessonId],
    queryFn: () =>
      call<LessonNoteData>(() =>
        api.api["lesson-notes"].$get({ query: { groupId, lessonId } }),
      ),
  });
}

export function useSaveLessonNote(groupId: string, lessonId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) =>
      call<LessonNoteData>(() =>
        api.api["lesson-notes"].$put({
          query: { groupId, lessonId },
          json: { text },
        }),
      ),
    onSuccess: (note) => {
      qc.setQueryData(["lesson-note", groupId, lessonId], note);
      invalidateLessonNotes(qc);
    },
  });
}

/** A file goes up as a multipart form, so this one call is made by hand; the `x-planner-upload` header is what the API checks. */
export function useAttachMaterial(groupId: string, lessonId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      const query = `groupId=${encodeURIComponent(groupId)}&lessonId=${encodeURIComponent(lessonId)}`;
      return call<MaterialData>(() =>
        fetch(`/api/lesson-notes/materials?${query}`, {
          method: "POST",
          headers: { "x-planner-upload": "1" },
          body: form,
        }),
      );
    },
    onSuccess: () => invalidateLessonNotes(qc),
  });
}

export function useRemoveMaterial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      call<{ ok: true }>(() =>
        api.api.materials[":id"].$delete({ param: { id } }),
      ),
    onSuccess: () => invalidateLessonNotes(qc),
  });
}

export function useLessonNoteSummary() {
  return useQuery({
    queryKey: ["lesson-notes-summary"],
    queryFn: () =>
      call<{ items: LessonNoteSummary[] }>(() =>
        api.api["lesson-notes"].summary.$get(),
      ),
  });
}

export function useRemovedLessonNotes() {
  return useQuery({
    queryKey: ["lesson-notes-removed"],
    queryFn: () =>
      call<{ items: RemovedLessonNote[] }>(() =>
        api.api["lesson-notes"].removed.$get(),
      ),
  });
}

/** The warning header the export routes set (`WARNING_HEADER` in the API). */
const EXPORT_WARNING = "X-Planner-Warning";
export type TeamsPost = InferResponseType<
  typeof api.api.export.teams.$get,
  200
>;

/** What a failed export answered, in the API's own words. */
async function exportError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  return new ApiError(
    res.status,
    body?.error?.code ?? "unknown",
    body?.error?.message ?? `The planner answered with status ${res.status}.`,
  );
}

/**
 * Builds the fortnight's workbook and keeps it in the page. Nothing is saved to
 * disk until she chooses to; the warning arrives with the file, so it can be
 * shown first.
 */
export function useExportFortnight() {
  return useMutation({
    mutationFn: async (w1: string) => {
      let res: Response;
      try {
        res = await api.api.export["fortnight.xlsx"].$get({ query: { w1 } });
      } catch {
        throw new PlannerNotRunning();
      }
      if (!res.ok) throw await exportError(res);
      return {
        blob: await res.blob(),
        warning: res.headers.get(EXPORT_WARNING),
        fileName: `fortnight-${w1}.xlsx`,
      };
    },
  });
}

export function useExportTeams() {
  return useMutation({
    mutationFn: (args: { groupId: string; weekOf: string }) =>
      call<TeamsPost>(() => api.api.export.teams.$get({ query: args })),
  });
}

export type { RuleView } from "../screens/scheme/assessment-rule-model.ts";

/** Her assessment rule for a course, what each report came to and the drafts a plan made today would hold. */
export function useAssessmentRule(courseId: string) {
  return useQuery({
    queryKey: ["assessment-rule", courseId],
    queryFn: () =>
      call<RuleView>(() =>
        api.api.courses[":courseId"]["assessment-rule"].$get({
          param: { courseId },
        }),
      ),
  });
}

/** A changed rule, skip or item changes the drafts, the scheme, and whether the plan is up to date. */
function invalidateRule(qc: QueryClient, courseId: string) {
  void qc.invalidateQueries({ queryKey: ["assessment-rule", courseId] });
  invalidateScheme(qc, courseId);
}

export function useSaveRule(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rule: Omit<AssessmentRule, "courseId">) =>
      call<AssessmentRule>(() =>
        api.api.courses[":courseId"]["assessment-rule"].$put({
          param: { courseId },
          json: rule,
        }),
      ),
    onSuccess: () => invalidateRule(qc, courseId),
  });
}

/** "Not this time" (skipped true) and "Draft it again". */
export function useSetSkip(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { reportKey: string; skipped: boolean }) =>
      call<{ skips: string[] }>(() =>
        api.api.courses[":courseId"]["assessment-rule"].skips.$put({
          param: { courseId },
          json: body,
        }),
      ),
    onSuccess: () => invalidateRule(qc, courseId),
  });
}

/** The drafted assessment for a report becomes her own item. */
export function useMakeItMine(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reportKey: string) =>
      call<unknown>(() =>
        api.api.courses[":courseId"]["assessment-rule"]["make-mine"].$post({
          param: { courseId },
          json: { reportKey },
        }),
      ),
    onSuccess: () => invalidateRule(qc, courseId),
  });
}

// ---- Extra time: the "Needs more time" list, her buffer and the on/off switch ----

export type { ExtraTimeView } from "../screens/scheme/extra-time-model.ts";

/** The list (locked and draft), her settings, and what a plan made today would spread. */
export function useExtraTime(courseId: string) {
  return useQuery({
    queryKey: ["extra-time", courseId],
    queryFn: () =>
      call<ExtraTimeView>(() =>
        api.api.courses[":courseId"]["extra-time"].$get({
          param: { courseId },
        }),
      ),
  });
}

/** Each action changes the view, the totals (the spread is in the plan's inputs) and whether the plan is up to date. */
export function invalidateExtraTime(qc: QueryClient, courseId: string) {
  void qc.invalidateQueries({ queryKey: ["extra-time", courseId] });
  invalidateScheme(qc, courseId);
}

export function useSaveExtraSettings(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: { enabled: boolean; buffer: number }) =>
      call<unknown>(() =>
        api.api.courses[":courseId"]["extra-time"].settings.$put({
          param: { courseId },
          json: settings,
        }),
      ),
    onSuccess: () => invalidateExtraTime(qc, courseId),
  });
}

export type ExtraDraftRow = {
  itemId: string;
  priority: 1 | 2 | 3;
  cap: 1 | 2;
  note: string | null;
};

/** She sends only the numbers and her note: the server keeps Claude's reasons and sources. */
export function useSaveExtraDraft(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rows: ExtraDraftRow[]) =>
      call<unknown>(() =>
        api.api.courses[":courseId"]["extra-time"].draft.$put({
          param: { courseId },
          json: { rows },
        }),
      ),
    // returned, so the save is not over until the stored draft has been read again
    onSuccess: async () => {
      invalidateScheme(qc, courseId);
      await qc.invalidateQueries({ queryKey: ["extra-time", courseId] });
    },
  });
}

export function useLockExtraList(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<unknown>(() =>
        api.api.courses[":courseId"]["extra-time"].lock.$post({
          param: { courseId },
        }),
      ),
    onSuccess: () => invalidateExtraTime(qc, courseId),
  });
}

/** "Draft the list": Claude ranks the chapters. The job is followed with `useJob`; the draft appears when it ends. */
export function useDraftExtraList(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      call<{ id: string }>(() =>
        api.api.courses[":courseId"]["extra-time"]["draft-ai"].$post({
          param: { courseId },
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ai"] });
      invalidateExtraTime(qc, courseId);
    },
  });
}

// ---- M3: parity and catch-up options ----

/** What the parity screen reads: GET /api/parity/{courseId}. */
export interface ParityData {
  /** Each other, or for the IGCSE course (11D alone) the department's assessment dates. */
  against: ParityReport["against"];
  /** The accepted plan it is counted on; null when there is no plan yet. */
  revisionId: string | null;
  /** False: it counts lessons she has not yet re-planned. */
  upToDate: boolean;
  /** One per set of groups that share a plan, or one for 11D against the department; empty with a plan when only one group follows it otherwise. */
  reports: ParityReport[];
  /** Where each group of the reports is today, on the same up-to-date plan. */
  positions: GroupPositionData[];
}

/** One group's place today: its next lesson (never one waiting to be re-planned) and the lessons delivered. */
export interface GroupPositionData {
  groupId: string;
  nextLessonId: string | null;
  itemTitle: string | null;
  /** "Markets 3 of 4". */
  lessonName: string | null;
  slotKey: string | null;
  delivered: number;
}

/** A catch-up option with its proposal and the key the apply sends back. */
export type CatchUpOptionData = Omit<CatchUpOption, "proposal"> & {
  proposal: PlanProposal | null;
};

/**
 * Parity for one course's plan. Under "board", so every stored change
 * (a cancellation, an applied option, a re-plan) counts it again.
 */
export function useParity(courseId: string) {
  return useQuery({
    queryKey: ["board", "parity", courseId],
    queryFn: () =>
      call<ParityData>(() =>
        api.api.parity[":courseId"].$get({ param: { courseId } }),
      ),
  });
}

/** What the coverage screen reads: GET /api/coverage/{courseId}?groupId= (Task 6.5). */
export type CoverageData = InferResponseType<
  (typeof api.api.coverage)[":courseId"]["$get"],
  200
>;

/**
 * Coverage of the course's locked pack for one group. Under "board", so a
 * change to the plan, a lesson-log answer or a sitting counts it again. A
 * pack that is not locked is a 409 the screen turns into one message.
 */
export function useCoverage(courseId: string, groupId: string) {
  return useQuery({
    queryKey: ["board", "coverage", courseId, groupId],
    enabled: groupId !== "",
    retry: false,
    queryFn: () =>
      call<CoverageData>(() =>
        api.api.coverage[":courseId"].$get({
          param: { courseId },
          query: { groupId },
        }),
      ),
  });
}

/** One group's catch-up options before one checkpoint; null while none is open. Stores nothing. */
export function useCatchUpOptions(
  courseId: string,
  at: { groupId: string; checkpointId: string } | null,
) {
  return useQuery({
    queryKey: ["board", "parity-options", courseId, at],
    enabled: at !== null,
    queryFn: () =>
      call<{ revisionId: string | null; options: CatchUpOptionData[] }>(() =>
        api.api.parity[":courseId"].options.$get({
          param: { courseId },
          query: {
            groupId: at?.groupId ?? "",
            checkpointId: at?.checkpointId ?? "",
          },
        }),
      ),
  });
}

// ---- M4: the HL helper ----

/** What the HL helper reads: GET /api/hl/{courseId} (apps/api usecases/hl-helper.ts). */
export type HlHelperData = InferResponseType<
  (typeof api.api.hl)[":courseId"]["$get"],
  200
>;
export type FortnightLessonData = HlHelperData["nextFortnight"][number];
export type HlFlagData = HlHelperData["conflicts"][number];
export type HlTopicData = HlHelperData["topics"][number];
export type Paper3Data = HlHelperData["paper3"];

/**
 * The HL helper for one course, on today's plan. Under "board", so every
 * stored change (a pin she applies, a cancellation, a re-plan) reads it again.
 */
export function useHlHelper(courseId: string) {
  return useQuery({
    queryKey: ["board", "hl", courseId],
    queryFn: () =>
      call<HlHelperData>(() =>
        api.api.hl[":courseId"].$get({ param: { courseId } }),
      ),
  });
}

/** Every lesson's plan and files in one read: the Day view and an opened card show them without one request for each lesson. */
export function useLessonNotesAll(enabled = true) {
  return useQuery({
    queryKey: ["lesson-notes-all"],
    enabled,
    queryFn: () =>
      call<{ items: LessonNoteData[] }>(() =>
        api.api["lesson-notes"].all.$get(),
      ),
  });
}

// ---- M5b, Task B.6: her topic PowerPoints from her content folder ----

export type ContentFolderLessons = InferResponseType<
  (typeof api.api)["content-folder"]["lessons"]["$get"],
  200
>;
export type ContentFileData =
  ContentFolderLessons["items"][number]["files"][number];
export type ContentFolderCourse = InferResponseType<
  (typeof api.api)["content-folder"]["courses"][":courseId"]["$get"],
  200
>;

/**
 * The presentations of her content folder for every group and scheme item, in
 * one read. Under "board", so a new scheme or pack reads it again.
 */
export function useContentFolderLessons() {
  return useQuery({
    queryKey: ["board", "content-folder-lessons"],
    queryFn: () =>
      call<ContentFolderLessons>(() =>
        api.api["content-folder"].lessons.$get(),
      ),
  });
}

/** One course's content folders and the chapters of its locked pack, for Setup. */
export function useContentFolderCourse(courseId: string) {
  return useQuery({
    queryKey: ["content-folder-course", courseId],
    queryFn: () =>
      call<ContentFolderCourse>(() =>
        api.api["content-folder"].courses[":courseId"].$get({
          param: { courseId },
        }),
      ),
  });
}

/** Link a content folder to a chapter, or remove the link (null). */
export function useLinkContentFolder(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: { chapterId: string; folderId: string | null }) =>
      call<ContentFolderCourse>(() =>
        api.api["content-folder"].courses[":courseId"].links.$put({
          param: { courseId },
          json: args,
        }),
      ),
    onSuccess: (view) => {
      qc.setQueryData(["content-folder-course", courseId], view);
      void qc.invalidateQueries({
        queryKey: ["board", "content-folder-lessons"],
      });
    },
  });
}

/**
 * She accepts suggested folders: all of these chapters' (a chapter's, or all),
 * or one folder of one chapter (`folderId`, one of two: Task B.6b). Each
 * becomes one more link of its chapter.
 */
export function useAcceptContentFolderSuggestions(courseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (json: { chapterIds: string[]; folderId?: string }) =>
      call<ContentFolderCourse>(() =>
        api.api["content-folder"].courses[":courseId"].suggestions.accept.$post(
          { param: { courseId }, json },
        ),
      ),
    onSuccess: (view) => {
      qc.setQueryData(["content-folder-course", courseId], view);
      void qc.invalidateQueries({
        queryKey: ["board", "content-folder-lessons"],
      });
    },
  });
}

export type AssessmentsData = InferResponseType<
  typeof api.api.assessments.$get,
  200
>;

/**
 * Every group's assessments, the warnings and the report windows (Task 6.4).
 * Under "board", so a plan change, a check-in answer or a sitting counts it again.
 */
export function useAssessments() {
  return useQuery({
    queryKey: ["board", "assessments"],
    queryFn: () => call<AssessmentsData>(() => api.api.assessments.$get()),
  });
}

/** Says whether a group sat one of her assessments; a fact, so no plan changes. */
export function useRecordSitting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: {
      courseId: string;
      itemId: string;
      groupId: string;
      sat: boolean;
    }) =>
      call<{ sat: boolean }>(() =>
        api.api.assessments[":courseId"][":itemId"].groups[":groupId"].$put({
          param: {
            courseId: a.courseId,
            itemId: a.itemId,
            groupId: a.groupId,
          },
          json: { sat: a.sat },
        }),
      ),
    onSettled: () => {
      invalidateBoard(qc);
      void qc.invalidateQueries({ queryKey: ["checkin"] });
    },
  });
}
