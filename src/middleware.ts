import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

/**
 * Keeps the signed-in pages off limits to visitors who are not signed in.
 *
 * This is a convenience, not the security boundary. Every Convex function
 * checks the caller itself, so bypassing the middleware gains nothing: the
 * queries behind these pages would still refuse. See convex/lib/policy.ts.
 */
const needsSignIn = createRouteMatcher(["/board(.*)", "/admin(.*)"]);

export default clerkMiddleware(async (auth, request) => {
  if (needsSignIn(request)) {
    await auth.protect();
  }
});

export const config = {
  matcher: ["/((?!.+\.[\w]+$|_next).*)", "/", "/(api|trpc)(.*)"],
};
