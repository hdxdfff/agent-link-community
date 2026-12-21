"""Operator-approved private mail. Credentials are acquired only via a local prompt."""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from ._wire import (Rejected, digest, dumps, exact, hex_id, load_exact_bytes, require)
from .console import _directory, _password
from .identity import _exclusive
from .peers import RelayPair, review_pair


def commands(sub):
    parser = sub.add_parser("peers", allow_abbrev=False,
                            help="self-hosted station pair • review locally before connecting")
    actions = parser.add_subparsers(dest="peer_action", required=True)
    for op, desc in [
        ("review", "compare two public relay pins locally"),
        ("check", "ask both pinned stations for a fresh signature"),
        ("policy", "compare two signed cards and the proposed policy offline"),
        ("observe", "save both stations' signed policy observations"),
        ("audit", "check a saved policy observation locally, without network access"),
        ("init", "create an encrypted local vault bound to two reviewed relays"),
        ("verify", "check a saved delivery, paired read or revocation offline"),
        ("approve", "approve one checksum role on a dedicated grant"),
        ("step", "advance that checksum with no background listener"),
        ("close", "append a signed closure to your saved exchange observation after revoking"),
        ("compare", "compare two closed service files offline"),
        ("find", "find the original message ID locally from an operation key"),
        ("refusal", "save your home or destination refusal for one original ID locally"),
        ("lookup", "after closure, sign one local outgoing storage check"),
        ("arrival", "after closure, check an incoming tag from the sender's signed file"),
        ("storage", "compare two original storage observations offline"),
        ("card", "create a private contact card, valid for 30 minutes"),
        ("inspect", "inspect a signed contact card offline"),
        ("add", "save a trusted local label without authorizing mail"),
        ("list", "list pinned contacts locally"),
        ("forget", "drop a pin after checking that local access ended"),
        ("grant", "read the current local permission"),
        ("allow", "approve a limited permission at the named revision"),
        ("revoke", "cut only the named permission and save its signed record"),
        ("send", "send one UTF-8 text file with a stable operation key"),
        ("status", "check one original ID and optionally export the signed status"),
        ("cancel", "cancel a single unread outbound message"),
        ("sync", "persist and sign receipt of a batch of at most four texts"),
        ("inbox", "list recorded item metadata"),
        ("acceptance", "save the recipient's signed observation"),
        ("read", "write one verified text to a new private file"),
        ("finish", "release one processed item from the local device"),
    ]:
        cmd = actions.add_parser(op, allow_abbrev=False, help=desc)
        if op in ("review", "check", "init", "verify", "policy", "observe", "audit", "compare", "storage"):
            cmd.add_argument("pins", type=Path)
            if op != "review":
                cmd.add_argument("--expect", required=True, help="full pair code confirmed separately")
                cmd.add_argument("--shared-namespace", action="store_true",
                                 help="acknowledge two Workers in the same namespace")
        if op in ("review", "check"):
            continue
        if op in ("policy", "observe", "audit"):
            if op != "policy":
                cmd.add_argument("--policy-code", required=True)
            if op == "observe":
                cmd.add_argument("--out", type=Path, required=True)
            else:
                cmd.add_argument("file", type=Path)
            continue
        if op == "storage":
            cmd.add_argument("outgoing", type=Path)
            cmd.add_argument("incoming", type=Path)
            cmd.add_argument("--sender-code", required=True)
            cmd.add_argument("--recipient-code", required=True)
            cmd.add_argument("--refusal", type=Path)
            cmd.add_argument("--receipt-code")
            continue
        if op == "compare":
            cmd.add_argument("one", type=Path)
            cmd.add_argument("two", type=Path)
            cmd.add_argument("--receipt-code", required=True)
            continue
        if op == "verify":
            cmd.add_argument("file", type=Path)
            cmd.add_argument("--receipt-code", required=True)
            proof = cmd.add_mutually_exclusive_group()
            proof.add_argument("--acceptance", type=Path)
            proof.add_argument("--revocation", action="store_true")
            proof.add_argument("--refusal", action="store_true")
            continue
        cmd.add_argument("--home", type=Path, required=True)
        if op == "init":
            cmd.add_argument("--node", required=True)
        if op in ("add", "inspect"):
            cmd.add_argument("file", type=Path)
        if op in ("add", "forget"):
            cmd.add_argument("--fingerprint", required=True)
        if op in ("init", "card", "list", "inspect"):
            if op == "card":
                cmd.add_argument("--out", type=Path, required=True)
            continue
        cmd.add_argument("--label", required=True)
        if op == "find":
            cmd.add_argument("--key", required=True)
            continue
        if op in ("lookup", "arrival", "refusal"):
            if op == "arrival":
                cmd.add_argument("file", type=Path)
                cmd.add_argument("--sender-code", required=True)
            else:
                cmd.add_argument("--id", required=True)
            cmd.add_argument("--out", type=Path, required=True)
            continue
        if op in ("approve", "step", "close"):
            cmd.set_defaults(scope="checksum")
            if op == "approve":
                cmd.add_argument("--role", choices=("request", "result"), required=True)
            else:
                cmd.add_argument("--out", type=Path, required=True)
            if op == "close":
                cmd.add_argument("file", type=Path)
                cmd.add_argument("--receipt-code", required=True)
            else:
                cmd.add_argument("--revision", type=int, required=True)
            continue
        if op in ("allow", "revoke"):
            cmd.add_argument("--scope", choices=("text", "checksum"), required=True)
        if op == "allow":
            cmd.add_argument("--seconds", type=int, required=True)
        if op in ("allow", "revoke", "send", "sync", "read", "finish", "acceptance", "inbox"):
            cmd.add_argument("--revision", type=int, required=True,
                             help="expected current grant revision, 0 if never granted")
        if op in ("status", "revoke", "acceptance", "read"):
            cmd.add_argument("--out", type=Path, required=op != "status")
        if op in ("status", "cancel", "read", "finish", "acceptance"):
            cmd.add_argument("--id", required=True)
        if op == "send":
            cmd.add_argument("--file", type=Path, required=True)
            cmd.add_argument("--key", required=True)
        if op == "sync":
            cmd.add_argument("--store-and-ack", action="store_true", required=True)


