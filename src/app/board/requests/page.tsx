"use client";

import { LoanCard } from "@/components/LoanCard";
import { PageHeading, Placeholder } from "@/components/ui";
import { useMyRequests } from "@/lib/queries";

/** Tools this person has asked to borrow, newest first. */
export default function MyRequestsPage() {
  const loans = useMyRequests();

  const open = loans?.filter(
    (loan) => loan.status === "requested" || loan.status === "approved",
  );
  const closed = loans?.filter(
    (loan) => loan.status !== "requested" && loan.status !== "approved",
  );

  return (
    <>
      <PageHeading
        title="My requests"
        blurb="What you have asked to borrow, and what you still have out."
      />

      {loans === undefined ? (
        <Placeholder>Loading your requests.</Placeholder>
      ) : loans.length === 0 ? (
        <Placeholder>
          You have not asked to borrow anything yet. Have a look at the board.
        </Placeholder>
      ) : (
        <div className="grid gap-5">
          <section className="grid gap-3">
            {open !== undefined && open.length > 0 ? (
              open.map((loan) => <LoanCard key={loan.id} loan={loan} />)
            ) : (
              <Placeholder>Nothing open right now.</Placeholder>
            )}
          </section>

          {closed !== undefined && closed.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
                Finished
              </h2>
              <div className="grid gap-3">
                {closed.map((loan) => (
                  <LoanCard key={loan.id} loan={loan} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
