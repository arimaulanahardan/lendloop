/**
 * The shapes the backend hands to the UI.
 *
 * Each query handler below declares one of these as its return type, so adding
 * a field to a table does not quietly widen what a page receives. The React
 * hooks in src/lib/queries.ts read the same types, which is what keeps the two
 * sides honest about each other.
 *
 * There is a second reason they are written out by hand. convex/_generated/api
 * is only fully typed once `npx convex dev` has talked to a deployment; before
 * that it falls back to a loose type. Naming the shapes here means the pages
 * typecheck properly either way.
 */

import type { LoanStatus, Role, ToolStatus } from "./policy";

export type MeView = {
  id: string;
  displayName: string;
  role: Role;
  trustedLender: boolean;
};

export type PublicToolView = {
  id: string;
  name: string;
  category: string;
};

export type CategoryCountView = {
  name: string;
  count: number;
};

export type LenderSummaryView = {
  id: string;
  displayName: string;
  trustedLender: boolean;
};

export type BoardToolView = {
  id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  isMine: boolean;
  canRequest: boolean;
  lender: LenderSummaryView | null;
};

export type MyListingView = {
  id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  status: ToolStatus;
  openRequests: number;
};

export type LoanView = {
  id: string;
  toolId: string;
  toolName: string;
  category: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  reminderCount: number;
  lastReminderDate: string | null;
  iAmLender: boolean;
  lender: LenderSummaryView | null;
  borrower: { id: string; displayName: string } | null;
  updatedAt: number;
};

export type AutomationEventView = {
  id: string;
  kind: "request_notification" | "overdue_reminder" | "error_report";
  status: "pending" | "delivered" | "failed";
  message: string;
  source: "app" | "n8n";
  attempt: number;
  createdAt: number;
};

export type AdminLoanView = {
  id: string;
  toolName: string;
  category: string;
  lenderName: string;
  lenderId: string;
  lenderTrusted: boolean;
  borrowerName: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  reminderCount: number;
  lastReminderDate: string | null;
};

export type AdminListingView = {
  id: string;
  name: string;
  category: string;
  status: ToolStatus;
  ownerId: string;
  ownerName: string;
  ownerTrusted: boolean;
};

export type AdminAutomationEventView = AutomationEventView;

/** The body of GET /api/overdue-loans, which the n8n daily workflow reads. */
export type OverdueLoanView = {
  loanId: string;
  toolName: string;
  startDate: string;
  endDate: string;
  daysOverdue: number;
  reminderCount: number;
  lenderName: string;
  borrowerName: string;
};

export type OverdueLoansResponse = {
  asOf: string;
  count: number;
  loans: OverdueLoanView[];
};
