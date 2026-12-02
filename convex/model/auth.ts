import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Decision, Role } from "../lib/policy";

/**
 * Turning a Clerk token into an actor, and refusing the ones that are not
 * allowed through.
 *
 * Every public query and mutation starts here. Nothing reads ctx.auth directly,
 * so there is one definition of "who is asking" rather than one per function.
 */

/**
 * The actor, carrying the real Id type rather than a plain string.
 *
 * The policy rules in convex/lib/policy.ts deliberately take a string, so they
 * stay free of database types and can be tested on their own. An Id is a string
 * at runtime, so this type satisfies them without a cast, while the database
 * calls here still get the id type they need.
 */
export type ActorWithDoc = {
  userId: Id<"users">;
  role: Role;
  doc: Doc<"users">;
};

/** Thrown for anything the caller is not allowed to do. */
export function forbidden(action: string, reason: string): never {
  throw new ConvexError({
    code: "forbidden",
    message: `Not allowed to ${action}: ${reason}`,
  });
}

export function notFound(what: string): never {
  throw new ConvexError({ code: "not_found", message: `${what} not found` });
}

export function invalid(message: string): never {
  throw new ConvexError({ code: "invalid", message });
}

/** Applies a policy decision. The only way a check gets skipped is by not calling it. */
export function assertAllowed(action: string, decision: Decision): void {
  if (!decision.allowed) forbidden(action, decision.reason);
}

/**
 * The admin list lives on the Convex deployment as an environment variable, not
 * in this repo and not in the client. Nothing a signed-in user can send will
 * make them an admin, because the role is never read from the request.
 */
function roleFor(clerkUserId: string, email: string | undefined): Role {
  const adminIds = splitList(process.env.LENDLOOP_ADMIN_CLERK_IDS);
  const adminEmails = splitList(process.env.LENDLOOP_ADMIN_EMAILS).map((entry) =>
    entry.toLowerCase(),
  );

  if (adminIds.includes(clerkUserId)) return "admin";
  if (email !== undefined && adminEmails.includes(email.toLowerCase())) {
    return "admin";
  }
  return "user";
}

function splitList(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/** Returns null when the request carries no valid Clerk token. */
export async function getActor(ctx: QueryCtx): Promise<ActorWithDoc | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) return null;

  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();

  if (user === null) return null;
  return { userId: user._id, role: user.role, doc: user };
}

export async function requireActor(ctx: QueryCtx): Promise<ActorWithDoc> {
  const actor = await getActor(ctx);
  if (actor === null) {
    throw new ConvexError({ code: "unauthenticated", message: "Sign in first" });
  }
  return actor;
}

/**
 * Creates the user row the first time someone signs in, and keeps the display
 * name and role in step with Clerk on later visits.
 *
 * The client calls this once after sign in. It takes no arguments on purpose:
 * everything it writes comes from the verified token or from deployment config,
 * so a caller cannot pick their own name on someone else's row or promote
 * themselves.
 */
export async function upsertCurrentUser(ctx: MutationCtx): Promise<Id<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (identity === null) {
    throw new ConvexError({ code: "unauthenticated", message: "Sign in first" });
  }

  const displayName = pickDisplayName(identity.name, identity.email);
  const role = roleFor(identity.subject, identity.email);

  const existing = await ctx.db
    .query("users")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", identity.subject))
    .unique();

  if (existing !== null) {
    const patch: Partial<Doc<"users">> = {};
    if (existing.displayName !== displayName) patch.displayName = displayName;
    if (existing.role !== role) patch.role = role;
    if (Object.keys(patch).length > 0) await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return ctx.db.insert("users", {
    clerkUserId: identity.subject,
    displayName,
    role,
    trustedLender: false,
    createdAt: Date.now(),
  });
}

/**
 * Neighbours see each other by name, so we never fall back to showing a whole
 * email address to the board. A missing name becomes the part before the @.
 */
function pickDisplayName(
  name: string | undefined,
  email: string | undefined,
): string {
  const trimmed = (name ?? "").trim();
  if (trimmed.length > 0) return trimmed;

  const localPart = (email ?? "").split("@")[0] ?? "";
  if (localPart.length > 0) return localPart;

  return "Neighbour";
}

export async function loadUser(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<Doc<"users">> {
  const user = await ctx.db.get(userId);
  if (user === null) notFound("User");
  return user;
}
