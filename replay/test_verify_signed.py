import hashlib
import json
import os
import unittest
from base64 import urlsafe_b64encode
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import verify_signed as verifier


def encoder(data):
    return urlsafe_b64encode(data).decode("ascii").rstrip("=")


def public(k):
    return encoder(k.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def dump(a):
    return json.dumps(a, separators=(",", ":"), sort_keys=True).encode("ascii")


@unittest.skipUnless(os.getenv("MARC_FIXTURE"), "requires pinned MARC v1.0 lifecycle JSON")
class Evidence(unittest.TestCase):
    def setUp(self):
        self.source = Path(os.environ["MARC_FIXTURE"]).read_bytes()
        self.run = "ac" * 16
        self.server, self.user = Ed25519PrivateKey.generate(), Ed25519PrivateKey.generate()
        objs = json.loads(self.source)["objects"]
        self.rows = []
        for i, oi in enumerate((0, 1, 2, 1), 1):
            obj = objs[oi]
            digest = hashlib.sha256(dump(obj)).hexdigest()
            signed = "\n".join(("AgentLink/MARC/v1", self.run, str(i), digest)).encode()
            self.rows.append(dict(id=obj["id"], digest=digest, step=i, at=1700000000,
                                  signature=encoder(self.user.sign(signed)),
                                  result="duplicate" if i == 4 else "inserted"))
        self.summary = dict(answerUnchanged=True, deliveries=4, logical=3, retrieve=1, taskDisclosure=None)

    def build(self, **changes):
        p = dict(run=self.run, step=4, key=public(self.server), at=1700000000, sender=public(self.user),
                 fixture=verifier.FIXTURE, test="late-retrieval-replay", kind="replay",
                 records=dump(self.rows).decode(), summary=dump(self.summary).decode())
        p.update(changes)
        return dump({"p": p, "sig": encoder(self.server.sign(b"AgentLink/Mesh/3.8\n" + dump(p)))})

    def read(self, data, *, run=None, sender=None, fixture=None, receiver=None):
        return verifier.check_envelope(data, fixture or self.source, run or self.run,
                                       sender or public(self.user), receiver=receiver or public(self.server))

    def reject(self, data, **kw):
        with self.assertRaises((InvalidSignature, ValueError)):
            self.read(data, **kw)

    def test_same_second_order_and_state(self):
        a = self.read(self.build())
        self.assertEqual(a["steps"], ["inserted"] * 3 + ["duplicate"])
        self.assertEqual(a["senderSignatures"], 4)
        self.assertEqual(a["finalReceiverSignatures"], 1)
        self.assertIsNone(a["taskDisclosure"])

    def test_either_wrong_pin_or_run_fails(self):
        d = self.build()
        self.reject(d, sender=public(Ed25519PrivateKey.generate()))
        self.reject(d, receiver=public(Ed25519PrivateKey.generate()))
        self.reject(d, run="ca" * 16)

    def test_tampered_envelope_or_fixture(self):
        self.reject(self.build().replace(b"1700000000", b"1700000001"))
        self.reject(self.build(), fixture=self.source + b"\n")

    def test_sender_signature_is_bound_to_step_even_with_identical_object(self):
        self.rows[3]["signature"] = self.rows[1]["signature"]
        self.reject(self.build())

    def test_incorrect_state_even_with_receiver_signature(self):
        self.rows[3]["result"] = "inserted"
        self.reject(self.build())

    def test_wrong_object_id(self):
        self.rows[3]["id"] = self.rows[2]["id"]
        self.reject(self.build())

    def test_bad_time_or_reversed_order(self):
        self.rows[0]["at"] -= 3601
        self.reject(self.build())
        self.rows[0]["at"] += 3602
        self.reject(self.build())

    def test_unsigned_or_one_sided_is_outside_this_profile(self):
        self.reject(self.build(sender=""))
        self.reject(self.build(sender=public(self.server)), sender=public(self.server))

    def test_no_ambiguous_or_coerced_result_fields(self):
        self.reject(self.build(summary=dump(self.summary).decode().replace('"logical":3', '"logical":4,"logical":3')))
        self.summary["answerUnchanged"] = 1
        self.reject(self.build())

    def test_no_constructor_or_extra_metadata(self):
        self.reject(self.build(constructor={}))
        self.rows[0]["step"] = True
        self.reject(self.build())

    def test_partial_state_or_forged_duplicate(self):
        self.reject(self.build(records=dump(self.rows[:3]).decode()))
        self.rows[-1]["digest"] = self.rows[-2]["digest"]
        self.reject(self.build())
