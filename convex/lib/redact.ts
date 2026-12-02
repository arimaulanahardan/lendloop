/**
 * Data minimisation, in one readable place.
 *
 * The board is public, so the shape of what leaves the backend matters more
 * than what the page happens to render. These functions build the object that
 * is returned, field by field, instead of deleting fields from a database row.
 * A column added to the schema later cannot leak by accident, because it will
 * simply not be in the object below.
 */

export type PublicTool = {
  id: string;
  name: string;
  category: string;
};

export type ToolRow = {
  _id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  ownerId: string;
  status: string;
};

/** Name and category only. No owner, no condition, no description, no status. */
export function toPublicTool(tool: ToolRow): PublicTool {
  return {
    id: tool._id,
    name: tool.name,
    category: tool.category,
  };
}

export type LenderSummary = {
  id: string;
  displayName: string;
  trustedLender: boolean;
};

export type UserRow = {
  _id: string;
  displayName: string;
  email?: string;
  trustedLender: boolean;
  role: string;
};

/**
 * What one neighbour is allowed to learn about another: a display name and
 * whether an admin has vouched for them. Email addresses and roles stay in the
 * backend.
 */
export function toLenderSummary(user: UserRow): LenderSummary {
  return {
    id: user._id,
    displayName: user.displayName,
    trustedLender: user.trustedLender,
  };
}

/**
 * The payload that leaves the building for n8n. It carries ids and a status so
 * a workflow can do its job, and no free text written by a neighbour. If the
 * n8n instance or its logs are ever exposed, nobody's address book went with it.
 */
export type WebhookLoanPayload = {
  event: "loan.requested" | "loan.approved" | "loan.declined" | "loan.cancelled" | "loan.returned";
  loanId: string;
  toolId: string;
  toolName: string;
  status: string;
  startDate: string;
  endDate: string;
  lender: { id: string; displayName: string };
  borrower: { id: string; displayName: string };
  occurredAt: string;
};
