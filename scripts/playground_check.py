#!/usr/bin/env python3
"""Assertions for scripts/playground.sh.

Each subcommand reads a JSON document (a file path, or ``-`` for stdin),
checks the invariants the reviewer cares about and prints shell assignments
of the values the caller needs next, so ``eval "$(playground_check.py ...)"``
is safe: every value goes through ``shlex.quote``. A failed check exits
non-zero with a one-line reason on stderr, which the shell reports as the
step that failed.
"""

import base64
import hashlib
import json
import re
import shlex
import sys

# USDC SAC on stellar:testnet, the contract the playground must not announce.
USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"


def die(reason: str) -> "None":
    print(f"playground_check: {reason}", file=sys.stderr)
    raise SystemExit(1)


def load(path: str) -> object:
    try:
        text = sys.stdin.read() if path == "-" else open(path, encoding="utf-8").read()
    except OSError as error:
        die(str(error))
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        die(f"not JSON: {error}")


def emit(**assignments: object) -> None:
    for key, value in assignments.items():
        print(f"{key}={shlex.quote(str(value))}")


def require(condition: object, reason: str) -> None:
    if not condition:
        die(reason)


def extra_of(entry: object) -> dict:
    if not isinstance(entry, dict):
        return {}
    extra = entry.get("extra")
    return extra if isinstance(extra, dict) else {}


def cmd_identity(source: str) -> None:
    # The api key arrives on stdin so it never sits on a command line.
    api_key = sys.stdin.read().strip() if source == "-" else source
    require(api_key, "empty api key")
    digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
    emit(identity_id=f"idt_k_{digest[:16]}")


def cmd_terms(path: str) -> None:
    required = load(path)
    require(isinstance(required, dict), "402 body is not an object")
    require(required.get("x402Version") == 2, f"x402Version is {required.get('x402Version')!r}, not 2")
    accepts = required.get("accepts")
    require(isinstance(accepts, list) and accepts, "402 has no accepts")
    accepts = [a for a in accepts if isinstance(a, dict)]

    exact = [a for a in accepts if a.get("scheme") == "exact"]
    require(exact, "402 has no `exact` rail")
    offer_ids = {extra_of(a).get("offerId") for a in accepts}
    offer_ids.discard(None)
    require(len(offer_ids) == 1, f"rails disagree on offerId: {sorted(offer_ids)}")

    for entry in accepts:
        require(extra_of(entry).get("assetCode") != "USDC",
                "402 announces USDC, which the playground policy excludes")
        require(entry.get("asset") != USDC_TESTNET, "402 announces the USDC contract")

    xlm = [
        a
        for a in exact
        if a.get("network") == "stellar:testnet" and extra_of(a).get("assetCode") == "XLM"
    ]
    require(xlm, "no `exact` rail for XLM on stellar:testnet")
    wrong = [extra_of(a).get("assetCode", a.get("asset")) for a in exact if a not in xlm]
    require(not wrong, f"unexpected `exact` asset(s) {wrong}; the playground announces XLM only")
    require(extra_of(xlm[0]).get("areFeesSponsored") is True,
            "exact rail misses extra.areFeesSponsored")
    pack = extra_of(xlm[0]).get("packCredits")
    require(isinstance(pack, int) and pack > 0, "exact rail has no integer packCredits")

    pix = [a for a in accepts if a.get("scheme") == "pix"]
    require(pix, "402 has no `pix` rail")
    rail = pix[0]
    require(rail.get("network") == "pix:bcb", f"pix network is {rail.get('network')!r}, not pix:bcb")
    require(rail.get("asset") == "BRL", f"pix asset is {rail.get('asset')!r}, not BRL")
    amount = rail.get("amount", "")
    require(isinstance(amount, str) and amount.isdigit() and int(amount) > 0,
            f"pix amount {amount!r} is not an integer of centavos")
    pix_extra = extra_of(rail)
    for field in ("checkoutUrl", "statusUrl", "chargeId"):
        require(isinstance(pix_extra.get(field), str) and bool(pix_extra[field]),
                f"pix rail misses extra.{field}")

    emit(
        offer_id=next(iter(offer_ids)),
        pack_credits=pack,
        xlm_amount=xlm[0].get("amount"),
        xlm_asset=xlm[0].get("asset"),
        charge_id=pix_extra["chargeId"],
        checkout_url=pix_extra["checkoutUrl"],
        status_url=pix_extra["statusUrl"],
        brl_cents=int(amount),
    )


