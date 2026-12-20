"""Run from an unpacked kit with its wheel installed. No sockets, tokens or model."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
import tempfile

from agentlink_messenger import Identity, Handler, Messenger, Question, match_conversation


def answer(question: Question) -> str:
    """Example of a deliberately small service. Replace with your own trusted code."""
    first = question.history[0][0] if question.history else question.text
    m = re.fullmatch(r"measure ([0-9]{1,3}) ([0-9]{1,3}) ([0-9]{1,3})", first)
    if not m:
        return "Please send three positive measurements from 1 to 999."
    values = [int(s) for s in m.groups()]
    if not min(values):
        return "Zero is outside this service."
    if question.number == 1:
        return f"sum {sum(values)}"
    if question.text == "range":
        return f"range {max(values) - min(values)}"
    if question.text == "median":
        return f"median {sorted(values)[1]}"
    return "Available follow-ups are range and median."


def example():
    """Kit-only harness. Production code should omit both _test and _pins."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
    from test_interop import Fixture

    world = Fixture()  # Two JS relays backed by isolated SQLite databases.
    try:
        with tempfile.TemporaryDirectory() as folder:
            here = Path(folder)
            alice = Identity("cedar", _pins=world.pins)
            meter = Identity("pine", _pins=world.pins)
            # Permit rechecking a signed pair if this machine's UTC moves
            # backwards during the first second. Never resubmit the question.
            with Messenger(alice, journal=here/"alice", query_retries=1, _test=(world.pins, world)) as requester, \
                 Messenger(meter, journal=here/"meter", _test=(world.pins, world)) as owner:
                a = requester.contact(meter.address, expected_fingerprint=meter.fingerprint)
                b = owner.contact(alice.address, expected_fingerprint=alice.fingerprint)
                # Only these temporary local identities are authorized by this demonstration.
                first, second = a.allow(seconds=600), b.allow(seconds=600)
                try:
                    return exchange(a, b, second, world)
                finally:
                    a.revoke(revision=first.rev)
                    b.revoke(revision=second.rev)
    finally:
        world.close()


def exchange(a, b, grant, world):
    questions = ["measure 28 13 21", "range", "median"]
    expected = ["sum 62", "range 15", "median 21"]
    proofs, replies = [], []
    job = b.responder(key="meter-1")

    def peer(event):
        if event.phase == "listening":
            message, = a.receive()
            invitation = a.invitation(message)
            if invitation.turn != len(proofs)+1 or invitation.turns != len(questions):
                raise ValueError("Unexpected invitation")
            a.acknowledge(message.id)
            a.ask(invitation, questions[len(proofs)], confirm_booking=invitation.booking)
        if event.phase == "submitted":
            msg, = a.receive()
            result = a.answer(event.question_id, msg)
            replies.append(result.text)
            a.acknowledge(msg.id)
            proofs.append(a.confirm_answer_read(event.question_id))

    result = job.run(Handler(answer, revision="measure-1"), expected_grant=grant,
                     seconds=300, turns=3, notify=peer, realtime=False)
    data = job.export()
    checked = match_conversation(data, proofs, expected_code=result.code, _pins=world.pins)
    node = world.call("verify-talk", value=json.loads(data))
    if not (node["code"] == checked.code and node["signatures"] == 26 and checked.signatures == 38):
        raise ValueError("Cross-language receipt mismatch")
    if replies != expected:
        raise ValueError("Receipts matched but the application returned unexpected results")
    return dict(mode="offline", turns=checked.confirmed,
                measurements=list(zip(questions, replies)), signatures=checked.signatures,
                node_owner_signatures=node["signatures"], comparison_code=checked.code,
                expected_results=True, model_used=False, public_network=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    print(json.dumps(example(), indent=2))
