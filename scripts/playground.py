#!/usr/bin/env python3
"""End-to-end check of the reviewer path against a deployed AWall playground.

Run it through ``scripts/playground.sh``, which documents the inputs and is
the only supported entry point: the wrapper strips the credentials from the
environment and hands them over on file descriptors.

Threat model, one credential at a time:

* ``AWALL_ADMIN_TOKEN`` and ``ABACATEPAY_API_KEY`` arrive on fds 3 and 4
  (pipes the wrapper fills). This process is the only one that holds them and
  sends them, each to its own host only, in a header. No request follows a
  redirect, so a header never reaches a host the operator did not name.
* ``STELLAR_SECRET`` arrives on fd 5. This process never reads it: the fd
  becomes the signer's stdin and is closed here right after.
* Response headers and bodies stay in memory, are capped in size and never
  reach a file, argv, the environment or the terminal. What the terminal sees
  is either text written here or a value from a response that passed a strict
  type and format check (integers, enums, ids with an exact regex). Exception
  text from the network stack is never printed, since part of it (a status
  line, for one) can come from the peer.
* Every line of output also goes through ``scrub``, which removes the literal,
  base64 and URL-encoded forms of the credentials this process holds and any
  string shaped like a Stellar secret. That is the second line; the first is
  never printing response text.
* Children: only the signer (``node --import tsx``), started with a minimal
  environment that carries no credential.
"""

import base64
import hashlib
import http.client
import json
import os
import re
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse

# Close whatever the wrapper's process substitutions left behind past fd 5,
# before anything else opens a file.
os.closerange(6, 4096)

ADMIN_FD, PIX_KEY_FD, STELLAR_FD = 3, 4, 5
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIGN_TS = os.path.join(ROOT, "scripts", "playground-sign.ts")

REQUEST_TIMEOUT = 30.0
PAID_REQUEST_TIMEOUT = 120.0
SIGNER_TIMEOUT = 180.0
MAX_BODY = 2 * 1024 * 1024

# USDC SAC on stellar:testnet, the contract the playground must not announce.
USDC_TESTNET = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"

# Exact shapes of every value that may reach the terminal. ASCII classes only:
# `\d` and str.isdigit() accept non-ASCII digits.
IDENTITY_RE = re.compile(r"idt_k_[0-9a-f]{16}")
OFFER_RE = re.compile(r"ofr_[0-9A-Za-z_-]{21}")
PAYMENT_ID_RE = re.compile(r"pay_[0-9A-Za-z_-]{21}")
CHARGE_RE = re.compile(r"pix_char_[A-Za-z0-9]{1,64}|local_ofr_[0-9A-Za-z_-]{21}")
PROVIDER_CHARGE_RE = re.compile(r"pix_char_[A-Za-z0-9]{1,64}")
CONTRACT_RE = re.compile(r"C[A-Z2-7]{55}")
ACCOUNT_RE = re.compile(r"G[A-Z2-7]{55}")
TX_HASH_RE = re.compile(r"[0-9a-f]{64}")
PIX_KEY_RE = re.compile(r"pix:pix_char_[A-Za-z0-9]{1,64}")
ATOMIC_RE = re.compile(r"[0-9]{1,30}")
ISO_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z")
REASON_RE = re.compile(r"[a-z][a-z0-9_]{0,63}")
SIGNATURE_RE = re.compile(r"[A-Za-z0-9+/]{16,65536}={0,2}")
SEGMENT_RE = re.compile(r"[A-Za-z0-9._~-]{1,64}")
STELLAR_SECRET_SHAPE = re.compile(r"S[A-Z2-7]{55}")

CHARGE_STATUSES = {"PENDING", "PAID", "EXPIRED", "CANCELLED", "REFUNDED"}
DECISIONS = {"allow_free", "allow_credit", "payment_required", "refunded"}
RAILS = {"exact", "pix"}
NETWORKS = {"stellar:testnet", "stellar:pubnet"}
ASSET_CODES = {"XLM", "USDC", "BRL"}


class Failure(Exception):
    def __init__(self, label: str, reason: str) -> None:
        super().__init__(label)
        self.label = label
        self.reason = reason


# --- output -------------------------------------------------------------------

_FORMS: list[str] = []


def remember_secret(secret: str) -> None:
    """Register every encoding of `secret` that `scrub` must remove."""
    if len(secret) < 4:
        return
    raw = secret.encode("utf-8")
    std = base64.b64encode(raw).decode("ascii")
    url = base64.urlsafe_b64encode(raw).decode("ascii")
    forms = {secret, std, std.rstrip("="), url, url.rstrip("=")}
    for form in list(forms):
        quoted = urllib.parse.quote(form, safe="")
        forms.update({quoted, quoted.lower(), urllib.parse.quote_plus(form)})
    _FORMS.extend(sorted(forms, key=len, reverse=True))


def scrub(text: str) -> str:
    for form in _FORMS:
        text = text.replace(form, "[redacted]")
    return STELLAR_SECRET_SHAPE.sub("[redacted]", text)


def out(text: str) -> None:
    sys.stdout.write(scrub(text) + "\n")
    sys.stdout.flush()


def step(text: str) -> None:
    out(f"\n== {text}")


def note(text: str) -> None:
    out(f"   {text}")


