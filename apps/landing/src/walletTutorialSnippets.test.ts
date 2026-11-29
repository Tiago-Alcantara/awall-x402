/// <reference types="node" />
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SNIPPET_TUTORIAL_AGENT_TS, SNIPPET_TUTORIAL_RESEND_TS } from "./i18n.js";

const HASH = "a".repeat(64);
const OFFER = "ofr_stubOffer1234567890";
const SIGNATURE = Buffer.from(JSON.stringify({ accepted: { extra: { offerId: OFFER } } })).toString("base64");
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");

let server: Server;
let scenario = "";
let gatewayUrl = "";
let dir = "";

beforeAll(async () => {
  server = createServer((_req, res) => {
    if (scenario === "success") {
      res.writeHead(200, { "PAYMENT-RESPONSE": b64({ success: true, transaction: HASH }) });
    } else if (scenario === "pending") {
      res.writeHead(402, { "PAYMENT-RESPONSE": b64({ success: false, errorReason: "settlement_pending" }) });
    } else if (scenario === "failed-receipt") {
      res.writeHead(200, { "PAYMENT-RESPONSE": b64({ success: false, transaction: HASH }) });
    } else {
      res.writeHead(scenario === "bad-gateway" ? 502 : 200);
    }
    res.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("server did not bind a TCP port");
  gatewayUrl = `http://127.0.0.1:${address.port}`;
  dir = mkdtempSync(join(tmpdir(), "awall-resend-"));
  writeFileSync(join(dir, "resend.ts"), SNIPPET_TUTORIAL_RESEND_TS);
});

afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

async function runResend(file: Record<string, unknown> | string, mode: string) {
  scenario = mode;
  const pending = join(dir, ".awall-pending.json");
  writeFileSync(pending, typeof file === "string" ? file : JSON.stringify(file));
  const run = await new Promise<{ status: number; output: string }>((resolve) => {
    execFile(
      process.execPath,
      ["resend.ts"],
      { cwd: dir, env: { PATH: process.env["PATH"] ?? "", AWALL_GATEWAY_URL: gatewayUrl } },
      (error, stdout, stderr) =>
        resolve({ status: typeof error?.code === "number" ? error.code : 0, output: `${stdout}${stderr}` }),
    );
  });
  return { ...run, kept: existsSync(pending) };
}

const valid = { apiKey: "agent-123", offerId: OFFER, transaction: "", paymentSignature: SIGNATURE };

describe("wallet tutorial resend.ts behaviour", () => {
  it("removes the pending file only with a success receipt that carries a valid hash", async () => {
    const run = await runResend(valid, "success");
    expect(run.status).toBe(0);
    expect(run.kept).toBe(false);
    expect(run.output).toContain(HASH);
  });

  it.each(["generic-200", "pending", "bad-gateway", "failed-receipt"])(
    "keeps the pending file on %s",
    async (mode) => {
      const run = await runResend(valid, mode);
      expect(run.status).toBe(1);
      expect(run.kept).toBe(true);
      expect(run.output).toContain("Do not sign again");
      expect(run.output).not.toContain(SIGNATURE);
    },
  );

  it("never prints or sends a corrupted header value", async () => {
    const run = await runResend(
      { ...valid, apiKey: "agent-SYNTHETIC\nKEYVALUE", paymentSignature: `${SIGNATURE.slice(0, 20)}\nSIGFRAGMENT` },
      "success",
    );
    expect(run.status).toBe(1);
    expect(run.kept).toBe(true);
    expect(run.output).not.toMatch(/SYNTHETIC|KEYVALUE|SIGFRAGMENT|TypeError/);
  });

  it("keeps a truncated file and prints nothing from it", async () => {
    const run = await runResend(`{"apiKey":"agent-SECRETKEY","paymentSig`, "success");
    expect(run.status).toBe(1);
    expect(run.kept).toBe(true);
    expect(run.output).not.toContain("SECRETKEY");
  });
});

describe("wallet tutorial agent.ts safety", () => {
  it("never prints raw exceptions and never deletes or overwrites the pending file", () => {
    expect(SNIPPET_TUTORIAL_AGENT_TS).not.toMatch(/console\.error\(err\)/);
    expect(SNIPPET_TUTORIAL_AGENT_TS).not.toContain("unlinkSync");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain('flag: "wx"');
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("holdPayment(");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toMatch(/if \(sent && !settled\) \{\s*holdPayment\(apiKey, sent, receipt/);
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("API_KEY");
    expect(SNIPPET_TUTORIAL_RESEND_TS).not.toMatch(/console\.error\(err\)/);
  });

  it("does not tell the reader to delete the file or sign again on missing evidence", () => {
    for (const snippet of [SNIPPET_TUTORIAL_AGENT_TS, SNIPPET_TUTORIAL_RESEND_TS]) {
      expect(snippet).not.toMatch(/only if Horizon confirms|remove the file only/i);
    }
  });
});
