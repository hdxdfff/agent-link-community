"""Collect existing signed reads on one approved contact. No new acknowledgements."""
from __future__ import annotations

from ._wire import PINS, hex_id, integer, loads, require
from .client import Messenger
from .folio import _checked, _line
from .meeting_receipt import verify_meeting


@_checked
def collect_folio(api: Messenger, label: str, introduction: bytes, *, revision: int,
                  message_ids=(), all_messages=False, live=False) -> dict[str, bytes]:
    """Obtain 2–8 original, read-confirmed records plus the signed introduction.

    Specify individual full IDs or explicitly select the entire grant window.
    Collect both sides before either revokes. A withdrawal must be saved separately.
    Never consumes an inbox, creates a grant, signs a read or transmits to the peer.
    """
    require(live is True and integer(revision, 1) and type(all_messages) is bool)
    require(isinstance(api, Messenger) and api._db.persistent and api._pins == PINS)
    require(type(message_ids) in (list, tuple) and len(message_ids) <= 8 and
            all(hex_id(mid) for mid in message_ids))
    selected = set(message_ids)
    require(len(selected) == len(message_ids) and
            ((all_messages and not selected) or (not all_messages and 2 <= len(selected) <= 8)),
            "Select 2 to 8 distinct message IDs or explicitly choose this entire grant window")
    raw = _line(introduction, 7600)
    doc = loads(raw, 7600, compact=True)
    intro = verify_meeting(raw)
    book = api.contacts
    pin = book.get(label)
    require(doc["query"]["p"]["src"] == api.address and
            {intro.host_fingerprint, intro.guest_fingerprint} == {api.fingerprint, pin.fingerprint},
            "Choose your own signed introduction for this exact saved contact")
    contact = api.contact(pin.address, expected_fingerprint=pin.fingerprint)
    # Never replace missing IDs with recent messages. No fetch of unlisted mail.
    rows = {r["id"]: r for r in api._db._rows(contact.address)
            if r["kind"] == "text" and r["rev"] == revision and (all_messages or r["id"] in selected)}
    require(2 <= len(rows) <= 8 and (all_messages or set(rows) == selected)
            and {r["dir"] for r in rows.values()} == {"in", "out"},
            "Select one local message in each direction from the original grant")
    for row in rows.values():
        if row["dir"] == "in":
            require(row.get("device") in ("ready", "finished") and row.get("read"),
                    "Finish reconciling the local inbox before collecting its receipts")
    grant = contact.grant()
    require(grant.rev == revision, "Check the original text grant revision")
    box = contact.mailbox(expected_grant=grant)
    data = {"contact.meet.json": raw}
    for mid, row in sorted(rows.items()):
        require(book.get(label) == pin)
        api._db.require_grant(row, grant)
        if row["dir"] == "in":
            record = box.acceptance(mid)
        else:
            record = contact.status(mid)
            require(record.client_read, "Wait for the other device to sign its read first")
        data[mid+"."+row["dir"]+".json"] = _line(record.to_bytes(), 12_288)
    require(book.get(label) == pin and contact.grant() == grant)
    # Reserve room for the final withdrawal. Nothing is written on a partial read.
    require(sum(map(len, data.values())) <= 56_000-3000, "Select a smaller complete group")
    return data
