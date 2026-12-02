import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOLERANCE_SECONDS,
  canonicalString,
  parseTimestampHeader,
  sign,
  statusForFailure,
  verify,
} from "../convex/lib/hmac";

const SECRET = "test-secret-not-a-real-one";
const NOW = 1_764_633_600;

const REQUEST = {
  timestamp: NOW,
  method: "POST",
  path: "/api/automation/reminder-result",
  body: JSON.stringify({ loanId: "abc123", outcome: "sent" }),
};

async function headerFor(overrides: Partial<typeof REQUEST> = {}) {
  return sign(SECRET, { ...REQUEST, ...overrides });
}

describe("signature verification", () => {
  it("accepts a signature it produced itself", async () => {
    const signatureHeader = await headerFor();

    const result = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });

    expect(result).toEqual({ ok: true });
  });

  it("rejects a body that changed after signing", async () => {
    const signatureHeader = await headerFor();

    const result = await verify({
      ...REQUEST,
      body: JSON.stringify({ loanId: "abc123", outcome: "failed" }),
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a signature made with a different secret", async () => {
    const signatureHeader = await sign("some-other-secret", REQUEST);

    const result = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("will not let a signature for one endpoint be replayed on another", async () => {
    const signatureHeader = await headerFor({ path: "/api/overdue-loans" });

    const result = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("will not let a GET signature be reused on a POST", async () => {
    const signatureHeader = await headerFor({ method: "GET", body: "" });

    const result = await verify({
      ...REQUEST,
      method: "GET",
      body: "",
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });
    expect(result).toEqual({ ok: true });

    const replayed = await verify({
      ...REQUEST,
      method: "POST",
      body: "",
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });
    expect(replayed).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a captured request replayed later", async () => {
    const signatureHeader = await headerFor();

    const result = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader,
      now: NOW + DEFAULT_TOLERANCE_SECONDS + 1,
    });

    expect(result).toEqual({ ok: false, reason: "stale_timestamp" });
  });

  it("allows clock skew in both directions inside the window", async () => {
    const signatureHeader = await headerFor();

    for (const skew of [-DEFAULT_TOLERANCE_SECONDS, DEFAULT_TOLERANCE_SECONDS]) {
      const result = await verify({
        ...REQUEST,
        secret: SECRET,
        signatureHeader,
        now: NOW + skew,
      });
      expect(result).toEqual({ ok: true });
    }
  });

  it("rejects a timestamp that does not match the one that was signed", async () => {
    const signatureHeader = await headerFor({ timestamp: NOW - 60 });

    const result = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("names the reason when the header is missing or malformed", async () => {
    const missing = await verify({
      ...REQUEST,
      secret: SECRET,
      signatureHeader: null,
      now: NOW,
    });
    expect(missing).toEqual({ ok: false, reason: "missing_signature" });

    for (const bad of ["", "v1=", "deadbeef", "v1=xyz", "v1=abc"]) {
      const result = await verify({
        ...REQUEST,
        secret: SECRET,
        signatureHeader: bad,
        now: NOW,
      });
      expect(result.ok).toBe(false);
    }
  });

  it("treats a missing secret as our problem, not the caller's", async () => {
    const result = await verify({
      ...REQUEST,
      secret: "",
      signatureHeader: await headerFor(),
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "missing_secret" });
    expect(statusForFailure("missing_secret")).toBe(500);
    expect(statusForFailure("bad_signature")).toBe(401);
    expect(statusForFailure("stale_timestamp")).toBe(408);
  });
});

describe("the string that gets signed", () => {
  it("cannot be confused by moving a separator into a field", async () => {
    // Without a separator that is illegal inside a path, a crafted path could
    // shift the body into the path slot and produce the same bytes to sign.
    const a = canonicalString({
      timestamp: NOW,
      method: "POST",
      path: "/a",
      body: "b",
    });
    const b = canonicalString({
      timestamp: NOW,
      method: "POST",
      path: "/a\nb",
      body: "",
    });

    expect(a).not.toEqual(b);
  });

  it("normalises the method so case cannot produce two valid signatures", () => {
    expect(
      canonicalString({ timestamp: NOW, method: "post", path: "/x", body: "" }),
    ).toEqual(
      canonicalString({ timestamp: NOW, method: "POST", path: "/x", body: "" }),
    );
  });
});

describe("timestamp header parsing", () => {
  it("rejects anything that is not a whole number of seconds", () => {
    expect(parseTimestampHeader("1764633600")).toBe(1_764_633_600);
    expect(parseTimestampHeader(null)).toBeNaN();
    expect(parseTimestampHeader("")).toBeNaN();
    expect(parseTimestampHeader("not-a-number")).toBeNaN();
    expect(parseTimestampHeader("1764633600.5")).toBeNaN();
  });

  it("refuses to verify when the timestamp header was unusable", async () => {
    const result = await verify({
      ...REQUEST,
      timestamp: parseTimestampHeader(null),
      secret: SECRET,
      signatureHeader: await headerFor(),
      now: NOW,
    });

    expect(result).toEqual({ ok: false, reason: "malformed_signature" });
  });
});