def fail(label: str, reason: str) -> "None":
    raise Failure(label, reason)


# --- validation ---------------------------------------------------------------


def is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def as_int(value: object) -> "int | None":
    """An integer, or a string of ASCII digits (bigints travel as strings)."""
    if is_int(value):
        return value  # type: ignore[return-value]
    if isinstance(value, str) and ATOMIC_RE.fullmatch(value):
        return int(value)
    return None


def shaped(pattern: "re.Pattern[str]", value: object) -> "str | None":
    """`value` when it matches `pattern` and carries no credential form.

    A response value that holds a credential is refused outright, so it is
    neither printed nor sent on to another host (a charge id goes to the
    provider, for one).
    """
    if not (isinstance(value, str) and pattern.fullmatch(value)):
        return None
    return value if scrub(value) == value else None


def obj(value: object) -> dict:
    return value if isinstance(value, dict) else {}


def parse_json(body: bytes, label: str, what: str) -> object:
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        fail(label, f"{what} is not JSON")


def valid_netloc(parts: urllib.parse.SplitResult) -> bool:
    """A host (name, IPv4 or bracketed IPv6) and an optional port, no userinfo."""
    if "@" in parts.netloc or not parts.hostname:
        return False
    host = parts.hostname
    if parts.netloc.startswith("["):
        if not re.fullmatch(r"[0-9A-Fa-f:.]{2,45}", host):
            return False
    elif not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host):
        return False
    try:
        parts.port
    except ValueError:
        return False
    return True


def check_url(name: str, value: str) -> str:
    """Accept http(s)://host[:port][/path] with no userinfo, query or fragment."""
    parts = urllib.parse.urlsplit(value)
    if parts.scheme not in ("http", "https"):
        fail("preflight", f"{name} must start with http:// or https://")
    if "@" in value:
        fail("preflight", f"{name} must not carry user:password@ — pass credentials in their own variables")
    if parts.query or parts.fragment or "?" in value or "#" in value:
        fail("preflight", f"{name} must not carry a query or a fragment")
    if not valid_netloc(parts):
        fail("preflight", f"{name} has no valid host and port")
    path = parts.path.rstrip("/")
    if path and not all(SEGMENT_RE.fullmatch(s) for s in path.split("/")[1:]):
        fail("preflight", f"{name} has a path with characters outside [A-Za-z0-9._~-]")
    return f"{parts.scheme}://{parts.netloc}{path}"


def check_checkout(value: object, offer_id: str) -> "str | None":
    """The checkout link the gateway builds: <console base>/pay/<offerId>."""
    if not isinstance(value, str) or len(value) > 512:
        return None
    parts = urllib.parse.urlsplit(value)
    if parts.scheme not in ("http", "https") or not valid_netloc(parts):
        return None
    if parts.query or parts.fragment or "?" in value or "#" in value:
        return None
    segments = parts.path.split("/")[1:]
    if len(segments) < 2 or len(segments) > 8 or segments[-2:] != ["pay", offer_id]:
        return None
    if not all(SEGMENT_RE.fullmatch(s) for s in segments):
        return None
    return value if scrub(value) == value else None


# --- HTTP ---------------------------------------------------------------------


class Response:
    def __init__(self, code: int = 0, headers: "dict[str, str] | None" = None,
                 body: bytes = b"", error: str = "") -> None:
        self.code = code
        self.headers = headers or {}
        self.body = body
        self.error = error

    def header(self, name: str) -> str:
        return self.headers.get(name.lower(), "")


def request(method: str, url: str, headers: "dict[str, str] | None" = None,
         timeout: float = REQUEST_TIMEOUT, deadline: "float | None" = None) -> Response:
    """One request, no redirects, the whole exchange bounded by the deadline.

    `error` is one of a few fixed phrases; the exception text is dropped
    because part of it can come from the peer.
    """
    end = time.monotonic() + timeout
    if deadline is not None:
        end = min(end, deadline)
    parts = urllib.parse.urlsplit(url)
    target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
    result = Response(error="timed out")
    holder: dict = {}

    def run() -> None:
        nonlocal result
        try:
            left = max(end - time.monotonic(), 0.001)
            if parts.scheme == "https":
                conn: http.client.HTTPConnection = http.client.HTTPSConnection(
                    parts.hostname or "", parts.port, timeout=left,
                    context=ssl.create_default_context())
            else:
                conn = http.client.HTTPConnection(parts.hostname or "", parts.port, timeout=left)
            holder["conn"] = conn
            conn.connect()
            sock = conn.sock
            holder["sock"] = sock
            conn.request(method, target, headers=headers or {})
            sock.settimeout(max(end - time.monotonic(), 0.001))
            resp = conn.getresponse()
            seen: dict[str, str] = {}
            for name, value in resp.getheaders():
                seen.setdefault(name.lower(), value)
            chunks: list[bytes] = []
            size = 0
            while True:
                left = end - time.monotonic()
                if left <= 0:
                    result = Response(error="timed out")
                    return
                sock.settimeout(left)
                chunk = resp.read1(65536)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_BODY:
                    result = Response(error="sent a response larger than 2 MiB")
                    return
                chunks.append(chunk)
            result = Response(resp.status, seen, b"".join(chunks))
        except (TimeoutError, socket.timeout):
            result = Response(error="timed out")
        except ssl.SSLError:
            result = Response(error="failed the TLS handshake")
        except http.client.HTTPException:
            result = Response(error="sent a malformed HTTP response")
        except (OSError, ValueError):
            result = Response(error="did not connect")
        except Exception:  # noqa: BLE001 - never a traceback, never peer text
            result = Response(error="failed unexpectedly")
        finally:
            conn_ = holder.get("conn")
            if conn_ is not None:
                conn_.close()

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    worker.join(max(end - time.monotonic(), 0))
    if worker.is_alive():
        sock = holder.get("sock")
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        worker.join(1.0)
        return Response(error="timed out")
    return result


