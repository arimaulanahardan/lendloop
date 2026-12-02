import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import {
  automationKindValidator,
  automationStatusValidator,
  loanEventValidator,
} from "./schema";
import { daysOverdue, toIsoDate } from "./lib/dates";
import type { WebhookLoanPayload } from "./lib/redact";
import type { OverdueLoansResponse } from "./lib/views";

/**
 * Everything the automation touches. These are all internal functions: they
 * have no public API surface, so the only way in is through convex/http.ts,
 * which checks an HMAC signature first.
 */

/* -------------------------------------------------------------------------- */
/* Outbound                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Builds the payload for one loan event.
 *
 * Note what is not in here: no email addresses, no descriptions and no free
 * text a neighbour typed. Display names and dates are enough for a workflow to
 * write a useful message, and if the n8n instance or its execution log is ever
 * exposed, nobody's contact details went with it.
 */
export const loanEventPayload = internalQuery({
  args: { loanId: v.id("loans"), event: loanEventValidator },
  handler: async (ctx, args): Promise<(WebhookLoanPayload & { eventId: string }) | null> => {
    const loan = await ctx.db.get(args.loanId);
    if (loan === null) return null;

    const tool = await ctx.db.get(loan.toolId);
    const lender = await ctx.db.get(loan.lenderId);
    const borrower = await ctx.db.get(loan.borrowerId);
    if (tool === null || lender === null || borrower === null) return null;

    return {
      // A loan reaches each status at most once, so this is stable across
      // retries and is what the workflow deduplicates on.
      eventId: `${loan._id}:${args.event}`,
      event: args.event,
      loanId: loan._id,
      toolId: tool._id,
      toolName: tool.name,
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      lender: { id: lender._id, displayName: lender.displayName },
      borrower: { id: borrower._id, displayName: borrower.displayName },
      occurredAt: new Date(loan.updatedAt).toISOString(),
    };
  },
});

export const logEvent = internalMutation({
  args: {
    loanId: v.optional(v.id("loans")),
    kind: automationKindValidator,
    status: automationStatusValidator,
    source: v.union(v.literal("app"), v.literal("n8n")),
    attempt: v.number(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: args.kind,
      status: args.status,
      source: args.source,
      attempt: args.attempt,
      message: args.message.slice(0, 500),
      createdAt: Date.now(),
    });
    return null;
  },
});

/* -------------------------------------------------------------------------- */
/* Inbound: the daily overdue job                                             */
/* -------------------------------------------------------------------------- */

/**
 * The loans the daily job should chase: approved, past their end date, and not
 * already reminded today.
 *
 * That last condition is the real safety net. If the schedule fires twice, or
 * someone reruns yesterday's execution, the second call gets an empty list and
 * nobody is nagged twice.
 */
export const overdueLoans = internalQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<OverdueLoansResponse> => {
    const now = Date.now();
    const today = toIsoDate(now);
    const limit = Math.min(args.limit ?? 100, 500);

    const rows = await ctx.db
      .query("loans")
      .withIndex("by_status_and_end_date", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      )
      .take(limit);

    const due = rows.filter((loan) => loan.lastReminderDate !== today);

    const result = [];
    for (const loan of due) {
      const tool = await ctx.db.get(loan.toolId);
      const lender = await ctx.db.get(loan.lenderId);
      const borrower = await ctx.db.get(loan.borrowerId);
      if (tool === null || lender === null || borrower === null) continue;

      result.push({
        loanId: loan._id,
        toolName: tool.name,
        startDate: loan.startDate,
        endDate: loan.endDate,
        daysOverdue: daysOverdue(loan.endDate, now),
        reminderCount: loan.reminderCount,
        lenderName: lender.displayName,
        borrowerName: borrower.displayName,
      });
    }

    return { asOf: today, count: result.length, loans: result };
  },
});

/**
 * The write-back. n8n calls this once per loan after it has sent the reminder.
 *
 * It is idempotent twice over: the idempotency key is claimed before anything
 * is written, and the reminder date is only moved forward. A workflow that
 * times out and retries therefore produces the same database state as one that
 * succeeded first time.
 */
export const recordReminderResult = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.string(),
  },
  handler: async (ctx, args) => {
    const fresh = await claimKey(ctx, args.idempotencyKey, "reminder-result");
    if (!fresh) return { applied: false, reason: "duplicate" as const };

    const loan = await ctx.db.get(args.loanId);
    if (loan === null) return { applied: false, reason: "unknown_loan" as const };

    // A loan that came back while the workflow was running needs no reminder
    // recorded against it.
    if (loan.status !== "approved") {
      return { applied: false, reason: "loan_not_open" as const };
    }

    const today = toIsoDate(Date.now());

    if (args.outcome === "sent") {
      await ctx.db.patch(loan._id, {
        lastReminderDate: today,
        reminderCount: loan.reminderCount + 1,
        updatedAt: Date.now(),
      });
    }

    await ctx.db.insert("automationEvents", {
      loanId: loan._id,
      kind: "overdue_reminder",
      status: args.outcome === "sent" ? "delivered" : "failed",
      source: "n8n",
      attempt: loan.reminderCount + 1,
      message: args.detail.slice(0, 500),
      createdAt: Date.now(),
    });

    return { applied: true, reason: "ok" as const };
  },
});

/**
 * Where the n8n error workflow reports a failed run, so a failure is visible in
 * the app instead of only in an execution log somebody has to remember to open.
 */
export const recordErrorReport = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.optional(v.id("loans")),
    workflow: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const fresh = await claimKey(ctx, args.idempotencyKey, "error-report");
    if (!fresh) return { applied: false, reason: "duplicate" as const };

    await ctx.db.insert("automationEvents", {
      loanId: args.loanId,
      kind: "error_report",
      status: "failed",
      source: "n8n",
      attempt: 1,
      message: `${args.workflow}: ${args.message}`.slice(0, 500),
      createdAt: Date.now(),
    });

    return { applied: true, reason: "ok" as const };
  },
});

/* -------------------------------------------------------------------------- */
/* Idempotency                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Records that we have handled this key, and says whether it was new.
 *
 * Convex mutations are transactions, so the read and the insert cannot
 * interleave with another copy of the same request. Two simultaneous retries
 * end with exactly one of them seeing a fresh key.
 */
async function claimKey(
  ctx: MutationCtx,
  key: string,
  endpoint: string,
): Promise<boolean> {
  const seen = await ctx.db
    .query("processedWebhooks")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();

  if (seen !== null) return false;

  await ctx.db.insert("processedWebhooks", {
    key,
    endpoint,
    createdAt: Date.now(),
  });
  return true;
}

/**
 * Turns a loan id that arrived over HTTP into a real id, or null.
 *
 * Without this, a webhook body carrying "loanId": "nonsense" would fail
 * argument validation deeper in and surface as a 500, which looks like our bug
 * and makes n8n retry something that will never work. Checking it at the edge
 * lets the endpoint answer 400 and stop.
 */
export const normalizeLoanId = internalQuery({
  args: { raw: v.string() },
  handler: async (ctx, args) => ctx.db.normalizeId("loans", args.raw),
});
