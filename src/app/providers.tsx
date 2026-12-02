"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import type { ReactNode } from "react";

/**
 * Wires Clerk and Convex together.
 *
 * ConvexProviderWithClerk takes Clerk's useAuth, which means every Convex call
 * carries a fresh Clerk token and the backend can identify the caller. The
 * client is created once at module level rather than per render, so a re-render
 * does not drop the websocket.
 */
const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

if (convexUrl === undefined || convexUrl.length === 0) {
  throw new Error(
    "NEXT_PUBLIC_CONVEX_URL is not set. Run `npx convex dev` and copy the value into .env.local. See the README.",
  );
}

const convex = new ConvexReactClient(convexUrl);

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