def unreachable(resp: Response) -> str:
    return resp.error or "did not answer"


# --- checks -------------------------------------------------------------------


def extra_of(entry: object) -> dict:
    return obj(obj(entry).get("extra"))


def check_terms(label: str, required: object) -> dict:
    require = lambda ok, why: ok or fail(label, why)  # noqa: E731
    require(isinstance(required, dict), "402 body is not an object")
    require(is_int(required.get("x402Version")) and required["x402Version"] == 2, "x402Version is not 2")
    accepts = required.get("accepts")
    require(isinstance(accepts, list) and accepts, "402 has no accepts")
    accepts = [a for a in accepts if isinstance(a, dict)]

    exact = [a for a in accepts if a.get("scheme") == "exact"]
    require(exact, "402 has no `exact` rail")
    offer_ids = {extra_of(a).get("offerId") for a in accepts}
    offer_ids.discard(None)
    require(len(offer_ids) == 1, f"rails disagree on offerId ({len(offer_ids)} distinct values)")
    offer_id = shaped(OFFER_RE, next(iter(offer_ids)))
    require(offer_id, "extra.offerId is not an ofr_ id")

    for entry in accepts:
        require(extra_of(entry).get("assetCode") != "USDC",
                "402 announces USDC, which the playground policy excludes")
        require(entry.get("asset") != USDC_TESTNET, "402 announces the USDC contract")

    xlm = [a for a in exact
           if a.get("network") == "stellar:testnet" and extra_of(a).get("assetCode") == "XLM"]
    require(xlm, "no `exact` rail for XLM on stellar:testnet")
    wrong = [a for a in exact if a not in xlm]
    require(not wrong, f"{len(wrong)} unexpected `exact` rail(s); the playground announces XLM only")
    require(extra_of(xlm[0]).get("areFeesSponsored") is True, "exact rail misses extra.areFeesSponsored")
    pack = extra_of(xlm[0]).get("packCredits")
    require(is_int(pack) and pack > 0, "exact rail has no integer packCredits")
    xlm_amount = shaped(ATOMIC_RE, xlm[0].get("amount"))
    require(xlm_amount, "exact rail amount is not an integer of stroops")
    xlm_asset = shaped(CONTRACT_RE, xlm[0].get("asset"))
    require(xlm_asset, "exact rail asset is not a Stellar contract id")

    pix = [a for a in accepts if a.get("scheme") == "pix"]
    require(pix, "402 has no `pix` rail")
    rail = pix[0]
    require(rail.get("network") == "pix:bcb", "pix network is not pix:bcb")
    require(rail.get("asset") == "BRL", "pix asset is not BRL")
    amount = shaped(ATOMIC_RE, rail.get("amount"))
    require(amount and int(amount) > 0, "pix amount is not an integer of centavos")
    pix_extra = extra_of(rail)
    status_url = pix_extra.get("statusUrl")
    require(isinstance(status_url, str) and status_url, "pix rail misses extra.statusUrl")
    charge_id = shaped(CHARGE_RE, pix_extra.get("chargeId"))
    require(charge_id, "pix rail extra.chargeId is not a pix_char_ (or local_) id")
    checkout = check_checkout(pix_extra.get("checkoutUrl"), offer_id)
    require(checkout, "pix rail extra.checkoutUrl is not <console>/pay/<offerId>")
    return {
        "offer_id": offer_id,
        "pack_credits": pack,
        "xlm_amount": xlm_amount,
        "xlm_asset": xlm_asset,
        "charge_id": charge_id,
        "checkout_url": checkout,
        "brl_cents": int(amount),
    }


def check_offer(label: str, body: object) -> dict:
    require = lambda ok, why: ok or fail(label, why)  # noqa: E731
    require(isinstance(body, dict), "offer body is not an object")
    require(body.get("status") == "pending", "offer is not pending")
    require(is_int(body.get("packCredits")) and body["packCredits"] > 0, "offer has no integer packCredits")
    require(is_int(body.get("amountCents")) and body["amountCents"] > 0, "offer has no integer amountCents")
    stellar = body.get("stellar")
    require(isinstance(stellar, dict), "offer has no stellar terms")
    require("usdc" not in stellar, "checkout offers USDC, which the playground excludes")
    xlm = obj(stellar.get("xlm"))
    require(shaped(CONTRACT_RE, xlm.get("asset")) and shaped(ATOMIC_RE, xlm.get("amount")),
            "checkout has no XLM terms")
    return {
        "pack_credits": body["packCredits"],
        "amount_cents": body["amountCents"],
        "pix_attached": bool(body.get("brCode")),
        "expires_at": shaped(ISO_RE, body.get("expiresAt")) or "at an unreadable time",
    }


