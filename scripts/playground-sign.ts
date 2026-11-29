/**
 * Prints the `PAYMENT-SIGNATURE` header value for the `exact` Stellar rail of
 * a `PaymentRequired` document, so `scripts/playground.sh` can resubmit the
 * paid request.
 *
 * The signing stack is the one `apps/agent-m2m` runs; the script needs the
 * header value rather than the agent loop because the paid request must carry
 * the identity's `x-api-key` for the offer to settle (the gateway rejects a
 * signature from another identity with `offer_identity_mismatch`).
 *
 * Usage (from the repository root):
 *
 *   node --import tsx scripts/playground-sign.ts <payment-required.json> < secret
 *
 * The Stellar secret arrives on stdin and nowhere else: not from the
 * environment and not from the command line, so no other process of the run
 * can read it from `/proc/<pid>/environ` or `cmdline`. The document path may
 * be a pipe (`/dev/fd/<n>`). `STELLAR_NETWORK` (default `stellar:testnet`),
 * `SOROBAN_RPC_URL`, `STELLAR_PAY_ASSET` (default `xlm`) and
 * `AGENT_MAX_PAYMENT_USD` (default `$2`) still come from the environment.
 *
 * Stdout carries only the header value. Nothing goes to stderr: a failure is
 * an exit code (see `EXIT`), because an error message from the RPC or the
 * client is text this script does not control and must not be relayed.
 */
import { readFileSync } from "node:fs";
import {
  createPaymentClient,
  createStellarScheme,
  parseNetwork,
  preferredStellarAsset,
  type PaymentClient,
} from "../apps/agent-m2m/src/payment.js";
import { DEFAULT_RPC_URL, readSecret } from "../apps/agent-m2m/src/config.js";

type PaymentRequired = Parameters<PaymentClient["createPaymentPayload"]>[0];

/** Exit codes `scripts/playground.py` maps to its own messages. */
const EXIT = {
  usage: 2,
  secret: 3,
  terms: 4,
  payment: 5,
} as const;

function quit(code: number): never {
  process.exit(code);
}

const [path] = process.argv.slice(2);
if (!path || path === "-") quit(EXIT.usage);

let secret: string;
try {
  secret = readSecret({ STELLAR_SECRET: readFileSync(0, "utf8").trim() });
} catch {
  quit(EXIT.secret);
}

let required: PaymentRequired;
try {
  required = JSON.parse(readFileSync(path, "utf8")) as PaymentRequired;
} catch {
  quit(EXIT.terms);
}

let value: string | undefined;
try {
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
  value = header["PAYMENT-SIGNATURE"] ?? header["X-PAYMENT"];
} catch {
  quit(EXIT.payment);
}
if (!value) quit(EXIT.payment);
process.stdout.write(value);
