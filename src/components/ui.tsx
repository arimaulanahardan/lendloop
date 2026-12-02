import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * The handful of pieces every page is built from. Small on purpose: a card, a
 * button, a label, an empty state and a status pill. Keeping them here is what
 * stops the same Tailwind string being retyped slightly differently on each
 * page.
 */

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-border bg-surface p-4 ${className}`}
    >
      {children}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "quiet" | "danger";
};

export function Button({
  variant = "primary",
  className = "",
  ...rest
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50";
  const look = {
    primary: "bg-accent text-accent-text hover:opacity-90",
    quiet: "border border-border bg-surface text-text hover:opacity-80",
    danger: "border border-border text-warn hover:opacity-80",
  }[variant];

  return <button className={`${base} ${look} ${className}`} {...rest} />;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint !== undefined && (
        <span className="mt-1 block text-xs text-muted">{hint}</span>
      )}
    </label>
  );
}

export const inputClass =
  "w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-text";

export function Pill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "good" | "warn";
}) {
  const look = {
    neutral: "border-border text-muted",
    good: "border-accent text-accent",
    warn: "border-warn text-warn",
  }[tone];

  return (
    <span
      className={`inline-block rounded-full border px-2 py-0.5 text-xs ${look}`}
    >
      {children}
    </span>
  );
}

/** One component for all three of loading, empty and error, so no page forgets one. */
export function Placeholder({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted">
      {children}
    </p>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-warn">
      {children}
    </p>
  );
}

export function PageHeading({
  title,
  blurb,
}: {
  title: string;
  blurb?: string;
}) {
  return (
    <div className="mb-5">
      <h1 className="text-xl font-semibold">{title}</h1>
      {blurb !== undefined && (
        <p className="mt-1 text-sm text-muted">{blurb}</p>
      )}
    </div>
  );
}

/** Statuses read the same way wherever a loan appears. */
export function StatusPill({ status }: { status: string }) {
  const tone =
    status === "approved"
      ? "good"
      : status === "declined" || status === "cancelled"
        ? "warn"
        : "neutral";
  const label = status === "requested" ? "waiting" : status;
  return <Pill tone={tone}>{label}</Pill>;
}
