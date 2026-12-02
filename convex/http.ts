import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  IDEMPOTENCY_HEADER,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  parseTimestampHeader,
  statusForFailure,
  verify,
} from "./lib/hmac";

/**
 * The inbound half of the integration. These three endpoints are the only way
 * into LendLoop that is not a signed-in user, so they are also the only place a
 * mistake would be expensive.
 *
 * Every one of them, before touching the database:
 *   1. checks the HMAC signature over the timestamp, method, path and body,
 *   2. rejects a timestamp outside a five minute window, so a captured request
 *      cannot be replayed tomorrow,
 *   3. requires an idempotency key on anything that writes.
 *
 * They are not a second way to read the board. Everything they return is about
 * overdue loans, and it carries display names rather than contact details.
 */

const OVERDUE_PATH = "/api/overdue-loans";
const REMINDER_PATH = "/api/automation/reminder-result";
const ERROR_PATH = "/api/automation/error";

type Checked =
  | { ok: true; body: string; idempotencyKey: string | null }
  | { ok: false; response: Response };

async function checkSignature(
  request: Request,
  path: string,
): Promise<Checked> {
  // Read the body once, as text. The signature covers these exact bytes, so it
  // has to be the same string we later parse.
  const body = request.method === "GET" ? "" : await request.text();

  const secret = process.env.LENDLOOP_WEBHOOK_SECRET ?? "";
  const timestamp = parseTimestampHeader(request.headers.get(TIMESTAMP_HEADER));

  const result = await verify({
    secret,
    signatureHeader: request.headers.get(SIGNATURE_HEADER),
    timestamp,
    method: request.method,
    path,
    body,
    now: Math.floor(Date.now() / 1000),
  });

  if (!result.ok) {
    return {
      ok: false,
      response: problem(statusForFailure(result.reason), result.reason),
    };
  }

  return {
    ok: true,
    body,
    idempotencyKey: request.headers.get(IDEMPOTENCY_HEADER),
  };
}

function problem(status: number, reason: string): Response {
  return new Response(JSON.stringify({ ok: false, error: reason }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function ok(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/* -------------------------------------------------------------------------- */

/** What the daily job reads to find out who to chase. */
const overdueLoans = httpAction(async (ctx, request) => {
  const checked = await checkSignature(request, OVERDUE_PATH);
  if (!checked.ok) return checked.response;

  const result = await ctx.runQuery(internal.automation.overdueLoans, {
    limit: 100,
  });
  return ok(result);
});

/** What the daily job writes back once it has sent a reminder. */
const reminderResult = httpAction(async (ctx, request) => {
  const checked = await checkSignature(request, REMINDER_PATH);
  if (!checked.ok) return checked.response;

  if (checked.idempotencyKey === null || checked.idempotencyKey.length === 0) {
    return problem(400, `missing ${IDEMPOTENCY_HEADER}`);
  }

  const parsed = parseJson(checked.body);
  if (parsed === null) return problem(400, "body is not valid json");

  const rawLoanId = readString(parsed, "loanId");
  const outcome = readString(parsed, "outcome");
  const detail = readString(parsed, "detail") ?? "";

  if (rawLoanId === null) return problem(400, "loanId is required");
  if (outcome !== "sent" && outcome !== "failed") {
    return problem(400, "outcome must be sent or failed");
  }

  const loanId = await ctx.runQuery(internal.automation.normalizeLoanId, {
    raw: rawLoanId,
  });
  if (loanId === null) return problem(400, "loanId is not a loan id");

  const result = await ctx.runMutation(internal.automation.recordReminderResult, {
    idempotencyKey: checked.idempotencyKey,
    loanId,
    outcome,
    detail: detail.slice(0, 500),
  });

  // A duplicate is a success as far as the caller is concerned. Answering 200
  // is what stops n8n retrying forever over something we already handled.
  return ok({ ok: true, ...result });
});

/** Where the n8n error workflow reports a run that failed. */
const errorReport = httpAction(async (ctx, request) => {
  const checked = await checkSignature(request, ERROR_PATH);
  if (!checked.ok) return checked.response;

  if (checked.idempotencyKey === null || checked.idempotencyKey.length === 0) {
    return problem(400, `missing ${IDEMPOTENCY_HEADER}`);
  }

  const parsed = parseJson(checked.body);
  if (parsed === null) return problem(400, "body is not valid json");

  const workflow = readString(parsed, "workflow") ?? "unknown workflow";
  const message = readString(parsed, "message") ?? "no detail given";
  const rawLoanId = readString(parsed, "loanId");

  // An error report about nothing in particular is still worth recording, so a
  // loan id that does not resolve is dropped rather than refused.
  const loanId =
    rawLoanId === null
      ? null
      : await ctx.runQuery(internal.automation.normalizeLoanId, {
          raw: rawLoanId,
        });

  const result = await ctx.runMutation(internal.automation.recordErrorReport, {
    idempotencyKey: checked.idempotencyKey,
    loanId: loanId ?? undefined,
    workflow,
    message,
  });

  return ok({ ok: true, ...result });
});

/* -------------------------------------------------------------------------- */

function parseJson(body: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function readString(
  source: Record<string, unknown>,
  key: string,
): string | null {
  const value = source[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

const http = httpRouter();

http.route({ path: OVERDUE_PATH, method: "GET", handler: overdueLoans });
http.route({ path: REMINDER_PATH, method: "POST", handler: reminderResult });
http.route({ path: ERROR_PATH, method: "POST", handler: errorReport });

export default http;
