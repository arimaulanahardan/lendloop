import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { loanEventValidator } from "./schema";
import {
  IDEMPOTENCY_HEADER,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  sign,
} from "./lib/hmac";

/**
 * The outbound half of the integration: telling n8n that a request was made or
 * that its status changed.
 *
 * This runs as a scheduled action rather than inside the mutation. A mutation
 * in Convex cannot make network calls, and it should not have to: if n8n is
 * down, saving the borrow request still has to succeed. The action runs after
 * the transaction commits, and it retries on its own.
 */

/** First send plus three retries, backing off so a short outage heals itself. */
const BACKOFF_MS = [0, 5_000, 30_000, 120_000] as const;
const MAX_ATTEMPTS = BACKOFF_MS.length;
const REQUEST_TIMEOUT_MS = 10_000;

export const sendLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    event: loanEventValidator,
    attempt: v.number(),
  },
  handler: async (ctx, args) => {
    const url = process.env.N8N_LOAN_EVENT_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;

    // Not configured is a normal state, not a failure. The app works without
    // n8n; it just does not send notifications. Said once per event, not retried.
    if (
      url === undefined ||
      url.length === 0 ||
      secret === undefined ||
      secret.length === 0
    ) {
      await ctx.runMutation(internal.automation.logEvent, {
        loanId: args.loanId,
        kind: "request_notification",
        status: "failed",
        source: "app",
        attempt: args.attempt,
        message:
          "Skipped: set N8N_LOAN_EVENT_WEBHOOK_URL and LENDLOOP_WEBHOOK_SECRET on the Convex deployment",
      });
      return null;
    }

    const payload = await ctx.runQuery(internal.automation.loanEventPayload, {
      loanId: args.loanId,
      event: args.event,
    });

    // The loan is gone, so there is nothing to tell anyone about.
    if (payload === null) return null;

    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000);

    let path = "/";
    try {
      path = new URL(url).pathname;
    } catch {
      await ctx.runMutation(internal.automation.logEvent, {
        loanId: args.loanId,
        kind: "request_notification",
        status: "failed",
        source: "app",
        attempt: args.attempt,
        message: "N8N_LOAN_EVENT_WEBHOOK_URL is not a valid URL",
      });
      return null;
    }

    const signature = await sign(secret, {
      timestamp,
      method: "POST",
      path,
      body,
    });

    const failure = await post(url, body, {
      signature,
      timestamp,
      // The same event retried carries the same key, so n8n can drop the
      // duplicate instead of sending a second message.
      idempotencyKey: payload.eventId,
    });

    if (failure === null) {
      await ctx.runMutation(internal.automation.logEvent, {
        loanId: args.loanId,
        kind: "request_notification",
        status: "delivered",
        source: "app",
        attempt: args.attempt,
        message: `Sent ${args.event} to n8n`,
      });
      return null;
    }

    const nextAttempt = args.attempt + 1;
    const giveUp = nextAttempt > MAX_ATTEMPTS;

    await ctx.runMutation(internal.automation.logEvent, {
      loanId: args.loanId,
      kind: "request_notification",
      status: giveUp ? "failed" : "pending",
      source: "app",
      attempt: args.attempt,
      message: giveUp
        ? `Gave up after ${MAX_ATTEMPTS} attempts: ${failure}`
        : `Attempt ${args.attempt} failed (${failure}), retrying`,
    });

    if (!giveUp) {
      const delay = BACKOFF_MS[nextAttempt - 1] ?? 120_000;
      await ctx.scheduler.runAfter(delay, internal.notifications.sendLoanEvent, {
        loanId: args.loanId,
        event: args.event,
        attempt: nextAttempt,
      });
    }

    return null;
  },
});

/**
 * Posts the signed payload. Returns null when it worked, or a short reason
 * when it did not, so the caller decides about retrying in one place.
 */
async function post(
  url: string,
  body: string,
  headers: { signature: string; timestamp: number; idempotencyKey: string },
): Promise<string | null> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SIGNATURE_HEADER]: headers.signature,
        [TIMESTAMP_HEADER]: String(headers.timestamp),
        [IDEMPOTENCY_HEADER]: headers.idempotencyKey,
      },
      body,
      // Without this, a hung n8n would hold the action open for minutes.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) return `HTTP ${response.status}`;
    return null;
  } catch (error) {
    return error instanceof Error ? error.name : "network error";
  }
}
