"use client";

import { useState } from "react";
import { ToolForm } from "@/components/ToolForm";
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
import { useMyListings, useRemoveTool } from "@/lib/queries";

export default function MyListingsPage() {
  const listings = useMyListings();
  const removeTool = useRemoveTool();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function remove(toolId: string) {
    setError(null);
    setBusyId(toolId);
    try {
      await removeTool({ toolId });
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <PageHeading
        title="My listings"
        blurb="The tools you have put on the board."
      />

      <div className="mb-4">
        <ToolForm />
      </div>

      {error !== null && (
        <div className="mb-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      <div className="grid gap-3">
        {listings === undefined ? (
          <Placeholder>Loading your listings.</Placeholder>
        ) : listings.length === 0 ? (
          <Placeholder>
            You have not listed anything yet. One tool is enough to start.
          </Placeholder>
        ) : (
          listings.map((tool) => (
            <Card key={tool.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-medium">{tool.name}</h2>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Pill>{tool.category}</Pill>
                    <StatusPill status={tool.status} />
                    <span>Condition: {tool.condition}</span>
                    {tool.openRequests > 0 && (
                      <Pill tone="good">
                        {tool.openRequests} waiting on you
                      </Pill>
                    )}
                  </p>
                </div>

                <Button
                  variant="danger"
                  disabled={busyId === tool.id}
                  onClick={() => remove(tool.id)}
                >
                  {busyId === tool.id ? "Removing" : "Take it down"}
                </Button>
              </div>

              {tool.description.length > 0 && (
                <p className="mt-2 whitespace-pre-line text-sm text-muted">
                  {tool.description}
                </p>
              )}
            </Card>
          ))
        )}
      </div>
    </>
  );
}
