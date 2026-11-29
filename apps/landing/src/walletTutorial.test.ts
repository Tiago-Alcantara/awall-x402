import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App, readPageFromLocation } from "./App.js";
import { WalletTutorial } from "./WalletTutorial.js";
import {
  COPY,
  SNIPPET_TUTORIAL_AGENT_TS,
  SNIPPET_TUTORIAL_ENV,
  SNIPPET_TUTORIAL_HORIZON,
  SNIPPET_TUTORIAL_INSTALL,
  SNIPPET_TUTORIAL_REF_AGENT,
  SNIPPET_TUTORIAL_RESEND_RUN,
  SNIPPET_TUTORIAL_RESEND_TS,
  SNIPPET_TUTORIAL_RUN,
  consoleWalletUrl,
} from "./i18n.js";

describe("wallet tutorial i18n and safety", () => {
  it("provides all 7 steps in order in both PT and EN", () => {
    for (const lang of ["pt", "en"] as const) {
      const tutorial = COPY[lang].walletTutorial;
      expect(tutorial.steps.map((s) => s.num)).toEqual([
        "01",
        "02",
        "03",
        "04",
        "05",
        "06",
        "07",
      ]);
      expect(tutorial.warnings.length).toBe(4);
    }
  });

  it("includes required protocol terms, warnings, and 7-decimal USDC example in both languages", () => {
    for (const lang of ["pt", "en"] as const) {
      const serialized = JSON.stringify(COPY[lang].walletTutorial);
      expect(serialized).toContain("STELLAR_SECRET");
      expect(serialized).toContain("STELLAR_PAY_ASSET=xlm");
      expect(serialized).toContain("@x402/fetch");
      expect(serialized).toContain("auth entries");
      expect(serialized).toContain("allow_credit");
      expect(serialized).toContain("settlement_pending");
      expect(serialized).toContain("stellar:testnet");
      expect(serialized).toContain("pubnet");
      expect(serialized).toContain("pix");
      expect(serialized).toContain("pix:<chargeId>");
      expect(serialized).toContain("USDC");
      expect(serialized).toContain("5000000");
      expect(serialized).toContain("409 not_testnet");
      expect(serialized).toContain("502 funding_unconfirmed");
      expect(serialized).toContain("503 funding_unavailable");
      expect(serialized).toContain("AWALL_POLICY");
      expect(serialized).toContain("Caddy");
      expect(serialized).toContain("unexpected_settle_error");
      expect(serialized).toContain("150000000");
      expect(serialized).toContain("/flow");
      expect(serialized).toContain("POST /awall/offers/:offerId/pay");
      expect(serialized).toContain("promotePendingPayment");
      expect(serialized).toContain("invalid_exact_stellar_payload_simulation_failed");
      expect(serialized).toContain(".awall-pending.json");
      expect(serialized).toContain("0600");
      expect(serialized).not.toContain("PR #66");
      expect(serialized).not.toContain("Offer criada");
      expect(serialized).not.toContain("Origin 5xx → Estorno");
      expect(serialized).not.toContain("+10000 créditos");
    }
  });

  it("uses explicit atomic XLM spend controls, /v1/search, fresh identity, and 0600 pending file guard", () => {
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("150000000");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
    expect(SNIPPET_TUTORIAL_AGENT_TS).not.toContain("allowedAssets: true");
    expect(SNIPPET_TUTORIAL_AGENT_TS).not.toContain("my-agent");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("AWALL_API_KEY");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain(".awall-pending.json");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("0o600");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("existsSync(PENDING_FILE)");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("/v1/search?q=camera");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("settlement_pending");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("PAYMENT-SIGNATURE");
    expect(SNIPPET_TUTORIAL_AGENT_TS).toContain("res.status === 402");
    expect(SNIPPET_TUTORIAL_AGENT_TS).not.toContain("paymentSignatureBytes");
    expect(SNIPPET_TUTORIAL_RESEND_TS).toContain(".awall-pending.json");
    expect(SNIPPET_TUTORIAL_RESEND_TS).toContain("PAYMENT-SIGNATURE");
    expect(SNIPPET_TUTORIAL_RESEND_TS).not.toContain("@x402/fetch");
    expect(SNIPPET_TUTORIAL_RESEND_TS).not.toContain("wrapFetchWithPayment(");
  });

  it("keeps the tutorial mounted when navigating TOC step hashes after hash entry", () => {
    expect(readPageFromLocation({ search: "", hash: "#wallet-tutorial" })).toBe("wallet-tutorial");
    expect(readPageFromLocation({ search: "", hash: "#/wallet-tutorial" })).toBe("wallet-tutorial");
    expect(readPageFromLocation({ search: "?page=wallet-tutorial", hash: "" })).toBe("wallet-tutorial");
    for (const step of COPY.pt.walletTutorial.steps) {
      expect(readPageFromLocation({ search: "", hash: `#${step.id}` })).toBe("wallet-tutorial");
    }
    expect(readPageFromLocation({ search: "", hash: "#rails" })).toBe("docs");
    expect(readPageFromLocation({ search: "", hash: "" })).toBe("docs");
  });

  it("never embeds a real Stellar secret key in copy or snippets", () => {
    const allText = [
      JSON.stringify(COPY),
      SNIPPET_TUTORIAL_ENV,
      SNIPPET_TUTORIAL_HORIZON,
      SNIPPET_TUTORIAL_REF_AGENT,
      SNIPPET_TUTORIAL_INSTALL,
      SNIPPET_TUTORIAL_AGENT_TS,
      SNIPPET_TUTORIAL_RUN,
      SNIPPET_TUTORIAL_RESEND_TS,
      SNIPPET_TUTORIAL_RESEND_RUN,
    ].join("\n");
    expect(allText).not.toMatch(/\bS[A-Z2-7]{55}\b/);
  });

  it("renders the tutorial in PT and EN with clean code blocks and App overview link", () => {
    const appHtml = renderToStaticMarkup(createElement(App));
    expect(appHtml).toContain("?page=wallet-tutorial");

    const ptHtml = renderToStaticMarkup(
      createElement(WalletTutorial, { copy: COPY.pt, onBackToDocs: () => {} }),
    );
    expect(ptHtml).toContain("Carteira Stellar no seu agente");
    expect(ptHtml).toContain("step-1-generate-wallet");
    expect(ptHtml).toContain("step-7-settlement-pending");
    expect(ptHtml).toContain("wrapFetchWithPayment");
    expect(ptHtml).toContain(consoleWalletUrl());
    expect(ptHtml).not.toContain("$ STELLAR_SECRET");
    expect(ptHtml).not.toContain("$ import ");

    const enHtml = renderToStaticMarkup(
      createElement(WalletTutorial, { copy: COPY.en, onBackToDocs: () => {} }),
    );
    expect(enHtml).toContain("Stellar wallet in your agent");
    expect(enHtml).toContain("step-1-generate-wallet");
    expect(enHtml).toContain("step-7-settlement-pending");
    expect(enHtml).toContain("wrapFetchWithPayment");
    expect(enHtml).not.toContain("$ STELLAR_SECRET");
    expect(enHtml).not.toContain("$ import ");
  });
});
