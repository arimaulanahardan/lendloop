"use client";

import { useState } from "react";
import { BorrowForm } from "@/components/BorrowForm";
import { CategoryFilter } from "@/components/CategoryFilter";
import {
  Button,
  Card,
  PageHeading,
  Pill,
  Placeholder,
} from "@/components/ui";
import { useBoard } from "@/lib/queries";

/** The board as a signed-in neighbour sees it, with the detail and a way in. */
export default function BrowsePage() {
  const [category, setCategory] = useState<string | null>(null);
  const [borrowing, setBorrowing] = useState<string | null>(null);
  const tools = useBoard(category);

  return (
    <>
      <PageHeading
        title="Browse"
        blurb="Everything your neighbours are happy to lend."
      />

      <CategoryFilter selected={category} onSelect={setCategory} />

      <div className="mt-4 grid gap-3">
        {tools === undefined ? (
          <Placeholder>Loading the board.</Placeholder>
        ) : tools.length === 0 ? (
          <Placeholder>Nothing available in this category yet.</Placeholder>
        ) : (
          tools.map((tool) => (
            <Card key={tool.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-medium">{tool.name}</h2>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <Pill>{tool.category}</Pill>
                    <span>Condition: {tool.condition}</span>
                    {tool.lender !== null && (
                      <span>
                        From {tool.lender.displayName}
                        {tool.lender.trustedLender && (
                          <span className="text-accent"> (trusted lender)</span>
                        )}
                      </span>
                    )}
                  </p>
                </div>

                {tool.isMine ? (
                  <Pill>Yours</Pill>
                ) : tool.canRequest ? (
                  <Button
                    variant="quiet"
                    onClick={() =>
                      setBorrowing(borrowing === tool.id ? null : tool.id)
                    }
                  >
                    {borrowing === tool.id ? "Close" : "Ask to borrow"}
                  </Button>
                ) : (
                  <Pill tone="warn">Not available</Pill>
                )}
              </div>

              {tool.description.length > 0 && (
                <p className="mt-2 whitespace-pre-line text-sm text-muted">
                  {tool.description}
                </p>
              )}

              {borrowing === tool.id && (
                <BorrowForm
                  toolId={tool.id}
                  onDone={() => setBorrowing(null)}
                />
              )}
            </Card>
          ))
        )}
      </div>
    </>
  );
}
