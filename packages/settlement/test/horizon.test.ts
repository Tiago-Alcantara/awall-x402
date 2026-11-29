import { nativeToScVal } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { HorizonChainReader, findPayingTransfer, type ChainTransfer } from "../src/horizon.js";
import { USDC_TESTNET } from "./fixtures.js";

const HORIZON = "https://horizon.test";
const TX_HASH = "ab".repeat(32);

// Valid strkeys: `nativeToScVal` validates the checksum when it encodes an
// address parameter, so the fixture needs real keypair addresses.
const PAYER = "GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR";
const PAY_TO = "GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U";

/** Build the base64 XDR Horizon renders for one `invokeHostFunction` parameter. */
function scval(value: unknown, type: "address" | "symbol" | "i128" | "u64"): string {
  return nativeToScVal(value, { type }).toXDR("base64");
}

/** A `transfer(from, to, amount)` invocation of the testnet USDC SAC. */
function transferOp(
  contract = USDC_TESTNET,
  from = PAYER,
  to = PAY_TO,
  amount = 6_800_000n,
): Record<string, unknown> {
  return {
    type: "invoke_host_function",
    function: "HostFunctionTypeHostFunctionTypeInvokeContract",
    parameters: [
      { value: scval(contract, "address"), type: "Address" },
      { value: scval("transfer", "symbol"), type: "Sym" },
      { value: scval(from, "address"), type: "Address" },
      { value: scval(to, "address"), type: "Address" },
      { value: scval(amount, "i128"), type: "I128" },
    ],
  };
}

function operationsBody(records: unknown[]): Record<string, unknown> {
  return { _embedded: { records } };
}

/** A reader whose fetch answers with canned bodies, in URL order. */
function readerReturning(
  handler: (url: string) => Response,
): { reader: HorizonChainReader; calls: string[] } {
  const calls: string[] = [];
  const fetchStub: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    return handler(url);
  };
  return { reader: new HorizonChainReader({ horizonUrl: HORIZON, fetch: fetchStub }), calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("lookup", () => {
  it("reads the transfers of a confirmed transaction", async () => {
    const { reader, calls } = readerReturning((url) => {
      if (url.endsWith("/operations?limit=200")) {
        return json(operationsBody([transferOp(), { type: "payment", amount: "1" }]));
      }
      return json({ successful: true });
    });

    const result = await reader.lookup(TX_HASH);

    expect(result).toEqual({
      status: "confirmed",
      transfers: [
        { contract: USDC_TESTNET, from: PAYER, to: PAY_TO, amount: "6800000" },
      ],
    });
    expect(calls).toEqual([
      `${HORIZON}/transactions/${TX_HASH}`,
      `${HORIZON}/transactions/${TX_HASH}/operations?limit=200`,
    ]);
  });

  it("reports not_found when Horizon has never seen the hash", async () => {
    const { reader } = readerReturning(() => json({ title: "Not Found" }, 404));
    expect(await reader.lookup(TX_HASH)).toEqual({ status: "not_found" });
  });

  it("reports a submitted transaction that did not succeed as failed", async () => {
    const { reader, calls } = readerReturning(() => json({ successful: false }));
    expect(await reader.lookup(TX_HASH)).toEqual({ status: "failed" });
    // A failed transaction is final: no operations read is needed.
    expect(calls).toHaveLength(1);
  });

  it("reports Horizon itself as unavailable, never as a payment answer", async () => {
    const down = readerReturning(() => json({}, 500));
    expect((await down.reader.lookup(TX_HASH)).status).toBe("unavailable");

    const refused = readerReturning(() => {
      throw new TypeError("connect ECONNREFUSED");
    });
    expect((await refused.reader.lookup(TX_HASH)).status).toBe("unavailable");

    const garbage = readerReturning(() => new Response("not-json", { status: 200 }));
    expect((await garbage.reader.lookup(TX_HASH)).status).toBe("unavailable");

    const noRecords = readerReturning((url) =>
      url.includes("/operations") ? json({ _embedded: {} }) : json({ successful: true }),
    );
    expect((await noRecords.reader.lookup(TX_HASH)).status).toBe("unavailable");
  });

  it("skips operations that are not a SEP-41 transfer", async () => {
    const { reader } = readerReturning((url) => {
      if (url.includes("/operations")) {
        return json(
          operationsBody([
            transferOp(USDC_TESTNET, PAYER, PAY_TO, 6_800_000n),
            {
              type: "invoke_host_function",
              function: "HostFunctionTypeHostFunctionTypeInvokeContract",
              parameters: [
                { value: scval(USDC_TESTNET, "address"), type: "Address" },
                { value: scval("mint", "symbol"), type: "Sym" },
              ],
            },
            {
              type: "invoke_host_function",
              function: "HostFunctionTypeHostFunctionTypeInvokeContract",
              parameters: [{ value: "not-valid-base64-xdr", type: "Address" }],
            },
            { type: "bump_footprint_expiration" },
          ]),
        );
      }
      return json({ successful: true });
    });

    const result = await reader.lookup(TX_HASH);

    expect(result.status).toBe("confirmed");
    expect(result.status === "confirmed" && result.transfers).toHaveLength(1);
  });
});

describe("findPayingTransfer", () => {
  const transfers: ChainTransfer[] = [
    { contract: USDC_TESTNET, from: PAYER, to: PAY_TO, amount: "6800000" },
  ];
  const expected = { asset: USDC_TESTNET, payTo: PAY_TO, amount: "6800000" };

  it("finds the transfer that pays the offer's terms", () => {
    expect(findPayingTransfer(transfers, expected)).toEqual(transfers[0]);
  });

  it("accepts an overpayment: it still buys the pack", () => {
    const overpaid = [{ ...transfers[0]!, amount: "7000000" }];
    expect(findPayingTransfer(overpaid, expected)).toEqual(overpaid[0]);
  });

  it("rejects a different contract, destination or amount", () => {
    const wrongAsset = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    expect(
      findPayingTransfer([{ ...transfers[0]!, contract: wrongAsset }], expected),
    ).toBeUndefined();
    expect(
      findPayingTransfer([{ ...transfers[0]!, to: PAYER }], expected),
    ).toBeUndefined();
    expect(
      findPayingTransfer([{ ...transfers[0]!, amount: "6799999" }], expected),
    ).toBeUndefined();
  });
});