def check_pix_charge(label: str, body: object, charge_id: str) -> str:
    """Validate `GET /v2/transparents/list?id=<chargeId>`.

    `data` is a list of charges and `devMode` lives on each one. Only a literal
    `true` proves a test charge.
    """
    data = body.get("data") if isinstance(body, dict) else None
    if not isinstance(data, list):
        fail(label, f"provider list response has no data array — cannot prove {charge_id} is a test charge")
    matches = [c for c in data if isinstance(c, dict) and c.get("id") == charge_id]
    if len(matches) != 1:
        fail(label, f"provider list carries {len(matches)} charge(s) for {charge_id}, expected exactly 1")
    if matches[0].get("devMode") is not True:
        fail(label, f"charge {charge_id} is not a devMode charge — refusing to settle it as a test")
    status = matches[0].get("status")
    return status if isinstance(status, str) and status in CHARGE_STATUSES else ""


def check_offer_paid(label: str, body: object) -> int:
    if not isinstance(body, dict):
        fail(label, "offer body is not an object")
    if body.get("status") != "paid":
        fail(label, "offer is not paid")
    credited = body.get("creditedCredits")
    if not (is_int(credited) and credited > 0):
        fail(label, "paid offer has no integer creditedCredits")
    return credited


def check_payment_response(label: str, value: str) -> dict:
    try:
        decoded = json.loads(base64.b64decode(value, validate=True).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        fail(label, "PAYMENT-RESPONSE does not decode")
    if not isinstance(decoded, dict):
        fail(label, "PAYMENT-RESPONSE is not an object")
    return {
        "success": decoded.get("success") is True,
        "transaction": shaped(TX_HASH_RE, decoded.get("transaction")) or "(unrecognized hash)",
        "network": decoded.get("network") if decoded.get("network") in NETWORKS else "(unrecognized network)",
        "payer": shaped(ACCOUNT_RE, decoded.get("payer")) or "(unrecognized account)",
        "error_reason": shaped(REASON_RE, decoded.get("errorReason")) or "an unrecognized reason",
    }


def check_grants(label: str, body: object, offer_id: str, pack: int, identity_id: str) -> dict:
    require = lambda ok, why: ok or fail(label, why)  # noqa: E731
    require(isinstance(body, dict) and isinstance(body.get("identity"), dict), "identity body is not an object")
    seen = body["identity"].get("id")
    require(isinstance(seen, str) and seen, "identity body has no id")
    require(seen == identity_id, f"identity body is for another identity, not {identity_id}")

    rows = body.get("payments")
    payments = [p for p in (rows if isinstance(rows, list) else [])
                if isinstance(p, dict) and p.get("offerId") == offer_id]
    settled = [p for p in payments if p.get("status") == "settled"]
    require(len(settled) == 1, f"expected 1 settled payment for {offer_id}, found {len(settled)}")
    paid = settled[0]
    paid_id = paid.get("id")
    require(isinstance(paid_id, str) and paid_id, "the offer's settled payment has no id")

    ledger = body.get("ledger")
    require(isinstance(ledger, list), "identity body has no ledger")
    grants = [e for e in ledger if isinstance(e, dict) and e.get("reason") == "grant"]
    require(len(grants) == 1, f"expected exactly 1 credit grant, found {len(grants)}")
    grant = grants[0]
    grant_identity = grant.get("identityId")
    require(isinstance(grant_identity, str) and grant_identity, "the credit grant has no identityId")
    require(grant_identity == identity_id, f"the credit grant belongs to another identity, not {identity_id}")
    delta = as_int(grant.get("deltaCredits"))
    require(delta == pack, f"the credit grant is not the {pack}-credit pack")
    grant_payment = grant.get("paymentId")
    require(isinstance(grant_payment, str) and grant_payment, "the credit grant has no paymentId")
    require(grant_payment == paid_id, "the credit grant's paymentId is not the offer's settled payment")
    balance = as_int(body["identity"].get("creditBalance"))
    require(balance is not None, "creditBalance is not an integer")
    rail = paid.get("rail") if paid.get("rail") in RAILS else "(unrecognized rail)"
    tx = (shaped(TX_HASH_RE, paid.get("txHash")) or shaped(PIX_KEY_RE, paid.get("idempotencyKey"))
          or shaped(TX_HASH_RE, paid.get("idempotencyKey")) or "(unrecognized reference)")
    return {"balance": balance, "grant_delta": delta, "rail": rail, "tx": tx}


def count_allow_credit(label: str, body: object, identity_id: str) -> int:
    if not (isinstance(body, dict) and isinstance(body.get("events"), list)):
        fail(label, "usage body has no events")
    # Only a later request this identity paid for and the origin served counts.
    # A different identity's event, or a 5xx the gateway refunded, proves
    # nothing about this offer.
    return sum(
        1
        for e in body["events"]
        if isinstance(e, dict)
        and e.get("decision") == "allow_credit"
        and e.get("identityId") == identity_id
        and is_int(e.get("originStatus"))
        and 200 <= e["originStatus"] < 300
    )


def summary_lines(label: str, body: object) -> list[str]:
    """The operator summary, built from validated numbers and enums only."""
    def need(ok: object, field: str, kind: str) -> None:
        if not ok:
            fail(label, f"summary field {field} is not {kind}")

    need(isinstance(body, dict), "(body)", "an object")
    need(body.get("window") == "1h", "window", "the 1h window asked for")
    start = shaped(ISO_RE, body.get("from"))
    need(start, "from", "an ISO-8601 UTC time")
    for field in ("requests", "credits", "recoveredRequests"):
        need(is_int(body.get(field)) and body[field] >= 0, field, "a non-negative integer")
    decisions = body.get("byDecision")
    need(isinstance(decisions, dict), "byDecision", "an object")
    for key, value in decisions.items():
        need(key in DECISIONS, "byDecision", "keyed by known decisions")
        need(is_int(value) and value >= 0, f"byDecision.{key}", "a non-negative integer")
    parts = ", ".join(f"{k} {v}" for k, v in sorted(decisions.items())) or "none"
    lines = [
        f"   window 1h from {start}",
        f"   requests {body['requests']} ({parts}), credits {body['credits']}",
        f"   recovered requests {body['recoveredRequests']}",
    ]
    revenue = body.get("revenue", [])
    need(isinstance(revenue, list), "revenue", "a list")
    for row in revenue:
        row = obj(row)
        need(row.get("rail") in RAILS, "revenue.rail", "exact or pix")
        code = row.get("code")
        code = code if code in ASSET_CODES else shaped(CONTRACT_RE, code)
        need(code, "revenue.code", "an asset code or contract id")
        need(shaped(ATOMIC_RE, row.get("amount")), "revenue.amount", "an integer string")
        need(is_int(row.get("count")) and row["count"] >= 0, "revenue.count", "a non-negative integer")
        lines.append(f"   revenue {row['rail']}/{code}: {row['amount']} in {row['count']} payment(s)")
    return lines


# --- flow ---------------------------------------------------------------------


class Run:
    def __init__(self) -> None:
        self.base = ""
        self.path = "/v1/search?q=camera"
        self.admin = ""
        self.pix_key = ""
        self.pix_base = "https://api.abacatepay.com/v2"
        self.max_quota = 150
        self.pix_wait = 600
        self.pix_poll = 5
        self.identity = ""
        self.offer = ""
        self.terms_body = b""
        self.terms: dict = {}
        self.offer_terms: dict = {}
        self.signer: "subprocess.Popen[bytes] | None" = None

    # -- helpers
    def admin_headers(self) -> dict:
        return {"Authorization": f"Bearer {self.admin}"}

    def get(self, path: str, headers: "dict | None" = None, **kw: object) -> Response:
        return request("GET", f"{self.base}{path}", headers, **kw)  # type: ignore[arg-type]

    @staticmethod
    def identity_of(key: str) -> str:
        return f"idt_k_{hashlib.sha256(key.encode('utf-8')).hexdigest()[:16]}"

    # -- steps
    def request_in_quota(self, leg: str, key: str) -> None:
        label = f"[{leg}] within-quota request"
        step(label)
        resp = self.get(self.path, {"x-api-key": key})
        if resp.code == 0:
            fail(label, f"GET {self.base}{self.path} {unreachable(resp)}")
        if resp.code != 200:
            fail(label, f"GET {self.base}{self.path} answered {resp.code}, not 200 — "
                        "is the free quota and the playground policy in force?")
        seen = resp.header("x-awall-identity")
        if not seen:
            fail(label, f"200 but no X-AWall-Identity header — {self.base} is not an AWall gateway")
        if seen != self.identity:
            fail(label, f"the gateway named another identity, expected {self.identity} for this x-api-key")
        left = as_int(resp.header("x-awall-free-remaining-credits"))
        note(f"200, identity {self.identity}, free credits left "
             f"{left if left is not None else '(not reported)'}")

    def spend_quota(self, leg: str, key: str) -> None:
        step(f"[{leg}] quota exhausted -> 402")
        for i in range(2, self.max_quota + 2):
            resp = self.get(self.path, {"x-api-key": key})
            if resp.code == 402:
                note(f"request {i} answered 402 (never 429)")
                if not resp.header("payment-required"):
                    fail(f"[{leg}] 402 terms", "402 without the PAYMENT-REQUIRED header")
                self.terms_body = resp.body
                return
            if resp.code != 200:
                why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
                fail(f"[{leg}] quota spend", f"request {i} {why}, not 200 or 402")
        fail(f"[{leg}] quota spend",
             f"no 402 after {self.max_quota} requests — is the one-request playground quota in force?")

    def read_terms(self, leg: str) -> None:
        step(f"[{leg}] 402 terms and offer")
        label = f"[{leg}] 402 terms"
        self.terms = check_terms(label, parse_json(self.terms_body, label, "402 body"))
        self.offer = self.terms["offer_id"]
        note(f"exact stellar:testnet  {self.terms['xlm_amount']} ({self.terms['xlm_asset']})")
        note(f"pix   pix:bcb          {self.terms['brl_cents']} centavos  ->  {self.terms['checkout_url']}")
        label = f"[{leg}] offer read"
        resp = self.get(f"/awall/offers/{self.offer}")
        if resp.code != 202:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"GET /awall/offers/{self.offer} {why}, not 202 pending")
        self.offer_terms = check_offer(label, parse_json(resp.body, label, "offer body"))
        pack = self.offer_terms["pack_credits"]
        if self.offer_terms["pix_attached"]:
            note(f"offer {self.offer} pending — pack {pack}, provider Pix charge attached")
        else:
            note(f"offer {self.offer} pending — pack {pack}, pix rail advertised, no provider charge attached")

    def verify_paid(self, leg: str, key: str, min_credit: int) -> dict:
        pack = self.offer_terms["pack_credits"]
        label = f"[{leg}] offer paid"
        step(label)
        resp = self.get(f"/awall/offers/{self.offer}")
        if resp.code != 200:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"GET /awall/offers/{self.offer} {why}, not 200 paid")
        credited = check_offer_paid(label, parse_json(resp.body, label, "offer body"))
        if credited != pack:
            fail(label, f"credited {credited} credits, expected the {pack} pack")
        note(f"offer {self.offer} paid, {credited} credits credited")

        label = f"[{leg}] ledger grant"
        step(label)
        resp = self.get(f"/awall/identities/{self.identity}", self.admin_headers())
        if resp.code != 200:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"GET /awall/identities/{self.identity} {why} — is AWALL_ADMIN_TOKEN valid?")
        grant = check_grants(label, parse_json(resp.body, label, "identity body"),
                             self.offer, pack, self.identity)
        note(f"one grant of {grant['grant_delta']} credits on rail {grant['rail']}, "
             f"payment {grant['tx']}, balance {grant['balance']}")

        label = f"[{leg}] paid-credit request"
        step(label)
        prev: "int | None" = grant["balance"]
        for i in range(1, 4):
            resp = self.get(self.path, {"x-api-key": key})
            if resp.code != 200:
                why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
                fail(label, f"request {why}, not 200")
            cost = as_int(resp.header("x-awall-cost-credits"))
            left = as_int(resp.header("x-awall-credits-remaining"))
            if cost is not None and left is not None and prev is not None and prev - cost == left:
                note(f"200 — balance {prev} -> {left} (paid credit, not a refilled quota)")
                break
            prev = left
            if i == 3:
                fail(label, "three requests and the paid balance never moved — the 200s came from the free quota")
        resp = self.get(f"/awall/usage?identityId={self.identity}&decision=allow_credit", self.admin_headers())
        if resp.code != 200:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"GET /awall/usage {why}")
        count = count_allow_credit(label, parse_json(resp.body, label, "usage body"), self.identity)
        if count < min_credit:
            fail(label, f"{count} allow_credit event(s) for {self.identity}, expected at least {min_credit}")
        note(f"{count} allow_credit event(s) for {self.identity}")
        return grant

    def read_summary(self, leg: str) -> None:
        label = f"[{leg}] stats summary"
        step(label)
        resp = self.get("/awall/stats/summary?window=1h", self.admin_headers())
        if resp.code != 200:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"GET /awall/stats/summary {why}")
        for line in summary_lines(label, parse_json(resp.body, label, "summary body")):
            out(line)

    def sign(self) -> str:
        """Run the signer: Stellar secret on stdin (fd 5, unread here), terms on a pipe."""
        label = "[exact] sign"
        node = shutil.which("node")
        if not node:
            fail(label, "node not found")
        env = {k: os.environ[k] for k in (
            "PATH", "HOME", "TMPDIR", "LANG", "STELLAR_NETWORK", "SOROBAN_RPC_URL",
            "STELLAR_PAY_ASSET", "AGENT_MAX_PAYMENT_USD") if k in os.environ}
        read_end, write_end = os.pipe()
        try:
            self.signer = subprocess.Popen(
                [node, "--import", "tsx", SIGN_TS, f"/dev/fd/{read_end}"],
                stdin=STELLAR_FD, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                pass_fds=(read_end,), cwd=ROOT, env=env)
        finally:
            os.close(read_end)
            os.close(STELLAR_FD)

        def feed() -> None:
            view = memoryview(self.terms_body)
            try:
                while view:
                    view = view[os.write(write_end, view):]
            except OSError:
                pass
            finally:
                os.close(write_end)

        threading.Thread(target=feed, daemon=True).start()
        try:
            stdout, _ = self.signer.communicate(timeout=SIGNER_TIMEOUT)
        except subprocess.TimeoutExpired:
            self.signer.kill()
            self.signer.wait()
            fail(label, f"the signer did not finish within {int(SIGNER_TIMEOUT)}s")
        code = self.signer.returncode
        self.signer = None
        reasons = {
            3: "STELLAR_SECRET did not reach the signer as a Stellar secret key",
            4: "the signer could not read the 402 terms",
            5: "the signer could not build a payment — check that the account is funded on "
               "testnet, SOROBAN_RPC_URL and AGENT_MAX_PAYMENT_USD",
        }
        if code != 0:
            fail(label, reasons.get(code, f"the signer exited {code} — run pnpm install and retry"))
        value = stdout.decode("ascii", "replace").strip()
        if not SIGNATURE_RE.fullmatch(value):
            fail(label, "the signer printed no base64 PAYMENT-SIGNATURE")
        return value

    def exact_leg(self, key: str) -> dict:
        self.identity = self.identity_of(key)
        self.request_in_quota("exact", key)
        self.spend_quota("exact", key)
        self.read_terms("exact")

        step("[exact] sign and pay (agent wallet)")
        signature = self.sign()
        note(f"PAYMENT-SIGNATURE produced ({len(signature)} base64 chars, secret never printed)")
        label = "[exact] paid request"
        resp = self.get(self.path, {"x-api-key": key, "PAYMENT-SIGNATURE": signature},
                        timeout=PAID_REQUEST_TIMEOUT)
        if resp.code != 200:
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail(label, f"paid request {why} — the gateway refused the signed payment")
        header = resp.header("payment-response")
        if header:
            settled = check_payment_response(label, header)
            if not settled["success"]:
                fail(label, f"settlement reported {settled['error_reason']}")
            note(f"200 — settled tx {settled['transaction']} on {settled['network']}, payer {settled['payer']}")
        else:
            note("200 — no PAYMENT-RESPONSE header (already-settled offer?)")
        grant = self.verify_paid("exact", key, 2)
        self.read_summary("exact")
        return {"identity": self.identity, "offer": self.offer, "tx": grant["tx"]}

    def pix_leg(self, key: str) -> dict:
        self.identity = self.identity_of(key)
        self.request_in_quota("pix", key)
        self.spend_quota("pix", key)
        self.read_terms("pix")

        label = "[pix] assisted payment"
        step("[pix] assisted payment (human step)")
        charge_id = self.terms["charge_id"]
        if not self.offer_terms["pix_attached"] or not PROVIDER_CHARGE_RE.fullmatch(charge_id):
            fail(label, f"offer {self.offer} carries charge {charge_id} but no provider charge is attached — "
                        "the deployment needs an AbacatePay key for the assisted leg")
        # One deadline for the whole step: the provider lookup, the simulate
        # call and the polling all finish inside PIX_WAIT_SECONDS or fail.
        deadline = time.monotonic() + self.pix_wait
        late = (f"no confirmation within {self.pix_wait}s — the assisted payment did not complete; run again "
                "and finish the human step (with ABACATEPAY_API_KEY exported the script simulates it itself)")
        amount = self.offer_terms["amount_cents"]
        expires = self.offer_terms["expires_at"]
        simulate = f"{self.pix_base}/transparents/simulate-payment?id={charge_id}"
        if self.pix_key:
            provider = {"Authorization": f"Bearer {self.pix_key}"}
            resp = request("GET", f"{self.pix_base}/transparents/list?id={charge_id}", provider, deadline=deadline)
            if resp.code == 0 and time.monotonic() >= deadline:
                fail(label, late)
            if resp.code != 200:
                why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
                fail(label, f"charge list {why} — cannot prove {charge_id} is a test charge "
                            "(the key needs TRANSPARENT:READ)")
            status = check_pix_charge(label, parse_json(resp.body, label, "provider list response"), charge_id)
            note(f"charge {charge_id} is a devMode charge" + (f" (status {status})" if status else ""))
            note(f"offer {self.offer} — {amount} centavos, charge {charge_id}, expires {expires}")
            note(f"HUMAN STEP: open {self.terms['checkout_url']} and pay the test Pix,")
            note("or simulate it with the dev-mode provider key:")
            note(f"  curl -X POST '{simulate}' -H 'Authorization: Bearer <dev-mode key>'")
            resp = request("POST", simulate, provider, deadline=deadline)
            if resp.code == 0 and time.monotonic() >= deadline:
                fail(label, late)
            if resp.code != 200:
                why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
                fail(label, f"simulate-payment {why} — check the dev-mode key scopes "
                            "(TRANSPARENT:CREATE) and the provider base URL")
            note(f"sandbox payment simulated for {charge_id}")
        else:
            note(f"offer {self.offer} — {amount} centavos, charge {charge_id}, expires {expires}")
            note(f"checkout: {self.terms['checkout_url']}")
            note(f"ABACATEPAY_API_KEY is not set — the script cannot prove charge {charge_id}")
            note("is a dev-mode charge, and it does not ask anyone to pay with a bank.")
            note("Whoever holds the store key must simulate the settlement:")
            note(f"  curl -X POST '{simulate}' -H 'Authorization: Bearer <store key>'")
            note(f"waiting for GET /awall/offers/{self.offer} to report paid")

        while True:
            if time.monotonic() >= deadline:
                fail(label, late)
            resp = self.get(f"/awall/offers/{self.offer}", deadline=deadline)
            if resp.code == 200 and time.monotonic() <= deadline:
                note(f"offer {self.offer} confirmed paid by the provider poll")
                break
            if resp.code == 410:
                fail(label, f"offer {self.offer} died unpaid (410)")
            if resp.code == 404:
                fail(label, f"offer {self.offer} vanished (404) mid-poll")
            if time.monotonic() >= deadline:
                if resp.code == 200:
                    fail(label, f"confirmation for {self.offer} arrived after the {self.pix_wait}s deadline "
                                "— a late payment is not a pass")
                fail(label, late)
            time.sleep(max(min(deadline - time.monotonic(), self.pix_poll), 0))
        grant = self.verify_paid("pix", key, 1)
        self.read_summary("pix")
        return {"identity": self.identity, "offer": self.offer, "charge": charge_id}

    def preflight(self, stellar_state: str) -> None:
        step("preflight")
        if not shutil.which("node"):
            fail("preflight", "node not found")
        base = os.environ.get("AWALL_BASE_URL", "")
        if not base:
            fail("preflight", "AWALL_BASE_URL is not set — export the deployment URL first")
        self.base = check_url("AWALL_BASE_URL", base)
        if not self.admin:
            fail("preflight", "AWALL_ADMIN_TOKEN is not set — the verification reads need the admin bearer")
        if stellar_state == "missing":
            fail("preflight", "STELLAR_SECRET is not set — the exact leg pays from a funded testnet account")
        if stellar_state != "ok":
            fail("preflight", "STELLAR_SECRET is not a Stellar secret key (56 chars, S...)")
        if not os.access(os.path.join(ROOT, "node_modules", ".bin", "tsx"), os.X_OK):
            fail("preflight", "dependencies are not installed — run pnpm install")
        for name, default in (("MAX_QUOTA_REQUESTS", "150"), ("PIX_WAIT_SECONDS", "600"),
                              ("PIX_POLL_SECONDS", "5")):
            value = os.environ.get(name, default)
            if not re.fullmatch(r"[0-9]{1,9}", value):
                fail("preflight", f"{name} must be a positive integer")
            setattr(self, {"MAX_QUOTA_REQUESTS": "max_quota", "PIX_WAIT_SECONDS": "pix_wait",
                           "PIX_POLL_SECONDS": "pix_poll"}[name], int(value))
        path = os.environ.get("PROTECTED_PATH", self.path)
        if not re.fullmatch(r"/[\x21-\x7e]{0,1024}", path) or "#" in path:
            fail("preflight", "PROTECTED_PATH must be an absolute path with no spaces or fragment")
        self.path = path
        self.pix_base = check_url("ABACATEPAY_BASE_URL",
                                  os.environ.get("ABACATEPAY_BASE_URL") or self.pix_base)
        for name, secret in (("AWALL_ADMIN_TOKEN", self.admin), ("ABACATEPAY_API_KEY", self.pix_key)):
            if any(c in secret for c in "\r\n\0"):
                fail("preflight", f"{name} carries a line break")

        resp = self.get("/healthz")
        body = None
        if resp.code == 200:
            try:
                body = json.loads(resp.body.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                body = None
        if resp.code != 200 or not (isinstance(body, dict) and body.get("ok") is True):
            why = unreachable(resp) if resp.code == 0 else f"answered {resp.code}"
            fail("preflight", f"GET {self.base}/healthz {why} — is this an AWall deployment?")
        note("gateway healthy")
        if not self.pix_key:
            note("ABACATEPAY_API_KEY is not set — the script cannot prove the Pix charge")
            note("is a dev-mode charge. The assisted leg will show the checkout and wait")
            note("for whoever holds the store key (TRANSPARENT:READ + TRANSPARENT:CREATE)")
            note("to simulate the settlement; it does not ask anyone to pay with a bank.")

    def main(self, stellar_state: str) -> None:
        self.preflight(stellar_state)
        run_id = f"pg-{int(time.time())}-{os.urandom(4).hex()}"
        exact = self.exact_leg(f"{run_id}-x")
        pix = self.pix_leg(f"{run_id}-p")
        step("done")
        note(f"exact leg: identity {exact['identity']}, offer {exact['offer']}, tx {exact['tx']}")
        note(f"pix leg:   identity {pix['identity']}, offer {pix['offer']}, charge {pix['charge']}")
        note("all checks passed")


def read_fd(fd: int) -> str:
    chunks = []
    while True:
        chunk = os.read(fd, 65536)
        if not chunk:
            break
        chunks.append(chunk)
    os.close(fd)
    return b"".join(chunks).decode("utf-8", "replace")


def main(argv: list[str]) -> int:
    # Whatever the caller exported, nothing this process starts inherits it.
    for name in ("AWALL_ADMIN_TOKEN", "ABACATEPAY_API_KEY", "STELLAR_SECRET"):
        os.environ.pop(name, None)
    stellar_state = ""
    for arg in argv[1:]:
        if arg.startswith("--stellar-secret="):
            stellar_state = arg.split("=", 1)[1]
    run = Run()

    def on_signal(signum: int, _frame: object) -> None:
        raise Failure("interrupted", f"signal {signum}")

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    signal.signal(signal.SIGHUP, on_signal)
    try:
        try:
            run.admin = read_fd(ADMIN_FD).strip()
            run.pix_key = read_fd(PIX_KEY_FD).strip()
            os.fstat(STELLAR_FD)
        except OSError:
            step("preflight")
            fail("preflight", "start the check with scripts/playground.sh, which passes the credentials")
        remember_secret(run.admin)
        remember_secret(run.pix_key)
        run.main(stellar_state)
        return 0
    except Failure as failure:
        sys.stdout.flush()
        sys.stderr.write(scrub(f"FAIL {failure.label}: {failure.reason}") + "\n")
        sys.stderr.flush()
        return 130 if failure.label == "interrupted" else 1
    except Exception as error:  # noqa: BLE001 - a check never prints a traceback
        sys.stderr.write(f"FAIL internal: unexpected {type(error).__name__}\n")
        return 1
    finally:
        if run.signer is not None and run.signer.poll() is None:
            run.signer.kill()
            run.signer.wait()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
