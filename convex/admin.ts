import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertAllowed, loadUser, requireActor } from "./model/auth";
import { canSetTrustedLender, canViewAllLoans } from "./lib/policy";
import type {
  AdminAutomationEventView,
  AdminListingView,
  AdminLoanView,
} from "./lib/views";

/**
 * The admin surface. Three things only: see every loan, mark a lender trusted,
 * and remove any listing. Removing lives in tools.remove next to the owner's
 * own remove, because it is the same operation with a wider rule.
 *
 * Each function checks the role against the user row the backend loaded. Being
 * able to reach the admin page proves nothing; the role claim never comes from
 * the request.
 */

const PAGE_SIZE = 200;

export const allLoans = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, args): Promise<AdminLoanView[]> => {
    const actor = await requireActor(ctx);
    assertAllowed("view all loans", canViewAllLoans(actor));

    const rows = await ctx.db.query("loans").order("desc").take(PAGE_SIZE);
    const filtered =
      args.status === undefined
        ? rows
        : rows.filter((loan) => loan.status === args.status);

    return Promise.all(
      filtered.map(async (loan) => {
        const tool = await ctx.db.get(loan.toolId);
        const lender = await ctx.db.get(loan.lenderId);
        const borrower = await ctx.db.get(loan.borrowerId);

        return {
          id: loan._id,
          toolName: tool === null ? "Removed listing" : tool.name,
          category: tool === null ? "" : tool.category,
          lenderName: lender === null ? "Unknown" : lender.displayName,
          lenderId: loan.lenderId,
          lenderTrusted: lender !== null && lender.trustedLender,
          borrowerName: borrower === null ? "Unknown" : borrower.displayName,
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          reminderCount: loan.reminderCount,
          lastReminderDate: loan.lastReminderDate ?? null,
        };
      }),
    );
  },
});

/** Every listing, including the ones that were taken down. */
export const allListings = query({
  args: {},
  handler: async (ctx): Promise<AdminListingView[]> => {
    const actor = await requireActor(ctx);
    assertAllowed("view all listings", canViewAllLoans(actor));

    const rows = await ctx.db.query("tools").order("desc").take(PAGE_SIZE);

    return Promise.all(
      rows.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          id: tool._id,
          name: tool.name,
          category: tool.category,
          status: tool.status,
          ownerId: tool.ownerId,
          ownerName: owner === null ? "Unknown" : owner.displayName,
          ownerTrusted: owner !== null && owner.trustedLender,
        };
      }),
    );
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    assertAllowed("mark a trusted lender", canSetTrustedLender(actor));

    const user = await loadUser(ctx, args.userId);
    if (user.trustedLender !== args.trusted) {
      await ctx.db.patch(user._id, { trustedLender: args.trusted });
    }
    return null;
  },
});

/** The automation log across the whole board, newest first. */
export const automationLog = query({
  args: {},
  handler: async (ctx): Promise<AdminAutomationEventView[]> => {
    const actor = await requireActor(ctx);
    assertAllowed("view the automation log", canViewAllLoans(actor));

    const rows = await ctx.db
      .query("automationEvents")
      .withIndex("by_created_at")
      .order("desc")
      .take(50);

    return rows.map((event) => ({
      id: event._id,
      kind: event.kind,
      status: event.status,
      source: event.source,
      message: event.message,
      attempt: event.attempt,
      createdAt: event.createdAt,
    }));
  },
});
