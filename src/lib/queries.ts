"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type {
  AdminListingView,
  AdminLoanView,
  AutomationEventView,
  BoardToolView,
  CategoryCountView,
  LoanView,
  MeView,
  MyListingView,
  PublicToolView,
} from "@convex/lib/views";

/**
 * Every Convex call the pages make, in one file.
 *
 * Two things this buys. The pages import a named hook instead of reaching for
 * api.something, so renaming a backend function is a change in one place. And
 * each hook states what it returns, which keeps the pages fully typed even
 * before `npx convex dev` has generated the typed api (see convex/lib/views.ts).
 *
 * A hook returns undefined while the query is in flight. Pages treat that as
 * "loading", not as "empty".
 */

export function usePublicBoard(
  category: string | null,
): PublicToolView[] | undefined {
  return useQuery(api.tools.listPublic, category === null ? {} : { category });
}

export function useCategories(): CategoryCountView[] | undefined {
  return useQuery(api.tools.categories, {});
}

export function useBoard(category: string | null): BoardToolView[] | undefined {
  return useQuery(api.tools.listBoard, category === null ? {} : { category });
}

export function useMyListings(): MyListingView[] | undefined {
  return useQuery(api.tools.myListings, {});
}

export function useMyRequests(): LoanView[] | undefined {
  return useQuery(api.loans.myRequests, {});
}

export function useIncomingRequests(): LoanView[] | undefined {
  return useQuery(api.loans.incomingRequests, {});
}

export function useMe(): MeView | null | undefined {
  return useQuery(api.users.me, {});
}

export function useLoanActivity(
  loanId: string | null,
): AutomationEventView[] | undefined {
  // "skip" tells Convex not to run the query at all, which is what we want
  // before a row has been opened.
  return useQuery(api.loans.activity, loanId === null ? "skip" : { loanId });
}

export function useAllLoans(): AdminLoanView[] | undefined {
  return useQuery(api.admin.allLoans, {});
}

export function useAllListings(): AdminListingView[] | undefined {
  return useQuery(api.admin.allListings, {});
}

export function useAutomationLog(): AutomationEventView[] | undefined {
  return useQuery(api.admin.automationLog, {});
}

/* -------------------------------------------------------------------------- */
/* Mutations                                                                  */
/* -------------------------------------------------------------------------- */

export function useSyncUser(): () => Promise<void> {
  return useMutation(api.users.sync);
}

export function useCreateTool(): (args: {
  name: string;
  category: string;
  condition: string;
  description: string;
}) => Promise<string> {
  return useMutation(api.tools.create);
}

export function useRemoveTool(): (args: {
  toolId: string;
}) => Promise<null> {
  return useMutation(api.tools.remove);
}

export function useRequestLoan(): (args: {
  toolId: string;
  startDate: string;
  endDate: string;
}) => Promise<string> {
  return useMutation(api.loans.request);
}

export function useDecideRequest(): (args: {
  loanId: string;
  approve: boolean;
}) => Promise<null> {
  return useMutation(api.loans.decide);
}

export function useCancelRequest(): (args: {
  loanId: string;
}) => Promise<null> {
  return useMutation(api.loans.cancel);
}

export function useMarkReturned(): (args: {
  loanId: string;
}) => Promise<null> {
  return useMutation(api.loans.markReturned);
}

export function useSetTrustedLender(): (args: {
  userId: string;
  trusted: boolean;
}) => Promise<null> {
  return useMutation(api.admin.setTrustedLender);
}