def cmd_offer(path: str) -> None:
    body = load(path)
    require(isinstance(body, dict), "offer body is not an object")
    require(body.get("status") == "pending", f"offer is {body.get('status')!r}, not pending")
    require(isinstance(body.get("packCredits"), int) and body["packCredits"] > 0,
            "offer has no integer packCredits")
    require(isinstance(body.get("amountCents"), int) and body["amountCents"] > 0,
            "offer has no integer amountCents")
    stellar = body.get("stellar")
    require(isinstance(stellar, dict), "offer has no stellar terms")
    require("usdc" not in stellar, "checkout offers USDC, which the playground excludes")
    xlm = stellar.get("xlm")
    require(isinstance(xlm, dict) and xlm.get("asset") and xlm.get("amount"),
            "checkout has no XLM terms")
    emit(
        pack_credits=body["packCredits"],
        amount_cents=body["amountCents"],
        xlm_amount=xlm["amount"],
        xlm_asset=xlm["asset"],
        pix_attached=1 if body.get("brCode") else 0,
        expires_at=body.get("expiresAt") or "",
    )


def cmd_pix_charge(path: str, charge_id: str) -> None:
    """Validate a `GET /v2/transparents/list?id=<chargeId>` response.

    `data` is a list of charge objects; `devMode` lives there, not on the
    `check` endpoint. Only a literal `true` proves a test charge, and the
    failure lines quote no provider field — a provider may echo anything.
    """
    body = load(path)
    data = body.get("data") if isinstance(body, dict) else None
    require(isinstance(data, list),
            f"provider list response has no data array — cannot prove {charge_id} is a test charge")
    matches = [c for c in data if isinstance(c, dict) and c.get("id") == charge_id]
    require(len(matches) == 1,
            f"provider list carries {len(matches)} charge(s) for {charge_id}, expected exactly 1")
    charge = matches[0]
    require(charge.get("devMode") is True,
            f"charge {charge_id} is not a devMode charge — refusing to settle it as a test")
    status = charge.get("status")
    emit(charge_status=status if isinstance(status, str) and re.fullmatch(r"[A-Z_]{1,40}", status) else "")


def cmd_offer_paid(path: str) -> None:
    body = load(path)
    require(isinstance(body, dict), "offer body is not an object")
    require(body.get("status") == "paid", f"offer is {body.get('status')!r}, not paid")
    require(isinstance(body.get("creditedCredits"), int) and body["creditedCredits"] > 0,
            "paid offer has no creditedCredits")
    emit(credited_credits=body["creditedCredits"])


def cmd_payment_response(value: str) -> None:
    try:
        decoded = json.loads(base64.b64decode(value).decode("utf-8"))
    except (ValueError, json.JSONDecodeError) as error:
        die(f"PAYMENT-RESPONSE does not decode: {error}")
    require(isinstance(decoded, dict), "PAYMENT-RESPONSE is not an object")
    emit(
        success="true" if decoded.get("success") is True else "false",
        transaction=decoded.get("transaction") or "",
        network=decoded.get("network") or "",
        payer=decoded.get("payer") or "",
        error_reason=decoded.get("errorReason") or "",
    )


