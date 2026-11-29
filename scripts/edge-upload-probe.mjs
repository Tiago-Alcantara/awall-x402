// Raw-socket probes for scripts/edge-upload-proof.sh.
//
// Each probe opens a real TCP connection to the edge and checks that an HTTP
// status line comes back while the request body is still streaming in — the
// property app.request tests cannot see, because they never share a socket
// with a client that has not finished sending.
//
// Usage: node edge-upload-probe.mjs <port>
//
// Exits 0 when all three probes pass, 1 otherwise, and prints one PASS/FAIL
// line per probe.

import net from "node:net";

const port = Number(process.argv[2] ?? "8480");
const LIMIT = 1024; // must match AWALL_MAX_BODY_BYTES in the .sh
// Any route whose body the gateway reads; the proof stack serves /v1/echo.
const PATH = process.env.PROBE_PATH ?? "/v1/echo";

const results = [];

/** Send `data` on the socket, resolve once flushed. */
function write(sock, data) {
  return new Promise((resolve, reject) => sock.write(data, (err) => (err ? reject(err) : resolve())));
}

/**
 * Watch the socket for the first response status line while `pump` keeps
 * writing the body. Resolves when a status line arrives, when the pump
 * finishes, or on timeout — whichever first.
 */
function raceUpload(sock, pump, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    let raw = Buffer.alloc(0);
    let status = null;
    const onData = (data) => {
      raw = Buffer.concat([raw, data]);
      if (status === null) {
        const text = raw.toString("latin1");
        const line = text.split("\r\n", 1)[0];
        const match = /^HTTP\/1\.\d (\d{3})\b/.exec(line);
        if (match) status = Number(match[1]);
      }
    };
    sock.on("data", onData);
    let finished = false;
    const settle = (outcome) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearInterval(poll);
      resolve({ outcome, status, elapsedMs: Date.now() - started });
    };
    const timer = setTimeout(() => settle("timeout"), timeoutMs);
    sock.once("error", () => settle("socket_error"));
    Promise.resolve(pump()).then(() => settle("upload_done"), () => settle("write_error"));
    // The pump may run until a status arrives; poll so settle sees it.
    const poll = setInterval(() => {
      if (status !== null) settle("status");
    }, 25);
  });
}

function connect() {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: "127.0.0.1", port }, () => resolve(sock));
    sock.once("error", reject);
  });
}

const CHUNK_HEAD = `POST ${PATH} HTTP/1.1\r\nHost: edge.test\r\nTransfer-Encoding: chunked\r\nContent-Type: application/octet-stream\r\n\r\n`;

// 1. A declared Content-Length over the edge limit: the 413 has to arrive
//    while the declared body is still almost entirely unsent.
async function probeDeclared() {
  const sock = await connect();
  try {
    const declared = 5_000_000;
    const result = await raceUpload(
      sock,
      async () => {
        await write(
          sock,
          `POST ${PATH} HTTP/1.1\r\nHost: edge.test\r\nContent-Length: ${declared}\r\nContent-Type: application/octet-stream\r\n\r\n`,
        );
        // One 64 KiB slice, then keep the upload open: ~99% of the declared
        // body is still unsent, so any status now is mid-upload.
        await write(sock, Buffer.alloc(65536, "x"));
        await new Promise((resolve) => setTimeout(resolve, 10_000));
      },
      5_000,
    );
    if (result.outcome === "status" && result.status === 413) {
      results.push(`PASS declared-body: 413 after ${result.elapsedMs}ms with the upload open`);
    } else {
      results.push(
        `FAIL declared-body: wanted 413 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
      );
    }
  } finally {
    sock.destroy();
  }
}

// 2. A chunked body that crosses the edge limit while the client keeps
//    streaming: the refusal has to arrive before the upload ends. The status
//    can be the edge's 413 or the gateway's 408 (a truncated upstream body
//    reads as a read failure there); both are mid-upload refusals.
async function probeChunkedCrossing() {
  const sock = await connect();
  try {
    let sent = 0;
    let done = false;
    const result = await raceUpload(
      sock,
      async () => {
        await write(sock, CHUNK_HEAD);
        // 128-byte chunks every 100ms cross the 1 KiB edge cap at ~0.9s —
        // inside the gateway's 1.5s read deadline — and keep going.
        for (let i = 0; i < 40 && !done; i += 1) {
          const body = Buffer.alloc(128, "y");
          await write(sock, `80\r\n${body.toString("latin1")}\r\n`);
          sent += 128;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      },
      8_000,
    );
    done = true;
    if (result.outcome === "status" && (result.status === 413 || result.status === 408)) {
      results.push(
        `PASS chunked-crossing: ${result.status} after ${result.elapsedMs}ms at ${sent}B sent (limit ${LIMIT}B), upload still open`,
      );
    } else {
      results.push(
        `FAIL chunked-crossing: wanted 413/408 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
      );
    }
  } finally {
    sock.destroy();
  }
}

// 3. A slow drip that never reaches the size limit: the gateway's read
//    deadline fires first and its 408 has to be relayed mid-upload.
async function probeSlowDrip() {
  const sock = await connect();
  try {
    let done = false;
    const result = await raceUpload(
      sock,
      async () => {
        await write(sock, CHUNK_HEAD);
        // 32-byte chunks every 250ms stay under the 1 KiB cap for far longer
        // than the 1.5s read deadline; the upload is still open when it fires.
        for (let i = 0; i < 60 && !done; i += 1) {
          const body = Buffer.alloc(32, "z");
          await write(sock, `20\r\n${body.toString("latin1")}\r\n`);
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      },
      15_000,
    );
    done = true;
    if (result.outcome === "status" && result.status === 408) {
      results.push(`PASS slow-drip: 408 after ${result.elapsedMs}ms, upload still open`);
    } else {
      results.push(
        `FAIL slow-drip: wanted 408 mid-upload, got outcome=${result.outcome} status=${result.status} after ${result.elapsedMs}ms`,
      );
    }
  } finally {
    sock.destroy();
  }
}

await probeDeclared();
await probeChunkedCrossing();
await probeSlowDrip();

for (const line of results) console.log(`   ${line}`);
if (results.some((line) => line.startsWith("FAIL"))) process.exit(1);
