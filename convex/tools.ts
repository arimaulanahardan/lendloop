import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { assertAllowed, invalid, notFound, requireActor } from "./model/auth";
import {
  canCreateTool,
  canRemoveTool,
  canRequestLoan,
  canUpdateTool,
} from "./lib/policy";
import {
  CATEGORIES,
  LIMITS,
  checkText,
  isCategory,
  isCondition,
  normaliseMultiline,
  normaliseText,
} from "./lib/content";
import { toLenderSummary, toPublicTool } from "./lib/redact";
import type {
  BoardToolView,
  CategoryCountView,
  MyListingView,
  PublicToolView,
} from "./lib/views";

/** Caps every list response, so one busy neighbourhood cannot make a query unbounded. */
const PAGE_SIZE = 200;

/* -------------------------------------------------------------------------- */
/* Public                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * The board as a visitor who is not signed in sees it: tool name and category,
 * nothing else. There is no auth check here because this data is deliberately
 * public. toPublicTool is what holds it to the two fields, rather than the page
 * choosing not to render the rest.
 */
export const listPublic = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args): Promise<PublicToolView[]> => {
    const rows = await availableTools(ctx, args.category);
    return rows.map((tool) => toPublicTool(tool));
  },
});

/** Category names with at least one tool available, for the filter buttons. */
export const categories = query({
  args: {},
  handler: async (ctx): Promise<CategoryCountView[]> => {
    const rows = await availableTools(ctx, undefined);
    const counts = new Map<string, number>();
    for (const tool of rows) {
      counts.set(tool.category, (counts.get(tool.category) ?? 0) + 1);
    }
    return CATEGORIES.filter((name) => counts.has(name)).map((name) => ({
      name,
      count: counts.get(name) ?? 0,
    }));
  },
});

/* -------------------------------------------------------------------------- */
/* Signed in                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The full board for signed-in neighbours: condition, description and who the
 * lender is, plus whether this person could borrow it. That flag is a hint for
 * the UI only. loans.request runs the same check again before writing anything.
 */
export const listBoard = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, args): Promise<BoardToolView[]> => {
    const actor = await requireActor(ctx);
    const rows = await availableTools(ctx, args.category);

    return Promise.all(
      rows.map(async (tool) => {
        const owner = await ctx.db.get(tool.ownerId);
        return {
          id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          isMine: tool.ownerId === actor.userId,
          canRequest: canRequestLoan(actor, tool).allowed,
          lender: owner === null ? null : toLenderSummary(owner),
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx): Promise<MyListingView[]> => {
    const actor = await requireActor(ctx);
    const rows = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", actor.userId))
      .order("desc")
      .take(PAGE_SIZE);

    const visible = rows.filter((tool) => tool.status !== "removed");

    return Promise.all(
      visible.map(async (tool) => ({
        id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        status: tool.status,
        openRequests: await countOpenRequests(ctx, tool._id),
      })),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    assertAllowed("list a tool", canCreateTool(actor));

    const fields = cleanToolFields(args);

    return ctx.db.insert("tools", {
      ownerId: actor.userId,
      name: fields.name,
      category: fields.category,
      condition: fields.condition,
      description: fields.description,
      status: "available",
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) notFound("Listing");

    assertAllowed("edit this listing", canUpdateTool(actor, tool));

    await ctx.db.patch(tool._id, cleanToolFields(args));
    return null;
  },
});

/**
 * Taking a listing down. The owner can do it, and so can an admin, which is the
 * one place an admin acts on something that is not theirs.
 *
 * Rows are marked removed rather than deleted, because loans point at them and
 * a borrower reading their history should still see what they borrowed.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (tool === null) notFound("Listing");

    assertAllowed("remove this listing", canRemoveTool(actor, tool));

    const now = Date.now();
    await ctx.db.patch(tool._id, {
      status: "removed",
      removedAt: now,
      removedBy: actor.userId,
    });

    // Requests for a tool that is gone would otherwise sit pending forever.
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", tool._id))
      .collect();

    for (const loan of loans) {
      if (loan.status === "requested") {
        await ctx.db.patch(loan._id, { status: "cancelled", updatedAt: now });
      }
    }

    return null;
  },
});

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

async function availableTools(
  ctx: QueryCtx,
  category: string | undefined,
): Promise<Doc<"tools">[]> {
  if (category !== undefined && isCategory(category)) {
    return ctx.db
      .query("tools")
      .withIndex("by_status_and_category", (q) =>
        q.eq("status", "available").eq("category", category),
      )
      .order("desc")
      .take(PAGE_SIZE);
  }

  return ctx.db
    .query("tools")
    .withIndex("by_status", (q) => q.eq("status", "available"))
    .order("desc")
    .take(PAGE_SIZE);
}

async function countOpenRequests(
  ctx: QueryCtx,
  toolId: Id<"tools">,
): Promise<number> {
  const loans = await ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  return loans.filter((loan) => loan.status === "requested").length;
}

/**
 * One place that cleans and checks the four text fields, used by both create and
 * update so the two cannot drift apart.
 */
function cleanToolFields(args: {
  name: string;
  category: string;
  condition: string;
  description: string;
}): {
  name: string;
  category: string;
  condition: string;
  description: string;
} {
  const name = normaliseText(args.name);
  const description = normaliseMultiline(args.description);

  const nameProblem = checkText(name, LIMITS.name);
  if (nameProblem === "empty") invalid("Give the tool a name");
  if (nameProblem === "too_long") {
    invalid(`Keep the name under ${LIMITS.name} characters`);
  }

  if (!isCategory(args.category)) invalid("Pick a category from the list");
  if (!isCondition(args.condition)) invalid("Pick a condition from the list");

  if (checkText(description, LIMITS.description) === "too_long") {
    invalid(`Keep the description under ${LIMITS.description} characters`);
  }

  return {
    name,
    category: args.category,
    condition: args.condition,
    description,
  };
}
