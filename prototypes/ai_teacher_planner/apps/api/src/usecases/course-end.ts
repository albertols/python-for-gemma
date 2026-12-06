import type { IsoDate } from "@planner/domain";

/**
 * Whether a course runs past the imported calendar: it ends after the
 * calendar's last day. The clock is not involved: the engine stays pure and the
 * answer changes only when she changes the end date or imports a new calendar.
 */
export function continuesAfter(
  endsOn: IsoDate | null | undefined,
  lastCalendarDay: IsoDate | null,
): boolean {
  return endsOn != null && lastCalendarDay !== null && endsOn > lastCalendarDay;
}
