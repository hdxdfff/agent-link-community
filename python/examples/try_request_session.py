"""Drive both ends with one local approval. This example uses no network or model."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import tempfile
from time import monotonic

from agentlink_messenger import (Handler, Identity, Messenger, Pending, RelayError,
                                 match_requester, verify_requester)


def service(q):
    # Only the local owner chooses this implementation.
    if q.number == 1 and q.text == "sort 72 11 34":
        return "11 34 72"
    if q.number == 2 and q.text == "middle" and q.history[-1][1] == "11 34 72":
        return "34"
    if q.number == 3 and q.text == "range" and q.history[0][0] == "sort 72 11 34":
        return "61"
    raise ValueError("Unexpected input")


def exchange(runtime, questions, expected, *, drop=False):
    # _test and _pins are only for the isolated kit fixtures.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"tests"))
    from test_interop import Fixture
    started = monotonic()
    world = Fixture()
    actions, dropped = [], []
    try:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            visitor = Identity("cedar", _pins=world.pins)
            host = Identity("pine", _pins=world.pins)

            def device(me):
                return Messenger(me, journal=root/me.home, query_retries=1, _test=(world.pins, world))

            def peer(client, other):
                return client.contact(other.address, expected_fingerprint=other.fingerprint)

            def disconnect(op, query, response):
                # After each operation has been durably processed, hide one
                # response to the question send and one to the read of its answer.
                if drop and query["p"].get("src") == visitor.address:
                    if (op == "send" and not dropped) or (op == "read" and dropped == ["send"]):
                        dropped.append(op)
                        raise RelayError()
                return response

            with device(host) as server, device(visitor) as control:
                b, a = peer(server, visitor), peer(control, host)
                grant = a.allow(seconds=600)
                other = b.allow(seconds=600)
                job = b.responder(key="demo-request")
                plan = None

                def advance(event):
                    nonlocal plan
                    if event.phase not in ("listening", "submitted"):
                        return
                    # Each callback reopens the requester's journal, just as an
                    # application might do after a restart.
                    with device(visitor) as client:
                        c = peer(client, host)
                        if plan is None:
                            first, = c.receive()
                            inv = c.invitation(first)
                            req = c.request_session(inv.session)
                            # This test owns both temporary accounts and approves
                            # these exact questions for the test invitation only.
                            plan = req.authorize(inv, questions=questions, expected_grant=grant,
                                                 confirm_booking=inv.booking, until=inv.until)
                        req = c.request_session(plan.session)
                        try:
                            state = req.advance(confirm_code=plan.code)
                        except Pending:
                            if not drop or req.status().phase not in ("sending", "reading_reply"):
                                raise
                            # Check exactly one existing ID from a new connection.
                            with device(visitor) as reopened:
                                next_req = peer(reopened, host).request_session(plan.session)
                                state = next_req.advance(confirm_code=plan.code)
                        actions.append(state.phase)

                world.hook = disconnect
                try:
                    completed = job.run(runtime, expected_grant=other, turns=len(questions),
                                        seconds=300, realtime=False, notify=advance)
                    req = a.request_session(plan.session)
                    values = req.answers(confirm_code=plan.code)
                    if tuple(expected) != values or req.status().phase != "complete":
                        raise ValueError("Business result did not match the approved exercise")
                    signed = req.export()
                    signed_owner = job.export()
                    review = verify_requester(signed, _pins=world.pins)
                    match = match_requester(signed_owner, signed, expected_code=completed.code, _pins=world.pins)
                    req.forget_text(confirm_code=plan.code)
                    if signed != req.export() or world.actions.count("agent.finish") != len(questions):
                        raise ValueError("Inconsistent proof or extra execution")
                finally:
                    world.hook = None
                    try:
                        a.revoke(revision=grant.rev)
                    finally:
                        b.revoke(revision=other.rev)
                if a.grant().mask or b.grant().mask:
                    raise ValueError("Grant still open")
                if drop and dropped != ["send", "read"]:
                    raise ValueError("Expected both injected disconnects")
                summary = dict(public_network=False, local_approvals=1, phases=actions,
                               simulated_lost_responses=dropped, confirmed=match.confirmed,
                               answers=values, outbound_messages=world.actions.count("send"),
                               read_submissions=world.actions.count("read"), grants_closed=2,
                               handler_commits=world.actions.count("agent.finish"),
                               requester_signatures=review.signatures,
                               matched_signatures=match.signatures, comparison_code=match.code,
                               elapsed_ms=round(1000*(monotonic()-started)))
                if summary["outbound_messages"] != 2*len(questions) or summary["read_submissions"] != 3*len(questions):
                    raise ValueError("Unexpected number of messages or read submissions")
                return summary, signed, signed_owner, world.pins
    finally:
        world.close()


def example():
    summary, *_ = exchange(Handler(service, revision="sorting-1"), ("sort 72 11 34", "middle", "range"),
                           ("11 34 72", "34", "61"), drop=True)
    return dict(summary, model_used=False)


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    print(json.dumps(example(), indent=2))
