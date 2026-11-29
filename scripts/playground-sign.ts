/**
 * Prints the `PAYMENT-SIGNATURE` header value for the `exact` Stellar rail of
 * a `PaymentRequired` document, so `scripts/playground.sh` can resubmit the
 * paid request with curl.
 *
 * The signing stack is the one `apps/agent-m2m` runs; the script needs the
 * header value rather than the agent loop because the paid request must carry
 * the identity's `x-api-key` for the offer to settle (the gateway rejects a
 * signature from another identity with `offer_identity_mismatch`).
 *
 * Usage:
 *
 *   pnpm exec tsx scripts/playground-sign.ts <payment-required.json|->
 *
 * Environment: `STELLAR_SECRET` (required, funded testnet account),
 * `STELLAR_NETWORK` (default `stellar:testnet`), `SOROBAN_RPC_URL`,
 * `STELLAR_PAY_ASSET` (default `xlm`) and `AGENT_MAX_PAYMENT_USD` (default
 * `$2`). `-` reads the document from stdin so it never sits in a temp file.
 * Stdout carries only the header value; every diagnostic goes to stderr and
 * the secret is never printed.
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  createPaymentClient,
  createStellarScheme,
  parseNetwork,
  preferredStellarAsset,
  type PaymentClient,
} from "../apps/agent-m2m/src/payment.js";
import { DEFAULT_RPC_URL, readSecret } from "../apps/agent-m2m/src/config.js";

type PaymentRequired = Parameters<PaymentClient["createPaymentPayload"]>[0];

const [path] = process.argv.slice(2);
if (!path) {
  process.stderr.write("usage: playground-sign.ts <payment-required.json>\n");
  process.exit(2);
}

const required: PaymentRequired = JSON.parse(
  path === "-" ? readFileSync(0, "utf8") : await readFile(path, "utf8"),
);
const secret = readSecret();
const network = parseNetwork(process.env["STELLAR_NETWORK"] ?? "stellar:testnet");
const rpcUrl = process.env["SOROBAN_RPC_URL"] ?? DEFAULT_RPC_URL;
const { scheme } = createStellarScheme({ secret, network, rpcUrl });
const payments = createPaymentClient({
  network,
  scheme,
  maxPaymentUsd: process.env["AGENT_MAX_PAYMENT_USD"] ?? "$2",
  preferred: preferredStellarAsset(),
});
const payload = await payments.createPaymentPayload(required);
const header = payments.encodePaymentSignatureHeader(payload);
const value = header["PAYMENT-SIGNATURE"] ?? header["X-PAYMENT"];
if (!value) throw new Error("the client produced no payment signature header");
process.stdout.write(value);
