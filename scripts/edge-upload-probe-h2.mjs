// HTTP/2 counterpart of edge-upload-probe.mjs, for an edge that terminates
// TLS (the Coolify chain: Traefik on 443 in front of Caddy).
//
// The same three probes, over one h2 stream each: the response HEADERS frame
// has to arrive while the request stream is still open for sending. HTTP/2
// has no chunked encoding; a body without content-length streams as DATA
// frames, which is the same case for the edge.
//
// Usage: node edge-upload-probe-h2.mjs <port>
//
// The edge's certificate is not checked: the proof stack serves Traefik's
// self-signed default certificate on loopback.
//
// Exits 0 when all three probes pass, 1 otherwise, and prints one PASS/FAIL
// line per probe.

import http2 from "node:http2";

const port = Number(process.argv[2] ?? "8443");
const LIMIT = 1024; // must match AWALL_MAX_BODY_BYTES in edge-upload-proof.sh
// Any route whose body the gateway reads; the proof stack serves /v1/echo.
const PATH = process.env.PROBE_PATH ?? "/v1/echo";

const results = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Open one stream and race the first response status against `pump`.
 * `pump` gets the stream and a `stopped` probe; the stream is never ended,
 * so any status that arrives arrives with the upload still open.
 */
async function raceUpload(headers, pump, timeoutMs) {
  const session = http2.connect(`https://127.0.0.1:${port}`, { rejectUnauthorized: false });
  session.on("error", () => {});
  const started = Date.now();
  const stream = session.request({ ":method": "POST", ":path": PATH, ...headers }, { endStream: false });
  stream.on("error", () => {});
  let status = null;
  let stop = false;
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve("timeout"), timeoutMs);
    stream.on("response", (h) => {
      status = Number(h[":status"]);
      clearTimeout(timer);
      resolve("status");
    });
    Promise.resolve(pump(stream, () => stop)).then(
      () => {
        if (status === null) {
          clearTimeout(timer);
          resolve("upload_done");
        }
      },
      () => {},
    );
  });
  stop = true;
  const elapsedMs = Date.now() - started;
  stream.close(http2.constants.NGHTTP2_CANCEL);
  session.destroy();
  return { outcome, status, elapsedMs, protocol: "h2" };
}

const write = (stream, data) =>
  new Promise((resolve, reject) => stream.write(data, (err) => (err ? reject(err) : resolve())));

// 1. A declared content-length over the edge limit, one 64 KiB slice sent.
{
  const result = await raceUpload(
    { "content-length": "5000000", "content-type": "application/octet-stream" },
    async (stream, stopped) => {
      await write(stream, Buffer.alloc(65536, "x"));
      for (let i = 0; i < 100 && !stopped(); i += 1) await sleep(100);
    },
    5_000,
  );
  results.push(
    result.outcome === "status" && result.status === 413
      ? `PASS h2 declared-body: 413 after ${result.elapsedMs}ms with the upload open`
      : `FAIL h2 declared-body: wanted 413 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
  );
}

// 2. No content-length, 128-byte DATA frames every 100ms crossing the limit.
{
  let sent = 0;
  const result = await raceUpload(
    { "content-type": "application/octet-stream" },
    async (stream, stopped) => {
      for (let i = 0; i < 40 && !stopped(); i += 1) {
        await write(stream, Buffer.alloc(128, "y"));
        sent += 128;
        await sleep(100);
      }
    },
    8_000,
  );
  results.push(
    result.outcome === "status" && (result.status === 413 || result.status === 408)
      ? `PASS h2 streamed-crossing: ${result.status} after ${result.elapsedMs}ms at ${sent}B sent (limit ${LIMIT}B), upload still open`
      : `FAIL h2 streamed-crossing: wanted 413/408 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
  );
}

// 3. A slow drip under the size limit: the gateway's 408 has to come back.
{
  const result = await raceUpload(
    { "content-type": "application/octet-stream" },
    async (stream, stopped) => {
      for (let i = 0; i < 60 && !stopped(); i += 1) {
        await write(stream, Buffer.alloc(32, "z"));
        await sleep(250);
      }
    },
    15_000,
  );
  results.push(
    result.outcome === "status" && result.status === 408
      ? `PASS h2 slow-drip: 408 after ${result.elapsedMs}ms, upload still open`
      : `FAIL h2 slow-drip: wanted 408 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
  );
}

for (const line of results) console.log(`   ${line}`);
if (results.some((line) => line.startsWith("FAIL"))) process.exit(1);
