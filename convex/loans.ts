import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { assertAllowed, invalid, notFound, requireActor } from "./model/auth";
import {
  canCancelRequest,
  canDecideRequest,
  canMarkReturned,
  canRequestLoan,
  canTransition,
  canViewLoan,
} from "./lib/policy";
import type { LoanStatus } from "./lib/policy";
import { MAX_LOAN_DAYS, rangesOverlap, validateRange } from "./lib/dates";
import { toLenderSummary } from "./lib/redact";
import type { AutomationEventView, LoanView } from "./lib/views";

const PAGE_SIZE = 200;

/* -------------------------------------------------------------------------- */
/* Borrowing                                                                  */
/* -------------------------------------------------------------------------- */

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) notFound("Listing");

    assertAllowed("borrow this tool", canRequestLoan(actor, tool));

    const now = Date.now();
    const problem = validateRange(args.startDate, args.endDate, now);
    if (problem !== null) invalid(messageForRangeProblem(problem));

    // One pending request per person per tool, so a double tap on a slow
    // connection does not create two requests the lender has to decide twice.
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", actor.userId))
      .collect();

    const alreadyOpen = mine.some(
      (loan) =>
        loan.toolId === tool._id &&
        (loan.status === "requested" || loan.status === "approved"),
    );
    if (alreadyOpen) invalid("You already have an open request for this tool");

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      lenderId: tool.ownerId,
      borrowerId: actor.userId,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
      createdAt: now,
      updatedAt: now,
      reminderCount: 0,
    });

    await notify(ctx, loanId, "loan.requested");
    return loanId;
  },
});

export const decide = mutation({
  args: {
    loanId: v.id("loans"),
    approve: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const loan = await loadLoan(ctx, args.loanId);

    assertAllowed("decide this request", canDecideRequest(actor, loan));

    const target: LoanStatus = args.approve ? "approved" : "declined";
    if (!canTransition(loan.status, target)) {
      invalid(`A ${loan.status} request cannot become ${target}`);
    }

    const now = Date.now();

    if (args.approve) {
      const tool = await ctx.db.get(loan.toolId);
      if (tool === null) notFound("Listing");
      if (tool.status !== "available") {
        invalid("That tool is not available for those dates");
      }

      await ctx.db.patch(loan._id, {
        status: "approved",
        updatedAt: now,
        decidedAt: now,
      });
      await ctx.db.patch(tool._id, { status: "on_loan" });
      await declineOverlapping(ctx, loan, now);
    } else {
      await ctx.db.patch(loan._id, {
        status: "declined",
        updatedAt: now,
        decidedAt: now,
      });
    }

    await notify(ctx, loan._id, args.approve ? "loan.approved" : "loan.declined");
    return null;
  },
});

/** The borrower changing their mind, while the request is still pending. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const loan = await loadLoan(ctx, args.loanId);

    assertAllowed("cancel this request", canCancelRequest(actor, loan));

    await ctx.db.patch(loan._id, {
      status: "cancelled",
      updatedAt: Date.now(),
    });

    await notify(ctx, loan._id, "loan.cancelled");
    return null;
  },
});

/** Either side can confirm the tool came back, which frees the listing again. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const loan = await loadLoan(ctx, args.loanId);

    assertAllowed("mark this loan returned", canMarkReturned(actor, loan));
    if (!canTransition(loan.status, "returned")) {
      invalid(`A ${loan.status} loan cannot become returned`);
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, {
      status: "returned",
      updatedAt: now,
      returnedAt: now,
    });

    const tool = await ctx.db.get(loan.toolId);
    if (tool !== null && tool.status === "on_loan") {
      await ctx.db.patch(tool._id, { status: "available" });
    }

    await notify(ctx, loan._id, "loan.returned");
    return null;
  },
});

/* -------------------------------------------------------------------------- */
/* Views                                                                      */
/* -------------------------------------------------------------------------- */

