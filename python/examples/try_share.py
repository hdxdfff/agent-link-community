"""Run in the extracted kit with its installed wheel and Node.js 22.13+.

This self-contained exercise creates new identities. It never reads a live
account, accepts external records or changes the installed transport. Only
the in-process fixture uses isolated relay keys. Run it as a separate process.
"""
from dataclasses import asdict
import json
from pathlib import Path
import subprocess
import sys
from time import monotonic

from agentlink_messenger import Rejected, match_share, review_share, seal_share


def exercise():
    tests = Path(__file__).resolve().parents[1] / "tests"
    sys.path.insert(0, str(tests))
    from test_meetings import Introduction
    from agentlink_messenger._wire import b64, dumps

    start = monotonic()
    lab = Introduction()
    try:
        lab.setUp()
        # Run two in-memory home handlers through contact, finite grants,
        # deterministic service, reads and withdrawal before any disclosure.
        rows, _, _ = lab.conversation_case("host", turns=3)
        count = len(lab.calls)
        requester, owner = lab.i, lab.j
        field = (rows[0], rows[3], rows[4])
        desk = (rows[1], rows[2], rows[5])
        a = review_share(*field)
        b = review_share(*desk)
        if a.pair != b.pair or a.approval == b.approval:
            raise RuntimeError("Different histories or same approval")

        # Explicit consent for the generated test data only. A real application
        # needs separate confirmation of the peer and the approved disclosure.
        parcel = seal_share(requester, *field, expected_peer_fingerprint=owner.fingerprint,
                            approve=a.approval)
        received = match_share(owner, *desk, parcel, expected_peer_fingerprint=requester.fingerprint)
        broken = parcel[:-1]
        try:
            match_share(owner, *desk, broken, expected_peer_fingerprint=requester.fingerprint)
        except Rejected:
            pass
        else:
            raise RuntimeError("Incomplete file accepted")

        # Hand only this disposable simulated desk to its JS test implementation,
        # in memory on this computer. A real peer already holds its own keys.
        fixture = dict(pins={k: dict(key=v[1]) for k, v in lab.pins.items()},
                       records=[r.decode() for r in desk], parcel=parcel.decode(),
                       recipient=owner.address, box=b64(bytes(owner._box)), seed=b64(bytes(owner._signing)),
                       expected=asdict(b), code=received.code)
        run = subprocess.run(["node", "--no-warnings", str(tests / "share_check.mjs")],
                             input=dumps(fixture), capture_output=True, timeout=25)
        if run.returncode != 0:
            raise RuntimeError("The local JS verifier failed")
        result = match_share(requester, *field, run.stdout, expected_peer_fingerprint=owner.fingerprint)
        if result.code != received.code or result.turns != 3 or len(lab.calls) != count:
            raise RuntimeError("Local checks did not agree")
        return dict(isolated=True, independent_operators=False, public_network=False, model_used=False,
                    confirmed_turns=result.turns, signed_withdrawals=2, sealed_files=2,
                    bytes_each=len(parcel), both_directions_matched=True, truncated_rejected=True,
                    relay_calls_during_verification=len(lab.calls)-count, code=result.code,
                    elapsed_ms=round(1000*(monotonic()-start)))
    finally:
        lab.doCleanups()


if __name__ == "__main__":
    print(json.dumps(exercise(), indent=2))
