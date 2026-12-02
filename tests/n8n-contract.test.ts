import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { sign, verify } from "../convex/lib/hmac";

/**
 * The contract between the two halves of the integration.
 *
 * These tests run the JavaScript straight out of the exported n8n workflow
 * files, with n8n's globals stubbed, and check it against convex/lib/hmac.ts.
 * If someone edits a Code node in n8n, re-exports, and breaks the signing
 * scheme, this fails here instead of at nine in the morning in production.
 */

const WORKFLOW_DIR = join(__dirname, "..", "n8n", "workflows");
const SECRET = "contract-test-secret";
const CONVEX_HTTP_URL = "https://example-123.convex.site";

type N8nNode = {
  name: string;
  type: string;
  parameters: Record<string, unknown>;
};

type Workflow = { name: string; nodes: N8nNode[]; settings: object };

function loadWorkflow(file: string): Workflow {
  return JSON.parse(readFileSync(join(WORKFLOW_DIR, file), "utf8")) as Workflow;
}

function codeOf(workflow: Workflow, nodeName: string): string {
  const node = workflow.nodes.find((candidate) => candidate.name === nodeName);
  if (node === undefined) throw new Error(`No node called ${nodeName}`);
  return node.parameters.jsCode as string;
}

type Item = { json: Record<string, unknown>; binary?: Record<string, { data: string }> };

/** Runs one Code node body the way n8n does: top-level return, n8n globals. */
function runCodeNode(
  code: string,
  items: Item[],
  staticData: Record<string, unknown> = {},
): Item[] {
  const nodeRequire = createRequire(__filename);
  const env = { LENDLOOP_WEBHOOK_SECRET: SECRET, CONVEX_HTTP_URL };
  const input = { first: () => items[0], all: () => items };
  const run = new Function(
    "require",
    "$env",
    "$input",
    "$getWorkflowStaticData",
    code,
  ) as (...args: unknown[]) => Item[];
  return run(nodeRequire, env, input, () => staticData);
}

const NOW = () => Math.floor(Date.now() / 1000);

describe("n8n to Convex: what n8n signs, Convex accepts", () => {
  it("signs the overdue-loans GET the way the Convex endpoint checks it", async () => {
    const workflow = loadWorkflow("02-daily-overdue-reminders.json");
    const [out] = runCodeNode(codeOf(workflow, "Sign request"), [{ json: {} }]);
    const signed = out!.json as { url: string; timestamp: string; signature: string };

    expect(signed.url).toBe(`${CONVEX_HTTP_URL}/api/overdue-loans`);

    const result = await verify({
      secret: SECRET,
      signatureHeader: signed.signature,
      timestamp: Number(signed.timestamp),
      method: "GET",
      path: "/api/overdue-loans",
      body: "",
      now: NOW(),
    });
    expect(result).toEqual({ ok: true });
  });

  it("signs each reminder write-back with a key that is stable for the day", async () => {
    const workflow = loadWorkflow("02-daily-overdue-reminders.json");
    const loan = {
      loanId: "loan_abc",
      toolName: "Hedge trimmer",
      daysOverdue: 2,
      endDate: "2026-11-30",
      asOf: "2026-12-02",
    };

    const first = runCodeNode(codeOf(workflow, "Sign write-back"), [{ json: loan }]);
    const again = runCodeNode(codeOf(workflow, "Sign write-back"), [{ json: loan }]);
    const signed = first[0]!.json as {
      body: string;
      timestamp: string;
      signature: string;
      idempotencyKey: string;
    };

    // A rerun of the same day must carry the same key, or the write-back
    // would not be idempotent.
    expect(signed.idempotencyKey).toBe("reminder:loan_abc:2026-12-02");
    expect(again[0]!.json.idempotencyKey).toBe(signed.idempotencyKey);
    expect(JSON.parse(signed.body)).toMatchObject({ loanId: "loan_abc", outcome: "sent" });

    const result = await verify({
      secret: SECRET,
      signatureHeader: signed.signature,
      timestamp: Number(signed.timestamp),
      method: "POST",
      path: "/api/automation/reminder-result",
      body: signed.body,
      now: NOW(),
    });
    expect(result).toEqual({ ok: true });
  });

  it("signs error reports, keyed by the failed execution", async () => {
    const workflow = loadWorkflow("03-error-handler.json");
    const [out] = runCodeNode(codeOf(workflow, "Sign error report"), [
      {
        json: {
          execution: {
            id: "981",
            lastNodeExecuted: "Fetch overdue loans",
            error: { message: "ECONNREFUSED" },
          },
          workflow: { id: "wf_2", name: "LendLoop: daily overdue reminders" },
        },
      },
    ]);
    const signed = out!.json as {
      body: string;
      timestamp: string;
      signature: string;
      idempotencyKey: string;
    };

    expect(signed.idempotencyKey).toBe("error:wf_2:981");

    const result = await verify({
      secret: SECRET,
      signatureHeader: signed.signature,
      timestamp: Number(signed.timestamp),
      method: "POST",
      path: "/api/automation/error",
      body: signed.body,
      now: NOW(),
    });
    expect(result).toEqual({ ok: true });
  });
});

