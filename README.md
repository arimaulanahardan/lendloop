# LendLoop

A tool lending board for one neighbourhood. Neighbours list the tools they are happy to share, ask to borrow each other's for a set range of dates, and give them back. Two n8n workflows send a message whenever a request changes, and chase overdue loans once a day.

Built with Next.js (App Router), TypeScript, Clerk, Convex and self-hosted n8n.

## Contents

1. [What it does](#what-it-does)
2. [Run it](#run-it)
3. [Environment variables](#environment-variables)
4. [Architecture](#architecture)
5. [Security decisions](#security-decisions)
6. [Data minimisation](#data-minimisation)
7. [Integration reliability](#integration-reliability)
8. [Checks](#checks)
9. [What I would change for production](#what-i-would-change-for-production)

## What it does

**Visitors who are not signed in** see a tagline, a read-only list of available tools (name and category only), a category filter, and a "Sign in to lend or borrow" button.

**Signed-in neighbours** can:

- list a tool with a name, category, condition and description
- ask to borrow a tool for a date range
- approve or decline requests on their own tools
- withdraw a request of their own while it is still waiting
- mark a loan returned (either side can)
- open the automation activity on any of their loans

Views: Browse (with category filter), My listings, My requests, Incoming requests.

**Admins** can remove any listing, see every loan, see the automation log, and mark a lender as a Trusted Lender. Admins cannot approve or decline someone else's requests: deciding who borrows a neighbour's drill is the lender's call.

## Run it

You need Node 20 or newer, Docker, a free Clerk account and a free Convex account.

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Clerk

1. Create an application at https://dashboard.clerk.com.
2. Copy the publishable key and secret key from **Configure > API keys** into `.env.local`.
3. Go to **Configure > JWT templates**, choose **New template > Convex**, and keep the name `convex`. Copy its **Issuer** URL. The template includes the `name` and `email` claims the backend reads.

### 3. Convex

```bash
npx convex dev
```

On first run this asks you to log in, creates a dev deployment, writes `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL` into `.env.local`, regenerates `convex/_generated` with full types, and pushes the functions. Leave it running.

In a second terminal, set the deployment variables:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app-12.clerk.accounts.dev
npx convex env set LENDLOOP_ADMIN_EMAILS you@example.com
npx convex env set LENDLOOP_WEBHOOK_SECRET "$(openssl rand -hex 32)"
npx convex env get LENDLOOP_WEBHOOK_SECRET   # copy this for n8n/.env
```

### 4. The app

```bash
npm run dev
```

Open http://localhost:3000. Sign in, list a tool, then sign in as a second account in a private window and ask to borrow it.

### 5. n8n

```bash
cd n8n
cp .env.example .env
# Fill in N8N_ENCRYPTION_KEY, CONVEX_HTTP_URL and LENDLOOP_WEBHOOK_SECRET.
# CONVEX_HTTP_URL is your .convex.cloud URL with .convex.site instead.
docker compose up -d
```

Open http://localhost:5678 and create the local owner account. Then:

1. **Import** the three files in `n8n/workflows` (Workflows > Import from file).
2. Open **daily overdue reminders** and **request notification**, go to **Workflow settings > Error workflow**, and pick **LendLoop: error handler**.
3. **Activate** all three. The duplicate check in the request workflow only persists for active workflows.
4. Tell Convex where to send loan events. Convex runs in the cloud, so it cannot reach `localhost`. Expose n8n with a tunnel (for example `cloudflared tunnel --url http://localhost:5678`), set `WEBHOOK_URL` in `n8n/.env` to the tunnel address, restart n8n, and run:

```bash
npx convex env set N8N_LOAN_EVENT_WEBHOOK_URL https://your-tunnel.example/webhook/lendloop-loan-event
```

Use the production URL (`/webhook/...`), not the test URL (`/webhook-test/...`). The signature covers the path, so the two are not interchangeable.

The two "Send ... (swap for Slack or email)" nodes are placeholders. Replace each with a Slack, email or Telegram node and add the credential in n8n. Credentials stay inside n8n and never appear in the exported JSON.

To see the daily job without waiting until 09:00, make a loan overdue (approve one, then edit its `endDate` to yesterday in the Convex dashboard) and click **Execute workflow**.

## Environment variables

| Name | Lives in | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex client URL. Written by `npx convex dev`. |
| `CONVEX_DEPLOYMENT` | `.env.local` | Which deployment the CLI targets. Written by `npx convex dev`. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk publishable key. Public by design. |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk secret key. Server only. |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Which Clerk instance may sign tokens Convex accepts. |
| `LENDLOOP_WEBHOOK_SECRET` | Convex and `n8n/.env` | Shared HMAC secret. Must match on both sides. |
| `N8N_LOAN_EVENT_WEBHOOK_URL` | Convex | Where loan events are posted. Unset means "do not send", not an error. |
| `LENDLOOP_ADMIN_EMAILS` | Convex | Comma separated emails that get the admin role. |
| `LENDLOOP_ADMIN_CLERK_IDS` | Convex | Optional. Comma separated Clerk user ids that get the admin role. |
| `N8N_ENCRYPTION_KEY` | `n8n/.env` | Encrypts credentials stored in n8n. Set once, keep it. |
| `CONVEX_HTTP_URL` | `n8n/.env` | The `.convex.site` URL the workflows call. |
| `WEBHOOK_URL` | `n8n/.env` | The public address n8n uses for webhook URLs. |

Only `.env.example` and `n8n/.env.example` are committed. `.gitignore` covers `.env*.local`, `n8n/.env` and `n8n/data/`.

## Architecture

![LendLoop architecture: every path into the data passes through one authorization choke point in Convex, and every hop to n8n is HMAC signed](docs/architecture.svg)

Every path into the data goes through one choke point, `convex/lib/policy.ts`, and every hop between Convex and n8n is signed both ways. The same thing in text:

```
 Browser (Next.js)                  Convex                               n8n (Docker)
 ─────────────────                  ──────                               ────────────
 public board ───────────────────▶ tools.listPublic   (no auth, 2 fields)
 signed-in pages ── Clerk JWT ───▶ tools / loans / admin
                                     │  every call: requireActor()
                                     │  then a rule from lib/policy.ts
                                     │
                                     │ loan created or status changed
                                     ▼
                                   scheduler ─▶ notifications.sendLoanEvent
                                                 signed POST, retried ───▶ 01 request notification
                                                                             verify, dedupe, notify
                                   http.ts
                                   GET  /api/overdue-loans  ◀── signed ───── 02 daily overdue reminders
                                   POST /api/automation/                      fetch, remind,
                                        reminder-result     ◀── signed ───── write back
                                   POST /api/automation/error ◀─ signed ──── 03 error handler
```

### Where things are

```
convex/
  schema.ts            tables and indexes
  lib/policy.ts        every authorization rule, pure and unit tested
  lib/hmac.ts          request signing shared by both directions, pure and tested
  lib/dates.ts         whole-day dates, range validation, overdue maths
  lib/redact.ts        what may leave the backend, built field by field
  lib/content.ts       categories, conditions and text limits shared with the form
  lib/views.ts         the exact shapes each query returns
  model/auth.ts        Clerk identity to user row, role assignment, refusals
  tools.ts             listings
  loans.ts             borrowing, deciding, returning, activity
  admin.ts             admin views and Trusted Lender
  notifications.ts     outbound webhook with retries
  automation.ts        internal functions behind the HTTP endpoints, idempotency
  http.ts              the three signed HTTP endpoints
src/
  app/                 pages: / (public), /board/*, /admin
  components/          small UI pieces
  lib/queries.ts       every Convex call the UI makes, typed
  middleware.ts        Clerk route protection (convenience, not the boundary)
n8n/
  docker-compose.yml
  workflows/*.json     the three exported workflows
tests/                 policy, hmac, dates, and an n8n to Convex contract test
```

### Data model

- **users**: Clerk subject, display name, role, Trusted Lender flag. Created on first sign in.
- **tools**: owner, name, category, condition, description, status (`available`, `on_loan`, `removed`). Removed listings are kept, so loan history still makes sense.
- **loans**: tool, lender, borrower, start and end date as `YYYY-MM-DD`, status, reminder count and last reminder date.
- **automationEvents**: what the automation did per loan. This is both the audit trail and the "activity" shown on each loan.
- **processedWebhooks**: idempotency keys already handled.

Loan status moves only along `requested > approved > returned`, or from `requested` to `declined` or `cancelled`. The allowed moves are a table in `lib/policy.ts`, and terminal statuses accept nothing, so a replayed request cannot reopen a finished loan.

Dates are whole days in UTC, stored as strings. A loan from 3 to 5 March means the same thing in every timezone, and an hour of clock difference cannot turn a loan overdue.

## Security decisions

**Access control lives in Convex, not in the UI.** Every public query and mutation starts with `requireActor()`, loads the rows it is about to touch, and passes them to a rule in `convex/lib/policy.ts`. The rules are pure functions in one file, so they are easy to review and are unit tested. The UI uses the same idea to decide which buttons to show, but a hidden button is not a control: a crafted call from the browser console goes through the same check and is refused. Middleware protects `/board` and `/admin` as a convenience only.

**Least privilege, written down.** Owners edit and remove their own listings. Only the lender approves or declines. Only the borrower withdraws a pending request. Either side marks a loan returned. Admins can remove any listing, see every loan, and set Trusted Lender, and nothing more. The tests check each of these, including the ones admins are refused.

**Roles cannot be self-assigned.** `users.sync` takes no arguments. The display name comes from the verified Clerk token, and the role from `LENDLOOP_ADMIN_EMAILS` or `LENDLOOP_ADMIN_CLERK_IDS` on the Convex deployment. There is no function anywhere that changes a role, and a test asserts that.

**Every server-to-server call is signed.** Both directions use HMAC SHA-256 over `v1`, the timestamp, the method, the path and the exact raw body (`convex/lib/hmac.ts`):

- the timestamp is signed and must be within 5 minutes, so a captured request cannot be replayed later
- method and path are signed, so a signature for one endpoint cannot be reused on another
- verification uses `crypto.subtle.verify` in Convex and `crypto.timingSafeEqual` in n8n, so timing does not leak how much of a forged signature was right
- a missing secret on our side answers 500, not 401, so misconfiguration is not mistaken for an attack

**Secrets stay out of code and out of the exported JSON.** Convex reads them from deployment variables. n8n reads them from the container environment through `$env`, so the workflow files contain no secret and no credential. A test fails if one ever appears.

**Input is validated in the backend.** Names and descriptions are trimmed and length capped. Categories and conditions must come from fixed lists. Date ranges are checked for real dates, order, a start not in the past, and a 60 day maximum. Every list query is capped at 200 rows. React escapes all output and nothing uses `dangerouslySetInnerHTML`.

**Errors are specific for the user and vague for everyone else.** Expected refusals throw `ConvexError` with a code and a short message the UI shows. Anything unexpected shows a generic apology rather than internals.

## Data minimisation

- **The public board returns two fields.** `tools.listPublic` builds `{ id, name, category }` field by field (`lib/redact.ts`) instead of deleting fields from a row. A column added later cannot leak through it by accident.
- **Neighbours see each other by display name only.** Email addresses never leave the backend. If Clerk has no name, the part before the `@` is used, never the whole address.
- **Loan details are for the two sides and admins.** Activity on a loan follows the same rule as the loan.
- **n8n gets ids, display names, dates and statuses.** No emails, no descriptions, no free text a neighbour wrote. If the n8n instance or its execution log were exposed, nobody's contact details would go with it.
- **Reminders go to a channel, not to a person's inbox.** Because n8n holds no contact details, the reminder workflow posts to one coordination channel, and the reminder also shows on the loan in the app. Emailing the borrower directly would need a consented contact field; see the production notes.
- **Executions are pruned.** The compose file keeps n8n execution data for 7 days.
- **Clerk keeps the profile.** Convex stores the Clerk subject, a display name and app data. Nothing else from the identity is copied.

## Integration reliability

**Outbound (Convex to n8n).** A mutation never calls n8n directly. It schedules `notifications.sendLoanEvent`, which runs after the transaction commits. If n8n is down the borrow request is still saved. The action has a 10 second timeout and retries with backoff (now, 5 s, 30 s, 2 min), logging each attempt to `automationEvents`. If the webhook URL or secret is not set, it logs "skipped" once instead of retrying something that cannot work.

**Idempotency, outbound.** Each event carries `eventId` = `<loanId>:<event>`, sent as `x-lendloop-idempotency-key`. A loan reaches each status at most once, so the key is stable across retries. The request workflow remembers keys for 7 days and drops duplicates before the notification step.

**Idempotency, inbound.** Every write from n8n must send an idempotency key. `automation.ts` claims the key in the same transaction as the write; Convex mutations are serialisable, so two concurrent retries end with exactly one applied. A duplicate answers 200, so n8n stops retrying. The reminder key is `reminder:<loanId>:<day>`, and the overdue endpoint leaves out loans already reminded today, so running the daily job twice sends nothing new.

**Bad input is refused early.** A body that is not JSON, a missing field, or a loan id that is not a real id answers 400 before anything is written, so n8n does not retry something that will never work.

**Retries and errors in n8n.** Every HTTP node retries up to 4 times, 5 seconds apart. Once both main workflows are pointed at the error workflow (step 2 of the n8n setup; n8n stores that link by workflow id, so it cannot ship inside the export), any failed run triggers a signed, idempotent report to `/api/automation/error`. Failures then show in the admin automation log, not only in an n8n execution list nobody is watching.

**Automation activity on each loan.** Every send, retry, reminder and error report is an `automationEvents` row. Loans show theirs under **Activity**, and admins see the latest 50 on the admin page.

## Checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest
npm run check       # all three
```

The tests need no accounts:

- `tests/policy.test.ts`: every access rule, including what admins may not do, and the loan state machine
- `tests/hmac.test.ts`: signing and verifying, tampering, wrong secret, endpoint and method reuse, replay window, malformed headers
- `tests/dates.test.ts`: date validation, overlap, overdue
- `tests/n8n-contract.test.ts`: runs the JavaScript out of the exported workflow files and checks that what n8n signs, Convex accepts, and the other way round. It also checks that retries are on and that the files hold no secrets.

A note on `convex/_generated`: Convex recommends committing it, and it is committed. The version here was generated without a deployment, so `api` is the loosely typed form. Running `npx convex dev` once replaces it with the fully typed form. Until then, `convex/lib/views.ts` and `src/lib/queries.ts` keep the pages fully typed.

## What I would change for production

- **Rate limit** the public query, the borrow request mutation and the three HTTP endpoints (for example with the Convex rate limiter component). Today a signed-in user could send many requests, and an invalid signature still costs a little work.
- **Rotate the HMAC secret without downtime**: accept a current and a previous secret for a short window, and add a key id to the signature header.
- **Direct reminders to the borrower**, with a consented contact field and a per-person preference, instead of one channel.
- **Move the overdue schedule into Convex** with a cron that calls n8n, or keep n8n and add a dead letter view for events that exhausted their retries, with a button to resend.
- **Use a durable store for n8n deduplication** (Postgres or Redis) instead of workflow static data, and run n8n on Postgres in queue mode rather than the default SQLite.
- **Pin the n8n image** to a specific version and update it on purpose.
- **Expire idempotency keys** after 30 days with a scheduled cleanup, so the table does not grow forever.
- **Paginate** the list views with Convex cursors instead of a 200 row cap.
- **Audit admin actions**: who removed which listing and who changed Trusted Lender, shown in the admin log.
- **End-to-end tests** with Playwright against a Convex preview deployment, plus `convex-test` for the mutations themselves.
- **Moderation**: let neighbours report a listing, and let admins see reports.
- **Clerk webhooks** to keep display names in sync when a profile changes, rather than updating on the next sign in.
