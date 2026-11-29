import type { CreatePlaygroundWalletResult } from "./api";

/**
 * Browser storage key for the last generated playground public wallet.
 *
 * Intentionally NOT scoped to the signed-in console user: the hackathon demo
 * shares one operator credential across evaluators, so each browser keeps
 * only its own public address and last XLM reading. Never stores the secret.
 */
export const PLAYGROUND_WALLET_STORAGE_KEY = "awall.playground.wallet";

/** Public Stellar testnet Horizon endpoint used to refresh XLM balance. */
export const DEFAULT_TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";

/**
 * Public-only wallet metadata persisted in `localStorage`.
 *
 * The secret key is deliberately absent from this type and stripped before
 * serialization so a reload never recovers or reveals it.
 */
export type StoredPublicWallet = {
  network: string;
  address: string;
  lastKnownXlm: string;
  lastCheckedAt: string;
  createdAt: string;
};

export type BalanceLookupResult =
  | { ok: true; xlm: string; checkedAt: string }
  | { ok: false; kind: "not_found" | "rate_limited" | "horizon_error" | "network_error"; status?: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Match a Stellar Ed25519 public key (`G…`), never a secret (`S…`). */
export function isStellarPublicAddress(value: unknown): value is string {
  return typeof value === "string" && /^G[A-Z2-7]{55}$/.test(value);
}

/** Pick only the public fields from a wallet record. */
function toPublicWallet(wallet: StoredPublicWallet): StoredPublicWallet {
  return {
    network: wallet.network,
    address: wallet.address,
    lastKnownXlm: wallet.lastKnownXlm,
    lastCheckedAt: wallet.lastCheckedAt,
    createdAt: wallet.createdAt,
  };
}

/** Persist only the public address and last XLM reading in `localStorage`. */
export function savePublicWallet(
  storage: Pick<Storage, "setItem"> | null,
  wallet: StoredPublicWallet,
): void {
  if (!storage || !isStellarPublicAddress(wallet.address)) return;
  try {
    storage.setItem(PLAYGROUND_WALLET_STORAGE_KEY, JSON.stringify(toPublicWallet(wallet)));
  } catch {
    // Ignore quota or disabled-storage errors; in-memory state still works.
  }
}

/** Load the saved public wallet from `localStorage`, discarding invalid or tainted entries. */
export function loadPublicWallet(
  storage: Pick<Storage, "getItem" | "removeItem"> | null,
): StoredPublicWallet | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PLAYGROUND_WALLET_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    safeRemove(storage);
    return null;
  }

  if (!isRecord(parsed)) {
    safeRemove(storage);
    return null;
  }

  if ("secret" in parsed) {
    // Scrub any unexpectedly persisted secret key immediately.
    safeRemove(storage);
    return null;
  }

  if (
    typeof parsed["network"] !== "string" ||
    !isStellarPublicAddress(parsed["address"]) ||
    typeof parsed["lastKnownXlm"] !== "string" ||
    typeof parsed["lastCheckedAt"] !== "string" ||
    typeof parsed["createdAt"] !== "string"
  ) {
    safeRemove(storage);
    return null;
  }

  return {
    network: parsed["network"],
    address: parsed["address"],
    lastKnownXlm: parsed["lastKnownXlm"],
    lastCheckedAt: parsed["lastCheckedAt"],
    createdAt: parsed["createdAt"],
  };
}

/** Remove the saved public wallet from browser storage. */
export function clearPublicWallet(storage: Pick<Storage, "removeItem"> | null): void {
  if (!storage) return;
  safeRemove(storage);
}

