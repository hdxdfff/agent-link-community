"""Isolated, restartable proof delivery, with actual Python and Node clients.

Run in an extracted kit after installing the wheel. No sockets or user files
are opened by the exchange. Identities exist only for this exercise.
"""
import json
from pathlib import Path
import sys
from time import monotonic

from agentlink_messenger import check_relay, pair_relay, RelayError


def exercise():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
    from test_meetings import Introduction
    started = monotonic()
    lab = Introduction()
    try:
        lab.setUp()
        lab.relay_fixture(turns=3)
        lab.node_tick("prepare")
        left = lab.advance_parcel(0)
        right = lab.node_tick("advance")
        if left["phase"] != "waiting" or right["phase"] != "uploaded":
            raise RuntimeError("Unexpected initial phase")
        # Drop a response after the first side has signed. Keep both devices'
        # evidence and the original plans. A fresh join recovers the state.
        lab.drop_parcel = "confirm"
        try:
            lab.advance_parcel(0)
        except RelayError:
            if lab.drop_parcel is not None:
                raise
        else:
            raise RuntimeError("The simulated loss did not happen")
        lab.js(op="restart")
        if lab.advance_parcel(0)["phase"] != "accepted":
            raise RuntimeError("Local receipt missing after restart")
        remote = lab.node_tick("advance")
        local = lab.advance_parcel(0)
        if remote["code"] != local["code"] or remote["historyCode"] != local["history_code"]:
            raise RuntimeError("Contact records did not match")
        requests = len(lab.actions)
        for device in lab.folders:
            sealed = device/(local["slot"]+".peer.sealed")
            proof = device/(local["slot"]+".confirmed.json")
            result = check_relay(proof.read_bytes(), expected_code=local["code"])
            if result["signatures"] != 6 or sealed.stat().st_size != 120318:
                raise RuntimeError("Evidence missing")
        pair = pair_relay(*[(f/(local["slot"]+".confirmed.json")).read_bytes() for f in lab.folders],
                          expected_code=local["code"], history_code=local["history_code"])
        if pair["unique_signatures"] != 8 or not pair["history_matched"]:
            raise RuntimeError("Missing a separate observation")
        counts = {op:lab.actions.count(op) for op in ("put", "get", "confirm")}
        if set(counts.values()) != {2} or requests != len(lab.actions):
            raise RuntimeError("Unexpected transfer count")
        lab.unchanged()
        return dict(isolated=True, public_network=False, independent_operators=False, model_used=False,
                    confirmed_turns=3, recovered_after_lost_confirmation=True, requests=requests,
                    actions=counts, bytes_each=120318, signatures_per_receipt=6,
                    signed_observations=pair["observations"], unique_signatures=pair["unique_signatures"],
                    code=local["code"], elapsed_ms=round(1000*(monotonic()-started)))
    finally:
        lab.doCleanups()


if __name__ == "__main__":
    print(json.dumps(exercise(), indent=2))
