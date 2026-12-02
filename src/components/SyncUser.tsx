"use client";

import { useEffect } from "react";
import { useConvexAuth } from "convex/react";
import { useSyncUser } from "@/lib/queries";

/**
 * Creates the user row the first time someone signs in.
 *
 * It waits for useConvexAuth to say the Convex client is authenticated, not
 * just for Clerk to say the person is signed in. Calling before then would send
 * the mutation without a token and the backend would refuse it.
 *
 * The mutation takes no arguments: the name and the role come from the verified
 * token and from deployment config, never from this component.
 */
export function SyncUser() {
  const { isAuthenticated } = useConvexAuth();
  const sync = useSyncUser();

  useEffect(() => {
    if (!isAuthenticated) return;
    void sync().catch(() => {
      // Nothing useful to show here. The pages themselves report when a query
      // cannot run, and a sync failure is covered by that.
    });
  }, [isAuthenticated, sync]);

  return null;
}
