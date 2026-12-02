/**
 * Shared request signing for every call between Convex and n8n.
 *
 * Both directions use the same scheme, so there is one thing to reason about:
 *
 *   x-lendloop-timestamp: 1764633600          (unix seconds)
 *   x-lendloop-signature: v1=<hex hmac sha256>
 *
 * The signed string covers the timestamp, the HTTP method, the path and the
 * exact raw body. Signing the timestamp stops an old capture being replayed,
 * and signing the method and path stops a signature for one endpoint being
 * reused on another.
 *
 * The secret itself never appears here. It is read from the environment by the
 * caller (process.env.LENDLOOP_WEBHOOK_SECRET in Convex, a credential in n8n).
 *
 * Everything below is pure and runs on Web Crypto, so it works unchanged in the
 * Convex runtime, in Node and in tests.
 */

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const IDEMPOTENCY_HEADER = "x-lendloop-idempotency-key";

/** How far apart the two clocks may be before we reject the request. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

export type SignatureInput = {
  /** Unix seconds. */
  timestamp: number;
  /** Upper case HTTP method, for example "POST". */
  method: string;
  /** Path only, no host and no query string, for example "/api/overdue-loans". */
  path: string;
  /** The raw request body exactly as it goes over the wire. "" for GET. */
  body: string;
};

export type VerifyInput = SignatureInput & {
  secret: string;
  /** The value of the x-lendloop-signature header, or null if it was missing. */
  signatureHeader: string | null;
  /** Unix seconds for "now". Passed in so tests do not depend on the clock. */
  now: number;
  toleranceSeconds?: number;
};

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: VerifyFailure };

export type VerifyFailure =
  | "missing_secret"
  | "missing_signature"
  | "malformed_signature"
  | "stale_timestamp"
  | "bad_signature";

/**
 * The exact bytes that get signed. Fields are joined with a character that
 * cannot appear in a method or a path, so two different inputs can never
 * produce the same string to sign.
 */
export function canonicalString(input: SignatureInput): string {
  return [
    "v1",
    String(input.timestamp),
    input.method.toUpperCase(),
    input.path,
    input.body,
  ].join("\n");
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0) return null;
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Produces the full header value, ready to send as x-lendloop-signature. */
export async function sign(
  secret: string,
  input: SignatureInput,
): Promise<string> {
  const key = await hmacKey(secret);
  const data = new TextEncoder().encode(canonicalString(input));
  const mac = await crypto.subtle.sign("HMAC", key, data);
  return `v1=${toHex(mac)}`;
}

/**
 * Checks a signature header against the request it claims to cover.
 *
 * The comparison is done by crypto.subtle.verify rather than by comparing
 * strings, so it does not leak how much of the signature was correct through
 * how long the check took.
 */
export async function verify(input: VerifyInput): Promise<VerifyResult> {
  if (input.secret.length === 0) {
    return { ok: false, reason: "missing_secret" };
  }
  if (input.signatureHeader === null || input.signatureHeader.length === 0) {
    return { ok: false, reason: "missing_signature" };
  }
  if (!Number.isFinite(input.timestamp)) {
    return { ok: false, reason: "malformed_signature" };
  }

  const prefix = "v1=";
  if (!input.signatureHeader.startsWith(prefix)) {
    return { ok: false, reason: "malformed_signature" };
  }
  const provided = fromHex(input.signatureHeader.slice(prefix.length));
  if (provided === null) {
    return { ok: false, reason: "malformed_signature" };
  }

  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (Math.abs(input.now - input.timestamp) > tolerance) {
    return { ok: false, reason: "stale_timestamp" };
  }

  const key = await hmacKey(input.secret);
  const data = new TextEncoder().encode(canonicalString(input));
  const matches = await crypto.subtle.verify(
    "HMAC",
    key,
    provided as unknown as ArrayBufferView<ArrayBuffer>,
    data,
  );

  return matches ? { ok: true } : { ok: false, reason: "bad_signature" };
}

/**
 * Parses the timestamp header. Returns NaN when it is missing or not a whole
 * number of seconds, and verify() refuses to go any further on a NaN.
 *
 * The digits check is there because Number("") is 0 and Number(" 12 ") is 12.
 * An empty header would otherwise parse as the first second of 1970, which the
 * staleness window would reject anyway, but "rejected for the right reason" is
 * worth more than "rejected by luck".
 */
export function parseTimestampHeader(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) return Number.NaN;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : Number.NaN;
}

/** Maps a verification failure onto the HTTP status we answer with. */
export function statusForFailure(reason: VerifyFailure): number {
  switch (reason) {
    case "missing_secret":
      // Our own misconfiguration, not the caller's fault.
      return 500;
    case "stale_timestamp":
      return 408;
    default:
      return 401;
  }
}