describe("Convex to n8n: what Convex signs, n8n accepts", () => {
  const workflow = loadWorkflow("01-request-notification.json");
  const verifyCode = codeOf(workflow, "Verify signature and dedupe");
  const path = "/webhook/lendloop-loan-event";
  const event = {
    eventId: "loan_1:loan.requested",
    event: "loan.requested",
    loanId: "loan_1",
    toolName: "Ladder",
  };
  const body = JSON.stringify(event);

  async function deliveredItem(overrides: { signature?: string; body?: string } = {}) {
    const timestamp = NOW();
    const signature =
      overrides.signature ??
      (await sign(SECRET, { timestamp, method: "POST", path, body }));
    const sentBody = overrides.body ?? body;
    return {
      json: {
        headers: {
          "x-lendloop-timestamp": String(timestamp),
          "x-lendloop-signature": signature,
          "x-lendloop-idempotency-key": event.eventId,
        },
        body: JSON.parse(sentBody),
        webhookUrl: `http://localhost:5678${path}`,
      },
      binary: { data: { data: Buffer.from(sentBody).toString("base64") } },
    };
  }

  it("accepts a delivery Convex signed", async () => {
    const [out] = runCodeNode(verifyCode, [await deliveredItem()]);
    expect(out!.json).toMatchObject({ eventId: event.eventId, duplicate: false });
  });

  it("refuses a delivery whose body was changed in flight", async () => {
    const tampered = JSON.stringify({ ...event, toolName: "Chainsaw" });
    const item = await deliveredItem({ body: tampered });
    expect(() => runCodeNode(verifyCode, [item])).toThrow(/bad signature/);
  });

  it("refuses a delivery with no signature", async () => {
    const item = await deliveredItem({ signature: "" });
    expect(() => runCodeNode(verifyCode, [item])).toThrow(/signature/);
  });

  it("marks a retried delivery as a duplicate so nobody is notified twice", async () => {
    const staticData: Record<string, unknown> = {};
    const [first] = runCodeNode(verifyCode, [await deliveredItem()], staticData);
    const [second] = runCodeNode(verifyCode, [await deliveredItem()], staticData);

    expect(first!.json.duplicate).toBe(false);
    expect(second!.json.duplicate).toBe(true);

    const messages = runCodeNode(codeOf(workflow, "Build message"), [second!]);
    expect(messages).toEqual([]);
  });
});

describe("exported workflow files", () => {
  const files = readdirSync(WORKFLOW_DIR).filter((file) => file.endsWith(".json"));

  it("exports the three workflows", () => {
    expect(files.sort()).toEqual([
      "01-request-notification.json",
      "02-daily-overdue-reminders.json",
      "03-error-handler.json",
    ]);
  });

  it("carry no secrets and no credentials", () => {
    for (const file of files) {
      const raw = readFileSync(join(WORKFLOW_DIR, file), "utf8");
      // Secrets are read from the container environment at run time.
      expect(raw).not.toMatch(/"credentials"\s*:/);
      expect(raw).not.toMatch(/contract-test-secret/);
      expect(raw).not.toMatch(/[0-9a-f]{40,}/);
      expect(raw).toContain("$env");
    }
  });

  it("retry every call that leaves n8n", () => {
    for (const file of files) {
      const workflow = loadWorkflow(file);
      for (const node of workflow.nodes) {
        if (node.type !== "n8n-nodes-base.httpRequest") continue;
        expect(node, `${file}: ${node.name}`).toMatchObject({ retryOnFail: true });
      }
    }
  });
});
