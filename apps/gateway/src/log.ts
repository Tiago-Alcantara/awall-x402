const SECRET_KEYS = new Set([
  "authorization",
  "apiKey",
  "api_key",
  "x-api-key",
  "body",
  "paymentSignature",
  "payment-signature",
  "secret",
  "webhookSecret",
  "token",
]);

/**
 * One JSON log line.
 *
 * Request bodies, API keys and payment signatures are dropped here even if a
 * caller puts them in the fields. Personal data does not belong in the log.
 *
 * @param fields - Event fields. `msg` should name what happened.
 */
export function log(fields: Record<string, unknown>): void {
  const safe: Record<string, unknown> = { time: new Date().toISOString() };
  for (const [key, value] of Object.entries(fields)) {
    if (SECRET_KEYS.has(key.toLowerCase())) continue;
    safe[key] = value;
  }
  console.log(JSON.stringify(safe));
}

/**
 * Driver error code, or the error class name.
 *
 * The message is never used: a database error message can carry the
 * connection string, and the connection string carries a password.
 *
 * @param error - The thrown value.
 * @returns A short label safe for a log field.
 */
export function errorLabel(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = Reflect.get(error, "code");
    if (typeof code === "string" && code.length > 0) return code;
  }
  return error instanceof Error ? error.name : "error";
}
