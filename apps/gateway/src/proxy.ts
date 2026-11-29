/** Headers that must not be forwarded to the origin. */
const STRIPPED = new Set([
  "host",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "payment-signature",
  "content-length",
]);

/**
 * Forward a request to the origin.
 *
 * The body is passed in because the caller already read it, to hash it and to
 * enforce the size limit. A timeout becomes a thrown `TimeoutError`, which the
 * gateway turns into 504 rather than an opaque 500.
 *
 * @param request - Incoming request, used for method and headers.
 * @param origin - Base URL of the protected API.
 * @param body - Body bytes, already size-checked.
 * @param timeoutMs - How long to wait for the origin.
 * @returns The origin response.
 */
export async function forward(
  request: Request,
  origin: string,
  body: Uint8Array | undefined,
  timeoutMs: number,
): Promise<Response> {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, origin);

  const headers = new Headers();
  for (const [name, value] of request.headers) {
    if (!STRIPPED.has(name.toLowerCase())) headers.set(name, value);
  }

  return fetch(target, {
    method: request.method,
    headers,
    body: body ? Buffer.from(body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** True when the failure is the origin timeout, not a connection error. */
export function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}