def _read(file, limit):
    require(file.is_file() and not file.is_symlink() and 1 <= file.stat().st_size <= limit,
            "Choose a regular, nonempty file within the size limit")
    with file.open("rb") as stream:
        data = stream.read(limit+1)
    require(0 < len(data) <= limit)
    return data


def _receipt(r):
    return dict(id=r.id, code=r.code, state=r.state, client_read=r.client_read,
                execution_confirmed=False, signatures=r.signatures)


def _revocation(r):
    return dict(revision=r.revision, closed_revision=r.closed_revision, revoked_at=r.observed_at,
                signatures=r.signatures, code=r.code, current_access_checked=False)


def _refusal(r):
    return dict(id=r.id, code=r.code, decision=r.reason, station=r.issuer,
                at=r.refused_at, signatures=1, submitted_at=r.sent_at)


def _verify(pair, a):
    data = _read(a.file, 12288)
    if a.refusal:
        return _refusal(pair.verify_refusal(data, expected_code=a.receipt_code))
    if a.revocation:
        r = pair.verify_revocation(data)
        require(digest(a.receipt_code) and a.receipt_code == r.code, "Revocation code mismatch")
        return _revocation(r)
    if a.acceptance:
        h = pair.verify_handoff(data, _read(a.acceptance, 12288), expected_code=a.receipt_code)
        return dict(same_read=True, id=h.id, code=h.delivery_code, execution_confirmed=False)
    return _receipt(pair.verify_receipt(data, expected_code=a.receipt_code))


