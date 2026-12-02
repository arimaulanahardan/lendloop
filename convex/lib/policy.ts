/**
 * Every "is this person allowed to do that" rule in one place.
 *
 * These functions are pure. They take the actor and the rows being touched and
 * return a decision. The Convex mutations and queries call them and throw when
 * the answer is no, which means the rules can be unit tested on their own and
 * there is a single file to read during a security review.
 *
 * The UI also uses them to decide which buttons to show, but the UI is only a
 * convenience. Nothing is trusted until a Convex function has run the same
 * check against the rows it loaded from the database.
 */

export type Role = "admin" | "user";

export type ToolStatus = "available" | "on_loan" | "removed";

export type LoanStatus =
  | "requested"
  | "approved"
  | "declined"
  | "cancelled"
  | "returned";

/** The signed-in person, as resolved from the Clerk identity by the backend. */
export type Actor = {
  userId: string;
  role: Role;
};

/** Only the fields a decision depends on, so tests stay readable. */
export type ToolRef = {
  ownerId: string;
  status: ToolStatus;
};

export type LoanRef = {
  lenderId: string;
  borrowerId: string;
  status: LoanStatus;
};

export type Decision =
  | { allowed: true }
  | { allowed: false; reason: string };

const ALLOW: Decision = { allowed: true };

function deny(reason: string): Decision {
  return { allowed: false, reason };
}

export function isAdmin(actor: Actor): boolean {
  return actor.role === "admin";
}

/* -------------------------------------------------------------------------- */
/* Listings                                                                   */
/* -------------------------------------------------------------------------- */

/** Anyone signed in may put one of their own tools on the board. */
export function canCreateTool(actor: Actor): Decision {
  return actor.userId.length > 0 ? ALLOW : deny("not signed in");
}

/** Only the owner may change the details of a listing. Admins cannot edit. */
export function canUpdateTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.status === "removed") return deny("listing was removed");
  if (tool.ownerId !== actor.userId) return deny("not the owner");
  return ALLOW;
}

/** The owner can take their listing down, and an admin can remove any listing. */
export function canRemoveTool(actor: Actor, tool: ToolRef): Decision {
  if (tool.status === "removed") return deny("listing already removed");
  if (isAdmin(actor)) return ALLOW;
  if (tool.ownerId !== actor.userId) return deny("not the owner");
  return ALLOW;
}

/* -------------------------------------------------------------------------- */
/* Borrowing                                                                  */
/* -------------------------------------------------------------------------- */

export function canRequestLoan(actor: Actor, tool: ToolRef): Decision {
  if (tool.ownerId === actor.userId) return deny("cannot borrow your own tool");
  if (tool.status === "removed") return deny("listing was removed");
  if (tool.status === "on_loan") return deny("tool is already on loan");
  return ALLOW;
}

/**
 * Approving and declining belongs to the lender alone.
 *
 * Admins deliberately do not get this. They can see every loan and they can
 * pull a listing, but deciding who borrows someone's drill is not theirs to do.
 */
export function canDecideRequest(actor: Actor, loan: LoanRef): Decision {
  if (loan.lenderId !== actor.userId) return deny("not the lender");
  if (loan.status !== "requested") return deny(`request is already ${loan.status}`);
  return ALLOW;
}

/** The borrower may withdraw a request, but only while it is still pending. */
export function canCancelRequest(actor: Actor, loan: LoanRef): Decision {
  if (loan.borrowerId !== actor.userId) return deny("not the borrower");
  if (loan.status !== "requested") return deny(`request is already ${loan.status}`);
  return ALLOW;
}

/** Either side of an approved loan can confirm the tool came back. */
export function canMarkReturned(actor: Actor, loan: LoanRef): Decision {
  if (loan.status !== "approved") return deny(`loan is ${loan.status}, not approved`);
  const isParticipant =
    loan.lenderId === actor.userId || loan.borrowerId === actor.userId;
  if (!isParticipant) return deny("not part of this loan");
  return ALLOW;
}

/** Full loan rows carry both names and the dates, so only the two sides and admins see them. */
export function canViewLoan(actor: Actor, loan: LoanRef): Decision {
  if (isAdmin(actor)) return ALLOW;
  if (loan.lenderId === actor.userId || loan.borrowerId === actor.userId) {
    return ALLOW;
  }
  return deny("not part of this loan");
}

/* -------------------------------------------------------------------------- */
/* Admin only                                                                 */
/* -------------------------------------------------------------------------- */

export function canViewAllLoans(actor: Actor): Decision {
  return isAdmin(actor) ? ALLOW : deny("admins only");
}

export function canSetTrustedLender(actor: Actor): Decision {
  return isAdmin(actor) ? ALLOW : deny("admins only");
}

/** Nobody can hand out roles from inside the app. Roles come from the backend config. */
export function canChangeRole(): Decision {
  return deny("roles are set through deployment configuration, not the app");
}

/* -------------------------------------------------------------------------- */
/* Loan state machine                                                         */
/* -------------------------------------------------------------------------- */

const TRANSITIONS: Record<LoanStatus, ReadonlyArray<LoanStatus>> = {
  requested: ["approved", "declined", "cancelled"],
  approved: ["returned"],
  declined: [],
  cancelled: [],
  returned: [],
};

/**
 * Guards the one place a stale client or a retried webhook could do damage: by
 * pushing a loan into a status it should not reach. Terminal statuses accept
 * nothing, so a replayed "decline" after a return changes nothing.
 */
export function canTransition(from: LoanStatus, to: LoanStatus): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export function nextStatuses(from: LoanStatus): ReadonlyArray<LoanStatus> {
  return TRANSITIONS[from] ?? [];
}
