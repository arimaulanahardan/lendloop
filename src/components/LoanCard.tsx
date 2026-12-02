"use client";

import { useState } from "react";
import type { LoanView } from "@convex/lib/views";
import {
  Button,
  Card,
  ErrorNote,
  Pill,
  StatusPill,
} from "@/components/ui";
import { readableError } from "@/lib/errors";
import {
  useCancelRequest,
  useDecideRequest,
  useLoanActivity,
  useMarkReturned,
} from "@/lib/queries";

/**
 * One loan, with whatever actions this person is allowed to take on it.
 *
 * Which buttons show is decided by the loan's status and which side of it the
 * viewer is on. That matches the rules in convex/lib/policy.ts, and those rules
 * run again in the mutation, so a stale page that still shows "Approve" after
 * someone else cancelled gets a clear refusal rather than a wrong write.
 */
export function LoanCard({ loan }: { loan: LoanView }) {
  const decide = useDecideRequest();
  const cancel = useCancelRequest();
  const markReturned = useMarkReturned();

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showActivity, setShowActivity] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusy(false);
    }
  }

  const other = loan.iAmLender ? loan.borrower : loan.lender;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{loan.toolName}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <StatusPill status={loan.status} />
            <span>
              {loan.startDate} to {loan.endDate}
            </span>
            {other !== null && (
              <span>
                {loan.iAmLender ? "Borrower" : "Lender"}: {other.displayName}
              </span>
            )}
            {loan.reminderCount > 0 && (
              <Pill tone="warn">
                {loan.reminderCount} reminder
                {loan.reminderCount === 1 ? "" : "s"} sent
              </Pill>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {loan.iAmLender && loan.status === "requested" && (
            <>
              <Button
                disabled={busy}
                onClick={() => run(() => decide({ loanId: loan.id, approve: true }))}
              >
                Approve
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() =>
                  run(() => decide({ loanId: loan.id, approve: false }))
                }
              >
                Decline
              </Button>
            </>
          )}

          {!loan.iAmLender && loan.status === "requested" && (
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => run(() => cancel({ loanId: loan.id }))}
            >
              Withdraw
            </Button>
          )}

          {loan.status === "approved" && (
            <Button
              disabled={busy}
              onClick={() => run(() => markReturned({ loanId: loan.id }))}
            >
              Mark returned
            </Button>
          )}

          <Button
            variant="quiet"
            onClick={() => setShowActivity(!showActivity)}
            aria-expanded={showActivity}
          >
            {showActivity ? "Hide activity" : "Activity"}
          </Button>
        </div>
      </div>

      {error !== null && (
        <div className="mt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {showActivity && <Activity loanId={loan.id} />}
    </Card>
  );
}

/**
 * What the automation did about this loan: the notification that went out, the
 * reminders n8n sent, and anything that failed. Loaded only when opened, so a
 * long list of loans does not run a query per row.
 */
function Activity({ loanId }: { loanId: string }) {
  const events = useLoanActivity(loanId);

  return (
    <div className="mt-3 border-t border-border pt-3">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
        Automation activity
      </h3>

      {events === undefined ? (
        <p className="mt-2 text-xs text-muted">Loading.</p>
      ) : events.length === 0 ? (
        <p className="mt-2 text-xs text-muted">
          Nothing yet. Notifications appear here once n8n is running.
        </p>
      ) : (
        <ul className="mt-2 grid gap-1.5">
          {events.map((event) => (
            <li key={event.id} className="text-xs">
              <span
                className={
                  event.status === "failed"
                    ? "text-warn"
                    : event.status === "delivered"
                      ? "text-accent"
                      : "text-muted"
                }
              >
                {event.status}
              </span>
              <span className="text-muted">
                {" "}
                · {event.source} · {new Date(event.createdAt).toLocaleString()}
              </span>
              <p className="text-muted">{event.message}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
