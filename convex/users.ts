import { query, mutation } from "./_generated/server";
import { getActor, upsertCurrentUser } from "./model/auth";
import type { MeView } from "./lib/views";

/**
 * Called once by the client after sign in. Takes no arguments, so there is
 * nothing here for a caller to forge; see upsertCurrentUser.
 */
export const sync = mutation({
  args: {},
  handler: async (ctx) => {
    await upsertCurrentUser(ctx);
    return null;
  },
});

/**
 * What the signed-in person may know about themselves. Returns null rather
 * than throwing while Clerk is still loading or the sync has not run yet.
 */
export const me = query({
  args: {},
  handler: async (ctx): Promise<MeView | null> => {
    const actor = await getActor(ctx);
    if (actor === null) return null;
    return {
      id: actor.userId,
      displayName: actor.doc.displayName,
      role: actor.role,
      trustedLender: actor.doc.trustedLender,
    };
  },
});