/** Loans where I am the borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx): Promise<LoanView[]> => {
    const actor = await requireActor(ctx);
    const rows = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", actor.userId))
      .order("desc")
      .take(PAGE_SIZE);

    return Promise.all(rows.map((loan) => describeLoan(ctx, loan, actor.userId)));
  },
});

/** Requests and live loans on my own tools. */
export const incomingRequests = query({
  args: {},
  handler: async (ctx): Promise<LoanView[]> => {
    const actor = await requireActor(ctx);
    const rows = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", actor.userId))
      .order("desc")
      .take(PAGE_SIZE);

    return Promise.all(rows.map((loan) => describeLoan(ctx, loan, actor.userId)));
  },
});

/**
 * What the automation did about one loan, shown under it in the UI. Readable by
 * the two sides of the loan and by admins, same rule as the loan itself.
 */
export const activity = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args): Promise<AutomationEventView[]> => {
    const actor = await requireActor(ctx);
    const loan = await loadLoan(ctx, args.loanId);

    assertAllowed("see this loan", canViewLoan(actor, loan));

    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(25);

    return events.map((event) => ({
      id: event._id,
      kind: event.kind,
      status: event.status,
      message: event.message,
      source: event.source,
      attempt: event.attempt,
      createdAt: event.createdAt,
    }));
  },
});

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

async function loadLoan(
  ctx: QueryCtx,
  loanId: Id<"loans">,
): Promise<Doc<"loans">> {
  const loan = await ctx.db.get(loanId);
  if (loan === null) notFound("Request");
  return loan;
}

/**
 * Builds the row the UI shows. Both views call this, so a borrower and a lender
 * see the same fields about the same loan and there is one place to check what
 * leaves the backend.
 */
async function describeLoan(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  viewerId: Id<"users">,
): Promise<LoanView> {
  const tool = await ctx.db.get(loan.toolId);
  const lender = await ctx.db.get(loan.lenderId);
  const borrower = await ctx.db.get(loan.borrowerId);

  return {
    id: loan._id,
    toolId: loan.toolId,
    toolName: tool === null ? "Removed listing" : tool.name,
    category: tool === null ? "" : tool.category,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    reminderCount: loan.reminderCount,
    lastReminderDate: loan.lastReminderDate ?? null,
    iAmLender: loan.lenderId === viewerId,
    lender: lender === null ? null : toLenderSummary(lender),
    borrower:
      borrower === null
        ? null
        : { id: borrower._id, displayName: borrower.displayName },
    updatedAt: loan.updatedAt,
  };
}

/**
 * When a lender approves one request, any other pending request for the same
 * tool over overlapping days cannot be honoured, so it is declined now rather
 * than left hanging.
 */
async function declineOverlapping(
  ctx: MutationCtx,
  approved: Doc<"loans">,
  now: number,
): Promise<void> {
  const others = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", approved.toolId))
    .collect();

  for (const other of others) {
    if (other._id === approved._id) continue;
    if (other.status !== "requested") continue;
    if (!rangesOverlap(approved, other)) continue;

    await ctx.db.patch(other._id, {
      status: "declined",
      updatedAt: now,
      decidedAt: now,
    });
    await notify(ctx, other._id, "loan.declined");
  }
}

export type LoanEvent =
  | "loan.requested"
  | "loan.approved"
  | "loan.declined"
  | "loan.cancelled"
  | "loan.returned";

/**
 * Hands the outbound webhook to the scheduler instead of calling n8n from the
 * mutation.
 *
 * Two reasons. A mutation cannot do network calls in Convex, and it should not:
 * if n8n is down, the borrow request still has to be saved. The action runs
 * after this transaction commits and retries on its own.
 */
async function notify(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: LoanEvent,
): Promise<void> {
  await ctx.scheduler.runAfter(0, internal.notifications.sendLoanEvent, {
    loanId,
    event,
    attempt: 1,
  });
}

function messageForRangeProblem(problem: string): string {
  switch (problem) {
    case "start_not_a_date":
      return "Pick a start date";
    case "end_not_a_date":
      return "Pick an end date";
    case "end_before_start":
      return "The end date is before the start date";
    case "start_in_the_past":
      return "The start date is in the past";
    case "too_long":
      return `Borrow for at most ${MAX_LOAN_DAYS} days`;
    default:
      return "Those dates do not work";
  }
}
