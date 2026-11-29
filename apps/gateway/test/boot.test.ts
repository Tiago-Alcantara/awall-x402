import { describe, expect, it, vi } from "vitest";

// The entrypoint binds a port on import; the boot test only wants the log.
vi.mock("@hono/node-server", () => ({ serve: vi.fn() }));

describe("gateway boot", () => {
  it("logs the origin's host and port, never its credentials or query", async () => {
    const marker = "SYNTHETIC-SECRET-MARKER";
    vi.stubEnv("AWALL_POLICY", new URL("./fixtures/awall.test.yaml", import.meta.url).pathname);
    vi.stubEnv(
      "AWALL_ORIGIN",
      `http://user:${marker}@127.0.0.1:59998/base?token=${marker}`,
    );
    // Deterministic testnet defaults, and nothing that would reach a real
    // database, cache or Pix provider from the ambient environment.
    vi.stubEnv("STELLAR_NETWORK", "stellar:testnet");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("REDIS_URL", "");
    vi.stubEnv("ABACATEPAY_API_KEY", "");
    vi.stubEnv("AWALL_CHECKOUT_BASE_URL", "");
    vi.stubEnv("AWALL_ADMIN_PORT", "");
    const lines: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    try {
      await import("../src/index.js");
      const listening = lines.find((line) => line.includes('"gateway listening"'));
      expect(listening).toBeDefined();
      expect(lines.some((line) => line.includes(marker))).toBe(false);
      expect(JSON.parse(listening ?? "{}")).toMatchObject({
        originHost: "127.0.0.1:59998",
        originPinned: true,
      });
    } finally {
      spy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
