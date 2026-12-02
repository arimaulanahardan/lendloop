"use client";

import { useState } from "react";
import { Button, ErrorNote, Field, inputClass } from "@/components/ui";
import { readableError } from "@/lib/errors";
import { useRequestLoan } from "@/lib/queries";

/** Today in the same YYYY-MM-DD form the backend stores, used as the min date. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Asking to borrow one tool.
 *
 * The date inputs set min and max so the obvious mistakes are hard to make, but
 * the real check is in convex/loans.ts: it validates the range again and
 * refuses a window that starts in the past or runs too long. This form only
 * decides what the message says.
 */
export function BorrowForm({
  toolId,
  onDone,
}: {
  toolId: string;
  onDone: () => void;
}) {
  const requestLoan = useRequestLoan();
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSending(true);
    try {
      await requestLoan({ toolId, startDate, endDate });
      onDone();
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 border-t border-border pt-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="From">
          <input
            type="date"
            required
            value={startDate}
            min={today()}
            onChange={(event) => {
              const next = event.target.value;
              setStartDate(next);
              // Dragging the start past the end is a mistake every time, so
              // the end follows rather than becoming invalid.
              if (next > endDate) setEndDate(next);
            }}
            className={inputClass}
          />
        </Field>
        <Field label="Until">
          <input
            type="date"
            required
            value={endDate}
            min={startDate}
            onChange={(event) => setEndDate(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Button type="submit" disabled={sending}>
          {sending ? "Sending" : "Send request"}
        </Button>
        <Button type="button" variant="quiet" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {error !== null && (
        <div className="mt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
    </form>
  );
}
