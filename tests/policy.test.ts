import { describe, expect, it } from "vitest";
import {
  canCancelRequest,
  canChangeRole,
  canCreateTool,
  canDecideRequest,
  canMarkReturned,
  canRemoveTool,
  canRequestLoan,
  canSetTrustedLender,
  canTransition,
  canUpdateTool,
  canViewAllLoans,
  canViewLoan,
  isAdmin,
  nextStatuses,
} from "../convex/lib/policy";
import type { Actor, LoanStatus } from "../convex/lib/policy";

const owner: Actor = { userId: "user_owner", role: "user" };
const borrower: Actor = { userId: "user_borrower", role: "user" };
const stranger: Actor = { userId: "user_stranger", role: "user" };
const admin: Actor = { userId: "user_admin", role: "admin" };

const availableTool = { ownerId: owner.userId, status: "available" } as const;
const loanedTool = { ownerId: owner.userId, status: "on_loan" } as const;
const removedTool = { ownerId: owner.userId, status: "removed" } as const;

const pendingLoan = {
  lenderId: owner.userId,
  borrowerId: borrower.userId,
  status: "requested",
} as const;

const liveLoan = { ...pendingLoan, status: "approved" } as const;

describe("listings", () => {
  it("lets any signed-in person list a tool", () => {
    expect(canCreateTool(owner).allowed).toBe(true);
    expect(canCreateTool({ userId: "", role: "user" }).allowed).toBe(false);
  });

  it("lets only the owner edit a listing, not even an admin", () => {
    expect(canUpdateTool(owner, availableTool).allowed).toBe(true);
    expect(canUpdateTool(stranger, availableTool).allowed).toBe(false);
    expect(canUpdateTool(admin, availableTool).allowed).toBe(false);
  });

  it("lets the owner or an admin take a listing down, but nobody else", () => {
    expect(canRemoveTool(owner, availableTool).allowed).toBe(true);
    expect(canRemoveTool(admin, availableTool).allowed).toBe(true);
    expect(canRemoveTool(stranger, availableTool).allowed).toBe(false);
  });

  it("will not remove a listing twice", () => {
    expect(canRemoveTool(admin, removedTool).allowed).toBe(false);
    expect(canRemoveTool(owner, removedTool).allowed).toBe(false);
  });
});

describe("borrowing", () => {
  it("stops people borrowing their own tool", () => {
    const decision = canRequestLoan(owner, availableTool);
    expect(decision.allowed).toBe(false);
    expect(decision.allowed === false && decision.reason).toContain("own tool");
  });

  it("lets a neighbour ask for an available tool", () => {
    expect(canRequestLoan(borrower, availableTool).allowed).toBe(true);
  });

  it("will not take a request for a tool that is out or gone", () => {
    expect(canRequestLoan(borrower, loanedTool).allowed).toBe(false);
    expect(canRequestLoan(borrower, removedTool).allowed).toBe(false);
  });

  it("lets only the lender approve or decline, admins included", () => {
    expect(canDecideRequest(owner, pendingLoan).allowed).toBe(true);
    expect(canDecideRequest(borrower, pendingLoan).allowed).toBe(false);
    expect(canDecideRequest(stranger, pendingLoan).allowed).toBe(false);
    // An admin can see every loan and pull a listing, but whose drill goes
    // where is the lender's call.
    expect(canDecideRequest(admin, pendingLoan).allowed).toBe(false);
  });

  it("will not decide a request twice", () => {
    for (const status of ["approved", "declined", "cancelled", "returned"] as const) {
      expect(canDecideRequest(owner, { ...pendingLoan, status }).allowed).toBe(
        false,
      );
    }
  });

  it("lets the borrower withdraw only while the request is pending", () => {
    expect(canCancelRequest(borrower, pendingLoan).allowed).toBe(true);
    expect(canCancelRequest(borrower, liveLoan).allowed).toBe(false);
    expect(canCancelRequest(owner, pendingLoan).allowed).toBe(false);
  });

  it("lets either side of a live loan mark it returned, and nobody else", () => {
    expect(canMarkReturned(owner, liveLoan).allowed).toBe(true);
    expect(canMarkReturned(borrower, liveLoan).allowed).toBe(true);
    expect(canMarkReturned(stranger, liveLoan).allowed).toBe(false);
    expect(canMarkReturned(admin, liveLoan).allowed).toBe(false);
  });

  it("will not return a loan that is not running", () => {
    expect(canMarkReturned(owner, pendingLoan).allowed).toBe(false);
    expect(
      canMarkReturned(owner, { ...liveLoan, status: "returned" }).allowed,
    ).toBe(false);
  });

  it("keeps loan details to the two sides and admins", () => {
    expect(canViewLoan(owner, liveLoan).allowed).toBe(true);
    expect(canViewLoan(borrower, liveLoan).allowed).toBe(true);
    expect(canViewLoan(admin, liveLoan).allowed).toBe(true);
    expect(canViewLoan(stranger, liveLoan).allowed).toBe(false);
  });
});

describe("admin powers", () => {
  it("knows an admin from a user", () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(owner)).toBe(false);
  });

  it("keeps the whole-board views to admins", () => {
    expect(canViewAllLoans(admin).allowed).toBe(true);
    expect(canViewAllLoans(owner).allowed).toBe(false);
    expect(canSetTrustedLender(admin).allowed).toBe(true);
    expect(canSetTrustedLender(borrower).allowed).toBe(false);
  });

  it("lets nobody hand out roles from inside the app", () => {
    // Roles come from deployment configuration. If this ever returns allowed,
    // an admin could promote themselves a second admin from the browser.
    expect(canChangeRole().allowed).toBe(false);
  });
});

describe("loan state machine", () => {
  it("allows only the moves that make sense", () => {
    expect(canTransition("requested", "approved")).toBe(true);
    expect(canTransition("requested", "declined")).toBe(true);
    expect(canTransition("requested", "cancelled")).toBe(true);
    expect(canTransition("approved", "returned")).toBe(true);

    expect(canTransition("approved", "declined")).toBe(false);
    expect(canTransition("returned", "approved")).toBe(false);
    expect(canTransition("declined", "approved")).toBe(false);
  });

  it("treats declined, cancelled and returned as final", () => {
    for (const status of ["declined", "cancelled", "returned"] as const) {
      expect(nextStatuses(status)).toEqual([]);
    }
  });

  it("lets no status move to itself, so a replayed webhook changes nothing", () => {
    const statuses: LoanStatus[] = [
      "requested",
      "approved",
      "declined",
      "cancelled",
      "returned",
    ];
    for (const status of statuses) {
      expect(canTransition(status, status)).toBe(false);
    }
  });
});
