/**
 * Tells Convex which Clerk instance may sign the tokens it accepts.
 *
 * CLERK_JWT_ISSUER_DOMAIN is set on the Convex deployment, not in this file and
 * not in the Next.js env, so the value never reaches the browser bundle. See
 * the README for where to copy it from in the Clerk dashboard.
 */
const authConfig = {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};

export default authConfig;