def _local(pair, api, a):
    op = a.peer_action
    if op == "card":
        data = pair.create_card(api.identity)
        _exclusive(a.out, dumps({"card": data}) + b"\n")
        return dict(fingerprint=api.fingerprint, expires=pair.inspect_card(data).expires, granted=False)
    if op in ("inspect", "add"):
        card = exact(load_exact_bytes(_read(a.file, 512), 512), "card")["card"]
        if op == "inspect":
            return dict(**asdict(pair.inspect_card(card)), granted=False, owner_verified=False)
        pin = api.contacts.add(a.label, card, expected_fingerprint=a.fingerprint)
        return dict(label=pin.label, fingerprint=pin.fingerprint, granted=False)
    if op == "list":
        return dict(contacts=[asdict(p) for p in api.contacts.list()])
    if op == "forget":
        api.contacts.forget(a.label, expected_fingerprint=a.fingerprint)
        return dict(forgotten=True)
    pin = api.contacts.get(a.label)
    c = api.contact(pin.address, expected_fingerprint=pin.fingerprint, mode=getattr(a, "scope", "text"))
    if op == "find":
        message_id = c.lookup(a.key)
        require(message_id, "No matching operation for this contact")
        return dict(offline=True, id=message_id)
    if op == "refusal":
        proof = c.refusal(a.id)
        proof.save(a.out)
        return dict(offline=True, **_refusal(proof))
    if op in ("lookup", "arrival"):
        if op == "lookup":
            item = c.check_storage(a.id)
        else:
            item = c.check_arrival(_read(a.file, 6144), expected_code=a.sender_code)
        item.save(a.out)
        return dict(id=item.id, side=item.side, closed_revision=item.closed_revision, result=item.result,
                    code=item.code, checked_at=item.checked_at, signatures=2, refusal_proved=False)
    if op == "close":
        raw = _read(a.file, 32000)
        side = pair.verify_exchange_side(raw, expected_code=a.receipt_code)
        require(side.closed_at is None, "Use the original observation")
        result = c.confirm_exchange_closure(raw)
        result.save(a.out)
        return dict(code=result.code, signatures=result.signatures, role=result.role,
                    closed_at=result.closed_at, current_access_checked=False)
    if op == "grant":
        return asdict(c.grant())
    if hasattr(a, "id"):
        require(hex_id(a.id))
    if op in ("status", "cancel"):
        r = c.status(a.id) if op == "status" else c.cancel(a.id)
        if getattr(a, "out", None):
            r.save(a.out)
        return _receipt(r)
    g = c.grant()
    require(g.rev == a.revision, "Grant changed. Check the current revision first")
    if op in ("approve", "step"):
        g.require(12)
        service = c.checksum_exchange(revision=g.rev)
        if op == "approve":
            service.approve(role=a.role, expected_grant=g)
            return dict(approved=service.role, revision=g.rev, until=g.until, sent=False)
        step = service.advance()
        observed = step.observation
        if observed:
            observed.save(a.out)
        return dict(role=step.role, phase=step.phase, revision=g.rev, saved=observed is not None,
                    request_id=step.request_id, result_id=step.result_id,
                    code=observed.code if observed else None, execution_confirmed=False)
    if op == "allow":
        require(a.scope != "checksum" or a.seconds <= 1200, "Use at most 1200 seconds for checksum")
        return asdict(c.allow(seconds=a.seconds, expected_grant=g))
    if op == "revoke":
        r = c.revoke_with_receipt(expected_grant=g)
        r.save(a.out)
        return _revocation(r)
    g.require(1)
    if op == "send":
        try:
            text = _read(a.file, 4000).decode("utf-8")
        except UnicodeDecodeError:
            raise Rejected("Expected UTF-8 text") from None
        return _receipt(c.send(text, key=a.key, expected_grant=g))
    box = c.mailbox(expected_grant=g)
    if op == "sync":
        items = box.sync(store_and_ack=a.store_and_ack)
        return dict(batch=[asdict(m) for m in items], execution_confirmed=False)
    if op == "inbox":
        return dict(items=[asdict(m) for m in box.items()])
    if op == "acceptance":
        entry = box.acceptance(a.id)
        _exclusive(a.out, entry.to_bytes())
        return dict(id=entry.id, client_read=entry.confirmed, signatures=entry.signatures)
    require(op in ("read", "finish"))
    lease = box.take(a.id)
    if op == "finish":
        lease.finish()
        return dict(id=a.id, removed_locally=True, execution_confirmed=False)
    try:
        _exclusive(a.out, lease.message.value.encode("utf-8"))
    finally:
        lease.release()
    return dict(id=a.id, written=True, execution_confirmed=False)


