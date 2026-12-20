"""One request, one reply and two closures using the kit's local SQLite homes.

Run from the extracted developer kit after installing its wheel. No listener,
public address, real account or model is needed. All test identities are new.
"""
from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile
from time import monotonic

from agentlink_messenger import Identity, Messenger, Pending, RelayError


def example():
    # The custom pins and the private matcher are ONLY for the developer kit's
    # two in-memory relays. Never take relay keys from a proof or an address.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
    from test_interop import Fixture
    from agentlink_messenger.exchange_receipt import _match
    started = monotonic()
    lab = Fixture()
    try:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            ids = [Identity(name, _pins=lab.pins) for name in ("cedar", "pine")]
            amounts = {"send": 0, "read": 0}
            original = []

            def drop(op, query, response):
                # The home already committed. Hide only the reply from this client.
                if op in amounts:
                    amounts[op] += 1
                    raise RelayError()
                return response

            def application(i):
                return Messenger(ids[i], journal=root/(str(i)+".sqlite"), _test=(lab.pins, lab))

            def contact(client, i):
                other = ids[1-i]
                return client.contact(other.address, expected_fingerprint=other.fingerprint, mode="checksum")

            grants = []
            for i, role in enumerate(("request", "result")):
                with application(i) as client:
                    c = contact(client, i)
                    g = c.allow(seconds=600)
                    grants.append(g)
                    run = c.checksum_exchange(revision=g.rev)
                    run.approve(role=role, expected_grant=g)

            lab.hook = drop

            def advance(i):
                with application(i) as client:
                    c = contact(client, i)
                    return c.checksum_exchange(revision=grants[i].rev).advance()

            def need(condition):
                if not condition:
                    raise RuntimeError("Unexpected outcome in the isolated exchange")

            for i in (0, 1):
                try:
                    advance(i)
                except Pending as e:
                    original.append(e.message_id)
                else:
                    raise RuntimeError("The simulated lost response was not detected")
            entries = [advance(0), advance(1)]
            for r in entries:
                need(r.phase == "observed" and [r.request_id, r.result_id] == original)
            a, b = [r.observation for r in entries]
            need(a.code == b.code)
            completed = []
            for i, record in enumerate((a, b)):
                with application(i) as client:
                    c = contact(client, i)
                    c.revoke(revision=grants[i].rev)
                    final = c.confirm_exchange_closure(record.to_bytes())
                    completed.append(final.to_bytes())
            match = _match(*completed, b.code, lab.pins, True)
            need(match.signatures == 20 and match.closures == 2 and amounts == {"send": 2, "read": 2})
            need(not match.independent_operators_confirmed and not match.execution_confirmed)
            need(lab.call("inferences") == 0)
            return dict(isolated=True, public_network=False, independent_operators=False, model_invoked=False,
                        simulated_lost_responses=sum(amounts.values()), sends=amounts["send"],
                        acknowledgements=amounts["read"], matched_original_ids=True,
                        signatures=match.signatures, closures=match.closures,
                        elapsed_ms=round(1000*(monotonic()-started)))
    finally:
        lab.close()


if __name__ == "__main__":
    print(json.dumps(example(), indent=2))