function safeRemove(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(PLAYGROUND_WALLET_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

/** Return browser `localStorage` when available, or `null`. */
export function browserLocalStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Build the stellar.expert explorer URL for a Stellar account. */
export function stellarExpertAccountUrl(network: string, address: string): string {
  const segment = network === "stellar:pubnet" ? "public" : "testnet";
  return `https://stellar.expert/explorer/${segment}/account/${encodeURIComponent(address)}`;
}

/**
 * Query Horizon on Stellar testnet for the account's native XLM balance.
 *
 * Only reads the native XLM line; does not inspect USDC or trustlines.
 */
export async function fetchTestnetXlmBalance(
  address: string,
  options?: { horizonUrl?: string; fetchFn?: typeof fetch },
): Promise<BalanceLookupResult> {
  if (!isStellarPublicAddress(address)) {
    return { ok: false, kind: "not_found" };
  }
  const horizonUrl = (options?.horizonUrl ?? DEFAULT_TESTNET_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = options?.fetchFn ?? fetch;

  let response: Response;
  try {
    response = await fetchFn(`${horizonUrl}/accounts/${encodeURIComponent(address)}`);
  } catch {
    return { ok: false, kind: "network_error" };
  }

  if (response.status === 404) {
    return { ok: false, kind: "not_found", status: 404 };
  }
  if (response.status === 429) {
    return { ok: false, kind: "rate_limited", status: 429 };
  }
  if (!response.ok) {
    return { ok: false, kind: "horizon_error", status: response.status };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, kind: "network_error" };
  }

  if (!isRecord(body)) {
    return { ok: false, kind: "horizon_error", status: response.status };
  }
  const balances = body["balances"];
  if (!Array.isArray(balances)) {
    return { ok: false, kind: "horizon_error", status: response.status };
  }

  for (const item of balances) {
    if (!isRecord(item)) continue;
    if (item["asset_type"] === "native" && typeof item["balance"] === "string") {
      return { ok: true, xlm: item["balance"], checkedAt: new Date().toISOString() };
    }
  }

  return { ok: true, xlm: "0", checkedAt: new Date().toISOString() };
}

function formatRetryWait(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} h`;
}

/** Actionable message for `POST /awall/playground/wallet` failures. */
export function walletGenerationErrorMessage(
  result: Extract<CreatePlaygroundWalletResult, { ok: false }>,
): string {
  switch (result.kind) {
    case "not_testnet":
      return "O gateway não está operando em stellar:testnet. A geração automática de carteira de playground fica desativada fora da testnet.";
    case "funding_unavailable":
      return "O Friendbot da testnet Stellar não conseguiu financiar a carteira no momento (serviço indisponível ou sobrecarregado). Aguarde alguns segundos e clique em \"Gerar carteira de testnet\" para tentar novamente.";
    case "funding_unconfirmed":
      return "A conta foi enviada ao Friendbot, mas o saldo XLM ainda não foi confirmado na rede Stellar testnet. Aguarde alguns segundos e clique em \"Gerar carteira de testnet\" para tentar novamente.";
    case "rate_limited":
      return result.retryAfterSeconds !== undefined
        ? `Limite de geração de carteiras do playground atingido. Aguarde ${formatRetryWait(result.retryAfterSeconds)} e tente novamente.`
        : "Limite de geração de carteiras do playground atingido. Aguarde alguns minutos e tente novamente.";
    case "unauthorized":
      return "Sua sessão no console expirou. Recarregue a página para entrar novamente e tente gerar a carteira.";
    case "network_error":
      return "Não foi possível falar com o gateway para gerar a carteira. Confira se o gateway está no ar e tente novamente.";
    case "unexpected":
      return `O gateway retornou uma resposta inesperada (HTTP ${result.status ?? "?"}) ao tentar financiar a carteira. Aguarde alguns instantes e tente novamente.`;
  }
}

/** Actionable message for Horizon XLM balance lookup failures. */
export function balanceLookupErrorMessage(
  result: Extract<BalanceLookupResult, { ok: false }>,
): string {
  switch (result.kind) {
    case "not_found":
      return "Conta ainda não localizada no Horizon da testnet Stellar (404). Se ela acabou de ser criada ou a testnet foi reiniciada, aguarde alguns segundos e clique em \"Consultar saldo novamente\".";
    case "rate_limited":
      return "O Horizon da testnet Stellar limitou temporariamente as consultas (429). Aguarde alguns segundos e clique em \"Consultar saldo novamente\".";
    case "horizon_error":
      return `O Horizon da testnet Stellar respondeu com erro (HTTP ${result.status ?? "?"}) ao consultar o saldo. Aguarde alguns segundos e clique em \"Consultar saldo novamente\".`;
    case "network_error":
      return "Não foi possível consultar o saldo atual no Horizon da testnet Stellar. Verifique a conexão e clique em \"Consultar saldo novamente\".";
  }
}
