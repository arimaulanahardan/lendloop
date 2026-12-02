/**
 * The shape of what a neighbour is allowed to type, shared by the form and the
 * backend so both agree. The backend is the one that decides: the form uses
 * these lists to render a dropdown, and the mutation checks the value again.
 */

export const CATEGORIES = [
  "Power tools",
  "Hand tools",
  "Garden",
  "Ladders and access",
  "Cleaning",
  "Decorating",
  "Car and bike",
  "Kitchen",
  "Other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CONDITIONS = ["New", "Good", "Used", "Worn"] as const;

export type Condition = (typeof CONDITIONS)[number];

export const LIMITS = {
  name: 80,
  description: 600,
} as const;

export function isCategory(value: string): value is Category {
  return (CATEGORIES as ReadonlyArray<string>).includes(value);
}

export function isCondition(value: string): value is Condition {
  return (CONDITIONS as ReadonlyArray<string>).includes(value);
}

/**
 * Collapses runs of whitespace and trims. Keeps a listing called "Drill" and
 * one called "Drill   " from looking like two different things, and stops a
 * name padded with 500 newlines from wrecking the board layout.
 */
export function normaliseText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function normaliseMultiline(value: string): string {
  return value
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .trim();
}

export type TextProblem = "empty" | "too_long";

export function checkText(value: string, max: number): TextProblem | null {
  if (value.length === 0) return "empty";
  if (value.length > max) return "too_long";
  return null;
}
