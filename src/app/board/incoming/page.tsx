"use client";

import { LoanCard } from "@/components/LoanCard";
import { PageHeading, Placeholder } from "@/components/ui";
import { useIncomingRequests } from "@/lib/queries";

/**
 * Requests on this person's own tools. Waiting ones come first, because they
 * are the only thing on this page that needs a decision.
 */
export default function IncomingRequestsPage() {
  const loans = useIncomingRequests();

  const waiting = loans?.filter((loan) => loan.status === "requested");
  const live = loans?.filter((loan) => loan.status === "approved");
  const done = loans?.filter(
    (loan) => loan.status !== "requested" && loan.status !== "approved",
  );

  return (
    <>
      <PageHeading
        title="Incoming requests"
        blurb="Neighbours asking for the tools you lend."
      />

      {loans === undefined ? (
        <Placeholder>Loading requests.</Placeholder>
      ) : loans.length === 0 ? (
        <Placeholder>
          No requests yet. They appear here as soon as someone asks.
        </Placeholder>
      ) : (
        <div className="grid gap-5">
          <Section title="Waiting on you" loans={waiting} />
          <Section title="Out on loan" loans={live} />
          <Section title="Finished" loans={done} />
        </div>
      )}
    </>
  );
}

function Section({
  title,
  loans,
}: {
  title: string;
  loans: ReturnType<typeof useIncomingRequests>;
}) {
  if (loans === undefined || loans.length === 0) return null;

  return (
    <section>
      <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
        {title}
      </h2>
      <div className="grid gap-3">
        {loans.map((loan) => (
          <LoanCard key={loan.id} loan={loan} />
        ))}
      </div>
    </section>
  );
}
