import { ConvexError } from "convex/values";

/**
 * Turns whatever a mutation threw into one sentence a neighbour can act on.
 *
 * The backend throws ConvexError with a code and a message for the cases it
 * expects: not allowed, not found, bad input. Anything else is a bug on our
 * side, and the person gets a plain apology rather than a stack trace, because
 * an unexpected error message can carry internals we would rather not show.
 */
export function readableError(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof (data as { message: unknown }).message === "string"
    ) {
      return (data as { message: string }).message;
    }
  }
  return "Something went wrong. Please try again.";
}

/** True when the backend refused because the caller is not signed in. */
export function isUnauthenticated(error: unknown): boolean {
  return (
    error instanceof ConvexError &&
    typeof error.data === "object" &&
    error.data !== null &&
    "code" in error.data &&
    (error.data as { code: unknown }).code === "unauthenticated"
  );
}
