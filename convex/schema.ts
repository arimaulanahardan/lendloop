import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const roleValidator = v.union(v.literal("admin"), v.literal("user"));

export const toolStatusValidator = v.union(
  v.literal("available"),
  v.literal("on_loan"),
  v.literal("removed"),
);

export const loanStatusValidator = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export const automationKindValidator = v.union(
  v.literal("request_notification"),
  v.literal("overdue_reminder"),
  v.literal("error_report"),
);

export const automationStatusValidator = v.union(
  v.literal("pending"),
  v.literal("delivered"),
  v.literal("failed"),
);

export default defineSchema({
  /**
   * One row per person, created the first time they are seen. The Clerk subject
   * is the only identifier we copy out of the token; the rest of the profile
   * stays with Clerk.
   */
  users: defineTable({
    clerkUserId: v.string(),
    displayName: v.string(),
    role: roleValidator,
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_role", ["role"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    status: toolStatusValidator,
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status", ["status"])
    // Lets the category filter read only the rows it needs instead of
    // filtering a full table scan in memory.
    .index("by_status_and_category", ["status", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    lenderId: v.id("users"),
    borrowerId: v.id("users"),
    /** Whole days, "YYYY-MM-DD" in UTC. See convex/lib/dates.ts. */
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    createdAt: v.number(),
    updatedAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    /**
     * The last day a reminder was sent for this loan, as "YYYY-MM-DD". The
     * daily job uses it to send one reminder per loan per day however many
     * times the workflow is retried.
     */
    lastReminderDate: v.optional(v.string()),
    reminderCount: v.number(),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status", ["status"])
    // The overdue job reads approved loans ordered by end date, so it never
    // has to look at loans that are not candidates.
    .index("by_status_and_end_date", ["status", "endDate"]),

  /**
   * What the automation did, per loan. This is both the audit trail a reviewer
   * can read and the "automation activity" shown on a loan in the UI.
   */
  automationEvents: defineTable({
    loanId: v.optional(v.id("loans")),
    kind: automationKindValidator,
    status: automationStatusValidator,
    message: v.string(),
    /** "app" for things we sent, "n8n" for things written back to us. */
    source: v.union(v.literal("app"), v.literal("n8n")),
    attempt: v.number(),
    createdAt: v.number(),
  })
    .index("by_loan", ["loanId"])
    .index("by_created_at", ["createdAt"]),

  /**
   * Every write that arrives from n8n carries an idempotency key. The key is
   * stored here before the write is applied, and a key we have already seen
   * makes the request a no-op that still answers 200. A retry after a timeout
   * therefore cannot send a second reminder or double count anything.
   */
  processedWebhooks: defineTable({
    key: v.string(),
    endpoint: v.string(),
    createdAt: v.number(),
  }).index("by_key", ["key"]),
});

/**
 * The loan events the app sends out to n8n. Declared next to the schema so the
 * action, the internal query and the write-backs all validate the same list.
 */
export const loanEventValidator = v.union(
  v.literal("loan.requested"),
  v.literal("loan.approved"),
  v.literal("loan.declined"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);