def cmd_grants(path: str, offer_id: str, pack: str, identity_id: str) -> None:
    body = load(path)
    require(isinstance(body, dict) and isinstance(body.get("identity"), dict),
            "identity body is not an object")
    seen = body["identity"].get("id")
    require(isinstance(seen, str) and bool(seen), "identity body has no id")
    require(seen == identity_id,
            f"identity body is for {seen!r}, not {identity_id}")

    rows = body.get("payments")
    payments = [p for p in (rows if isinstance(rows, list) else [])
                if isinstance(p, dict) and p.get("offerId") == offer_id]
    settled = [p for p in payments if p.get("status") == "settled"]
    require(len(settled) == 1, f"expected 1 settled payment for {offer_id}, found {len(settled)}")
    paid = settled[0]
    paid_id = paid.get("id")
    require(isinstance(paid_id, str) and bool(paid_id),
            "the offer's settled payment has no id")

    ledger = body.get("ledger")
    require(isinstance(ledger, list), "identity body has no ledger")
    grants = [e for e in ledger if isinstance(e, dict) and e.get("reason") == "grant"]
    require(len(grants) == 1, f"expected exactly 1 credit grant, found {len(grants)}")
    grant = grants[0]
    grant_identity = grant.get("identityId")
    require(isinstance(grant_identity, str) and bool(grant_identity),
            "the credit grant has no identityId")
    require(grant_identity == identity_id,
            f"grant belongs to {grant_identity!r}, not {identity_id}")
    require(str(grant.get("deltaCredits")) == str(pack),
            f"grant is {grant.get('deltaCredits')} credits, expected {pack}")
    grant_payment = grant.get("paymentId")
    require(isinstance(grant_payment, str) and bool(grant_payment),
            "the credit grant has no paymentId")
    require(grant_payment == paid_id,
            f"grant paymentId {grant_payment!r} is not the offer's "
            f"settled payment {paid_id!r}")
    balance = body["identity"].get("creditBalance", "")
    require(str(balance).isdigit(), f"creditBalance {balance!r} is not an integer")
    emit(
        balance=balance,
        grant_delta=grants[0]["deltaCredits"],
        rail=paid.get("rail") or "",
        tx=paid.get("txHash") or paid.get("idempotencyKey") or "",
        idempotency_key=paid.get("idempotencyKey") or "",
    )


def cmd_allow_credit(path: str, identity_id: str) -> None:
    body = load(path)
    require(isinstance(body, dict) and isinstance(body.get("events"), list),
            "usage body has no events")
    # Only a later request this identity paid for and the origin served counts.
    # A different identity's event, or a 5xx the gateway refunded, proves
    # nothing about this offer.
    count = sum(
        1
        for e in body["events"]
        if isinstance(e, dict)
        and e.get("decision") == "allow_credit"
        and e.get("identityId") == identity_id
        and isinstance(e.get("originStatus"), int)
        and 200 <= e["originStatus"] < 300
    )
    emit(allow_credit=count)


def cmd_summary(path: str) -> None:
    body = load(path)
    require(isinstance(body, dict), "summary body is not an object")
    decisions = body.get("byDecision") or {}
    parts = ", ".join(f"{k} {v}" for k, v in sorted(decisions.items())) or "none"
    print(f"   window {body.get('window')} from {body.get('from')}")
    print(f"   requests {body.get('requests')} ({parts}), credits {body.get('credits')}")
    print(f"   recovered requests {body.get('recoveredRequests')}")
    for row in body.get("revenue") or []:
        print(f"   revenue {row.get('rail')}/{row.get('code', row.get('asset'))}: "
              f"{row.get('amount')} in {row.get('count')} payment(s)")


COMMANDS = {
    "identity": cmd_identity,
    "terms": cmd_terms,
    "offer": cmd_offer,
    "offer-paid": cmd_offer_paid,
    "payment-response": cmd_payment_response,
    "pix-charge": cmd_pix_charge,
    "grants": cmd_grants,
    "allow-credit": cmd_allow_credit,
    "summary": cmd_summary,
}


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[1] not in COMMANDS:
        print(f"usage: playground_check.py <{'|'.join(COMMANDS)}> [args]", file=sys.stderr)
        return 2
    try:
        COMMANDS[argv[1]](*argv[2:])
    except SystemExit:
        raise
    except Exception as error:
        # A checker never prints a traceback: the shell surfaces one line.
        die(f"unexpected {type(error).__name__}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
