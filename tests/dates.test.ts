import { describe, expect, it } from "vitest";
import {
  MAX_LOAN_DAYS,
  daysBetween,
  daysOverdue,
  fromIsoDate,
  isIsoDate,
  isOverdue,
  rangesOverlap,
  toIsoDate,
  validateRange,
} from "../convex/lib/dates";

/** Midday UTC on 2 December 2026, so a timezone slip would show up. */
const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);
const TODAY = "2026-12-02";

describe("iso dates", () => {
  it("accepts real days and rejects the rest", () => {
    expect(isIsoDate("2026-12-02")).toBe(true);
    expect(isIsoDate("2024-02-29")).toBe(true);

    expect(isIsoDate("2026-02-31")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("2026-2-1")).toBe(false);
    expect(isIsoDate("02/12/2026")).toBe(false);
    expect(isIsoDate("")).toBe(false);
    expect(isIsoDate("2026-12-02T10:00:00Z")).toBe(false);
  });

  it("reads the same day whatever time of day it is", () => {
    expect(toIsoDate(Date.UTC(2026, 11, 2, 0, 0, 0))).toBe(TODAY);
    expect(toIsoDate(Date.UTC(2026, 11, 2, 23, 59, 59))).toBe(TODAY);
  });

  it("counts whole days between two dates", () => {
    expect(daysBetween("2026-12-02", "2026-12-05")).toBe(3);
    expect(daysBetween("2026-12-05", "2026-12-02")).toBe(-3);
    expect(daysBetween(TODAY, TODAY)).toBe(0);
    // Crossing a month and a leap day stays a plain day count.
    expect(daysBetween("2026-12-28", "2027-01-04")).toBe(7);
    expect(fromIsoDate("2026-12-02")).toBe(Date.UTC(2026, 11, 2));
  });
});

describe("validating a borrow window", () => {
  it("accepts a sensible range starting today", () => {
    expect(validateRange(TODAY, "2026-12-05", NOW)).toBeNull();
    expect(validateRange(TODAY, TODAY, NOW)).toBeNull();
  });

  it("refuses a range that ends before it starts", () => {
    expect(validateRange("2026-12-05", "2026-12-02", NOW)).toBe(
      "end_before_start",
    );
  });

  it("refuses a start date in the past", () => {
    expect(validateRange("2026-12-01", "2026-12-05", NOW)).toBe(
      "start_in_the_past",
    );
  });

  it("refuses a borrow window longer than the cap", () => {
    const tooLong = toIsoDate(NOW + (MAX_LOAN_DAYS + 1) * 86_400_000);
    expect(validateRange(TODAY, tooLong, NOW)).toBe("too_long");

    const justInside = toIsoDate(NOW + MAX_LOAN_DAYS * 86_400_000);
    expect(validateRange(TODAY, justInside, NOW)).toBeNull();
  });

  it("refuses anything that is not a date at all", () => {
    expect(validateRange("nope", "2026-12-05", NOW)).toBe("start_not_a_date");
    expect(validateRange(TODAY, "nope", NOW)).toBe("end_not_a_date");
  });
});

describe("overlapping loans", () => {
  const booked = { startDate: "2026-12-10", endDate: "2026-12-15" };

  it("spots a range that sits inside another", () => {
    expect(
      rangesOverlap(booked, { startDate: "2026-12-11", endDate: "2026-12-12" }),
    ).toBe(true);
  });

  it("spots a range that only touches at the edge", () => {
    expect(
      rangesOverlap(booked, { startDate: "2026-12-15", endDate: "2026-12-20" }),
    ).toBe(true);
    expect(
      rangesOverlap(booked, { startDate: "2026-12-05", endDate: "2026-12-10" }),
    ).toBe(true);
  });

  it("leaves ranges that do not touch alone", () => {
    expect(
      rangesOverlap(booked, { startDate: "2026-12-16", endDate: "2026-12-20" }),
    ).toBe(false);
    expect(
      rangesOverlap(booked, { startDate: "2026-12-01", endDate: "2026-12-09" }),
    ).toBe(false);
  });

  it("does not care which way round the two are given", () => {
    const other = { startDate: "2026-12-14", endDate: "2026-12-18" };
    expect(rangesOverlap(booked, other)).toBe(rangesOverlap(other, booked));
  });
});

describe("overdue", () => {
  it("leaves a loan alone on its last day", () => {
    expect(isOverdue(TODAY, NOW)).toBe(false);
    expect(daysOverdue(TODAY, NOW)).toBe(0);
  });

  it("counts days once the last day has passed", () => {
    expect(daysOverdue("2026-12-01", NOW)).toBe(1);
    expect(daysOverdue("2026-11-28", NOW)).toBe(4);
    expect(isOverdue("2026-12-01", NOW)).toBe(true);
  });

  it("never reports a loan that has not started as overdue", () => {
    expect(daysOverdue("2026-12-20", NOW)).toBe(0);
    expect(isOverdue("2026-12-20", NOW)).toBe(false);
  });
});
