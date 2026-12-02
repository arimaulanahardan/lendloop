"use client";

import Link from "next/link";
import { useState } from "react";
import { SignInButton, SignedIn, SignedOut } from "@clerk/nextjs";
import { CategoryFilter } from "@/components/CategoryFilter";
import { Button, Card, Pill, Placeholder } from "@/components/ui";
import { usePublicBoard } from "@/lib/queries";

/**
 * The public board.
 *
 * It shows a tool's name and its category. Not the owner, not the condition,
 * not the description, and no dates. That is enforced by the query in
 * convex/tools.ts, which builds the public object field by field, so this page
 * could not render owner details even if someone added them to the markup.
 */
export default function HomePage() {
  const [category, setCategory] = useState<string | null>(null);
  const tools = usePublicBoard(category);

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <header className="mb-8">
        <p className="text-sm font-medium text-accent">LendLoop</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          The drill you need is three doors away.
        </h1>
        <p className="mt-3 max-w-xl text-muted">
          A lending board for one neighbourhood. Put up the tools you are happy
          to share, borrow what you need for a weekend, give it back.
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <SignedOut>
            <SignInButton mode="modal">
              <Button>Sign in to lend or borrow</Button>
            </SignInButton>
          </SignedOut>
          <SignedIn>
            <Link href="/board">
              <Button>Open the board</Button>
            </Link>
          </SignedIn>
          <span className="text-xs text-muted">
            Names and addresses stay private until a lender approves a request.
          </span>
        </div>
      </header>

      <section aria-labelledby="available">
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <h2 id="available" className="text-lg font-medium">
            On the board right now
          </h2>
          {tools !== undefined && (
            <span className="text-sm text-muted">
              {tools.length} {tools.length === 1 ? "tool" : "tools"}
            </span>
          )}
        </div>

        <CategoryFilter selected={category} onSelect={setCategory} />

        <div className="mt-4">
          {tools === undefined ? (
            <Placeholder>Loading the board.</Placeholder>
          ) : tools.length === 0 ? (
            <Placeholder>
              Nothing listed in this category yet. Sign in to be the first.
            </Placeholder>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {tools.map((tool) => (
                <li key={tool.id}>
                  <Card className="flex items-center justify-between gap-3">
                    <span className="font-medium">{tool.name}</span>
                    <Pill>{tool.category}</Pill>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="mt-10 text-xs text-muted">
        Sign in to see who is lending, the condition it is in and to ask for
        dates.
      </p>
    </main>
  );
}
