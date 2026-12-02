/**
 * Loan dates are whole days, so they are stored as "YYYY-MM-DD" strings in UTC
 * rather than as timestamps. A borrow window of 3 to 5 March means the same
 * thing to a lender in Jakarta and a reviewer in London, and an off by one hour
 * cannot silently turn a loan overdue.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const MAX_LOAN_DAYS = 60;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  // Rejects things like 2026-02-31 that match the shape but are not real days.
  const asDate = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(asDate.getTime()) && toIsoDate(asDate.getTime()) === value;
}

export function toIsoDate(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function fromIsoDate(value: string): number {
  return new Date(`${value}T00:00:00.000Z`).getTime();
}

export function daysBetween(startDate: string, endDate: string): number {
  const ms = fromIsoDate(endDate) - fromIsoDate(startDate);
  return Math.round(ms / 86_400_000);
}

export type RangeProblem =
  | "start_not_a_date"
  | "end_not_a_date"
  | "end_before_start"
  | "start_in_the_past"
  | "too_long";

/**
 * Validated in the backend, not just in the date picker. A crafted request with
 * a 400 year borrow window or an end date before its start would otherwise sit
 * in the database and confuse the overdue job forever.
 */
export function validateRange(
  startDate: string,
  endDate: string,
  nowMs: number,
): RangeProblem | null {
  if (!isIsoDate(startDate)) return "start_not_a_date";
  if (!isIsoDate(endDate)) return "end_not_a_date";
  if (fromIsoDate(endDate) < fromIsoDate(startDate)) return "end_before_start";
  if (fromIsoDate(startDate) < fromIsoDate(toIsoDate(nowMs))) {
    return "start_in_the_past";
  }
  if (daysBetween(startDate, endDate) > MAX_LOAN_DAYS) return "too_long";
  return null;
}

/** Two closed day ranges, used to stop double booking the same tool. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return (
    fromIsoDate(a.startDate) <= fromIsoDate(b.endDate) &&
    fromIsoDate(b.startDate) <= fromIsoDate(a.endDate)
  );
}

/** A loan is overdue once its last day has passed. The last day itself is fine. */
export function daysOverdue(endDate: string, nowMs: number): number {
  const days = daysBetween(endDate, toIsoDate(nowMs));
  return days > 0 ? days : 0;
}

export function isOverdue(endDate: string, nowMs: number): boolean {
  return daysOverdue(endDate, nowMs) > 0;
}
