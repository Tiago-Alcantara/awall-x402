export type BodyRead =
  | { ok: true; body?: Uint8Array }
  | { ok: false; status: 400 | 408 | 413; error: "body_read_failed" | "body_read_timeout" | "body_too_large" };

/**
 * Read the request body, refusing anything too large or too slow.
 *
 * The body is read as a stream and counted while it arrives, so a chunked
 * body without `Content-Length` is refused at `maxBytes + 1` instead of being
 * buffered whole first. The timer bounds the whole read — not each chunk —
 * because a client dripping one byte at a time is exactly the case it exists
 * for. Over the size limit answers 413, over the time limit 408.
 *
 * @param request - Incoming request.
 * @param maxBytes - Maximum accepted body size.
 * @param timeoutMs - Maximum total time to read the body.
 * @returns The bytes, or the refusal to answer.
 */
export async function readBody(request: Request, maxBytes: number, timeoutMs: number): Promise<BodyRead> {
  if (request.method === "GET" || request.method === "HEAD") return { ok: true };
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) {
    return { ok: false, status: 413, error: "body_too_large" };
  }
  const stream = request.body;
  if (!stream) return { ok: true };

  const reader = stream.getReader();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => undefined);
  }, timeoutMs);
  const chunks: Uint8Array[] = [];
  let total = 0;
  let tooLarge = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        tooLarge = true;
        void reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
    }
  } catch {
    if (!timedOut) return { ok: false, status: 400, error: "body_read_failed" };
  } finally {
    clearTimeout(timer);
  }
  if (tooLarge) return { ok: false, status: 413, error: "body_too_large" };
  if (timedOut) return { ok: false, status: 408, error: "body_read_timeout" };

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, body };
}

/** Decode the bounded body as text, or an empty string when there was none. */
export function bodyText(body: Uint8Array | undefined): string {
  return body && body.byteLength > 0 ? new TextDecoder().decode(body) : "";
}

/**
 * Parse the bounded body as JSON. A missing or malformed body reads as
 * `null`, the same value `c.req.json().catch(() => null)` produced.
 */
export function bodyJson(body: Uint8Array | undefined): unknown {
  if (!body || body.byteLength === 0) return null;
  try {
    return JSON.parse(bodyText(body));
  } catch {
    return null;
  }
}