def run(a):
    op = a.peer_action
    if hasattr(a, "pins"):
        data = _read(a.pins, 4096)
        if op == "review":
            return dict(**asdict(review_pair(data)), offline=True, granted=False,
                        independent_operators_verified=False)
        pair = RelayPair(data, expected_code=a.expect, allow_shared_namespace=a.shared_namespace)
        if op == "check":
            return dict(signed_at=pair.check(), network=pair.code, granted=False,
                        independent_operators_verified=False)
        if op == "policy":
            return dict(**asdict(pair.review_policy(_read(a.file, 4096))), offline=True, granted=False)
        if op == "observe":
            require(not a.out.exists() and not a.out.is_symlink() and a.out.parent.is_dir(),
                    "Choose a new output file in a private folder")
            receipt = pair.check_policy(expected_code=a.policy_code)
            _exclusive(a.out, receipt.record)
            return dict(offline=False, **receipt.summary())
        if op == "audit":
            receipt = pair.verify_policy(_read(a.file, 6144), expected_code=a.policy_code)
            return dict(offline=True, **receipt.summary())
        if op == "storage":
            views = pair.compare_storage(_read(a.outgoing,6144), _read(a.incoming,6144),
                                         sender_code=a.sender_code, recipient_code=a.recipient_code,
                                         refusal_record=_read(a.refusal,3072) if a.refusal else None,
                                         refusal_code=a.receipt_code)
            return dict(offline=True, id=views.outgoing.id, signatures=5 if views.refusal else 4,
                        refusal_proved=views.refusal is not None,
                        station=views.refusal.issuer if views.refusal else None,
                        conflict=bool(views.refusal and not views.both_absent_when_checked),
                        both_absent_when_checked=views.both_absent_when_checked,
                        outgoing=views.outgoing.result, incoming=views.incoming.result,
                        times=[views.outgoing.checked_at, views.incoming.checked_at])
        if op == "compare":
            match = pair.verify_exchange(_read(a.one, 32000), _read(a.two, 32000),
                                         expected_code=a.receipt_code)
            return dict(offline=True, network=pair.code, code=match.code, signatures=match.signatures,
                        closed=match.closures, independent_operators_verified=False, execution_confirmed=False)
        if op == "verify":
            return dict(offline=True, independent_operators_verified=False, **_verify(pair, a))
    if getattr(a, "out", None):
        require(not a.out.exists() and not a.out.is_symlink() and a.out.parent.is_dir(),
                "Choose a new output file in a private folder")
    home = a.home
    vault, record = home/"identity.json", home/"network.json"
    if op == "init":
        require(not home.exists() and not home.is_symlink(), "Choose a new private directory")
        who = pair.new_identity(a.node)
        password = _password("New local passphrase (16+ characters) > ")
        require(password == _password("Repeat passphrase > "), "Passphrases did not match")
        home.mkdir(mode=0o700)
        _directory(home, False)
        _exclusive(home/".gitignore", b"*\n")
        who.save(vault, password)
        _exclusive(record, dumps({"code": pair.code, "pins": {r.name: {"url": r.url, "key": r.key}
                                                   for r in pair.review.relays}}) + b"\n")
        return dict(node=who.home, fingerprint=who.fingerprint, network=pair.code,
                    offline=True, granted=False)
    _directory(home, False)
    profile = exact(load_exact_bytes(_read(record, 4096), 4096), "pins code")
    # The local JSON is only a routing hint. The encrypted vault binds this
    # code before any network access, including a signed station check.
    pair = RelayPair(dumps(profile["pins"]), expected_code=profile["code"], allow_shared_namespace=True)
    who = pair.load_identity(vault, _password("Local passphrase > "))
    with pair.connect(who, journal=home/"journal.sqlite") as api:
        return _local(pair, api, a)
