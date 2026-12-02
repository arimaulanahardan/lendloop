"use client";

import { useState } from "react";
import {
  Button,
  Card,
  ErrorNote,
  PageHeading,
  Pill,
  Placeholder,
  StatusPill,
} from "@/components/ui";
import { readableError } from "@/lib/errors";
import {
  useAllListings,
  useAllLoans,
  useAutomationLog,
  useMe,
  useRemoveTool,
  useSetTrustedLender,
} from "@/lib/queries";

/**
 * The admin page.
 *
 * Reaching this page is not what makes someone an admin. Each query it uses
 * checks the role on the server and refuses otherwise, so an ordinary user who
 * navigates here sees the refusal below and no data. The role itself comes from
 * deployment configuration, not from anything the browser can send.
 */
export default function AdminPage() {
  const me = useMe();
  const loans = useAllLoans();
  const listings = useAllListings();
  const log = useAutomationLog();

  const setTrusted = useSetTrustedLender();
  const removeTool = useRemoveTool();
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(readableError(caught));
    }
  }

  if (me !== undefined && me !== null && me.role !== "admin") {
    return (
      <>
        <PageHeading title="Admin" />
        <Placeholder>
          This page is for admins. Nothing here is loaded for other accounts.
        </Placeholder>
      </>
    );
  }

  return (
    <>
      <PageHeading
        title="Admin"
        blurb="Every loan, every listing, and what the automation has been doing."
      />

      {error !== null && (
        <div className="mb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium">All loans</h2>
        {loans === undefined ? (
          <Placeholder>Loading loans.</Placeholder>
        ) : loans.length === 0 ? (
          <Placeholder>No loans yet.</Placeholder>
        ) : (
          <div className="grid gap-2">
            {loans.map((loan) => (
              <Card key={loan.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <span className="font-medium">{loan.toolName}</span>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <StatusPill status={loan.status} />
                      <span>
                        {loan.startDate} to {loan.endDate}
                      </span>
                      <span>
                        {loan.lenderName} to {loan.borrowerName}
                      </span>
                      {loan.reminderCount > 0 && (
                        <Pill tone="warn">
                          {loan.reminderCount} reminder
                          {loan.reminderCount === 1 ? "" : "s"}
                          {loan.lastReminderDate !== null &&
                            `, last ${loan.lastReminderDate}`}
                        </Pill>
                      )}
                    </p>
                  </div>

                  <Button
                    variant="quiet"
                    onClick={() =>
                      run(() =>
                        setTrusted({
                          userId: loan.lenderId,
                          trusted: !loan.lenderTrusted,
                        }),
                      )
                    }
                  >
                    {loan.lenderTrusted
                      ? `Remove trusted from ${loan.lenderName}`
                      : `Mark ${loan.lenderName} trusted`}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-2 text-sm font-medium">All listings</h2>
        {listings === undefined ? (
          <Placeholder>Loading listings.</Placeholder>
        ) : listings.length === 0 ? (
          <Placeholder>No listings yet.</Placeholder>
        ) : (
          <div className="grid gap-2">
            {listings.map((tool) => (
              <Card key={tool.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm">
                    <span className="font-medium">{tool.name}</span>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Pill>{tool.category}</Pill>
                      <StatusPill status={tool.status} />
                      <span>
                        Owner: {tool.ownerName}
                        {tool.ownerTrusted && (
                          <span className="text-accent"> (trusted)</span>
                        )}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="quiet"
                      onClick={() =>
                        run(() =>
                          setTrusted({
                            userId: tool.ownerId,
                            trusted: !tool.ownerTrusted,
                          }),
                        )
                      }
                    >
                      {tool.ownerTrusted ? "Remove trusted" : "Mark trusted"}
                    </Button>
                    {tool.status !== "removed" && (
                      <Button
                        variant="danger"
                        onClick={() => run(() => removeTool({ toolId: tool.id }))}
                      >
                        Remove listing
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-medium">Automation log</h2>
        <p className="mb-2 text-xs text-muted">
          The last fifty things the app sent to n8n, and everything n8n wrote
          back. A failed row here is the first place to look when a reminder did
          not arrive.
        </p>
        {log === undefined ? (
          <Placeholder>Loading the log.</Placeholder>
        ) : log.length === 0 ? (
          <Placeholder>
            Nothing yet. Rows appear once n8n is running and a request is made.
          </Placeholder>
        ) : (
          <Card>
            <ul className="grid gap-2">
              {log.map((event) => (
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
                    · {event.kind} · {event.source} · attempt {event.attempt} ·{" "}
                    {new Date(event.createdAt).toLocaleString()}
                  </span>
                  <p className="text-muted">{event.message}</p>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </>
  );
}
