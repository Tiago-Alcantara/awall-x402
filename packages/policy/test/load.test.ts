import { describe, expect, it } from "vitest";
import { loadPolicy } from "../src/load.js";
import { priceFor } from "../src/price.js";

/** The policy shipped in the repository must stay loadable and priced correctly. */
describe("awall.yaml", () => {
  const policy = loadPolicy(new URL("../../../awall.yaml", import.meta.url).pathname);

  it("loads and keeps the origin and the free tier", () => {
    expect(policy.origin).toBe("http://localhost:8787");
    expect(policy.free_tier.credits).toBeGreaterThan(0);
  });

  it("prices the pack with 7 decimals", () => {
    // Guards the EVM-decimals mistake: "0.50" is 5000000, never 500000.
    expect(priceFor(policy, 0).usdcAtomic).toBe("5000000");
  });

  it("announces both exact assets by default", () => {
    expect(policy.payment.exact_assets).toEqual(["usdc", "xlm"]);
  });

  it("rejects an unknown field, so drift fails loudly", () => {
    expect(() => loadPolicy(new URL("../../../package.json", import.meta.url).pathname)).toThrow(
      /invalid policy/,
    );
  });
});

/** The playground policy must validate and keep the routes of the demo one. */
describe("awall.playground.yaml", () => {
  const playground = loadPolicy(
    new URL("../../../awall.playground.yaml", import.meta.url).pathname,
  );
  const demo = loadPolicy(new URL("../../../awall.yaml", import.meta.url).pathname);

  it("grants one free request per minute, with no burst", () => {
    expect(playground.free_tier).toEqual({ window_seconds: 60, credits: 1, burst: 0 });
  });

  it("announces only XLM on the exact rail", () => {
    expect(playground.payment.exact_assets).toEqual(["xlm"]);
  });

  it("keeps the same routes and prices as the demo policy", () => {
    expect(playground.routes).toEqual(demo.routes);
    expect(playground.pricing).toEqual(demo.pricing);
  });

  it("rejects an exact_assets list with no Stellar asset left", () => {
    expect(() =>
      loadPolicy(
        new URL("./fixtures/awall.no-exact-asset.yaml", import.meta.url).pathname,
      ),
    ).toThrow(/invalid policy/);
  });
});
