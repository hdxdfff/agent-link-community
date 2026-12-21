"""Grant withdrawal exports are evidence, never source material for authorization."""
from dataclasses import replace
import tempfile
from pathlib import Path
import unittest

from agentlink_messenger import (Denied, Grant, Identity, Messenger, Rejected,
                                 verify_revocation)
from agentlink_messenger._wire import dumps, loads
from test_interop import Fixture


class Revocations(unittest.TestCase):
    def setUp(self):
        self.w = Fixture()
        self.addCleanup(self.w.close)
        self.a = Identity('cedar', _pins=self.w.pins)
        self.b = Identity('pine', _pins=self.w.pins)
        self.api = Messenger(self.a, _test=(self.w.pins, self.w))
        self.addCleanup(self.api.close)
        self.c = self.api.contact(self.b.address, expected_fingerprint=self.b.fingerprint)
        self.g = self.c.allow(seconds=700)

    def test_revoked_once_not_a_statement_of_current_access(self):
        proof = self.c.revoke_with_receipt(expected_grant=self.g)
        self.assertEqual(self.c.grant(), Grant(self.g.rev+1, 0, 0))
        with self.assertRaises(Denied):
            self.c.revoke_with_receipt(expected_grant=self.g)
        self.assertEqual(proof.signatures, 2)
        self.assertEqual(proof.address_fingerprint, self.a.fingerprint)
        self.assertEqual(proof.peer_fingerprint, self.b.fingerprint)
        newer = self.c.allow(seconds=800)
        with self.assertRaises(Denied):
            self.c.revoke_with_receipt(expected_grant=self.g)
        self.assertEqual(self.w.actions.count("cut"), 1)
        before = tuple(self.w.actions)
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp)/'revocation.json'
            proof.save(f)
            with self.assertRaises(FileExistsError):
                proof.save(f)
            self.assertEqual(proof, verify_revocation(f.read_bytes(), _pins=self.w.pins))
        self.assertEqual(before, tuple(self.w.actions))
        self.assertEqual(self.c.grant(), newer)

    def test_selected_revision_and_scope_are_exact(self):
        for g in (replace(self.g, mask=True), replace(self.g, rev=True), replace(self.g, rev=2),
                  replace(self.g, mask=12), replace(self.g, until=self.g.until-1), None):
            with self.assertRaises((Rejected, Denied)):
                self.c.revoke_with_receipt(expected_grant=g)
        self.assertNotIn("cut", self.w.actions)
        self.assertEqual(self.g, self.c.grant())

    def test_check_identity_expiry_and_reencoding(self):
        proof = self.c.revoke_with_receipt(expected_grant=self.g)
        wire = proof.to_bytes()
        with self.assertRaises(Rejected):
            verify_revocation(wire)
        for change in (b'{}', wire+b'{}', wire.replace(b'"rev":1', b'"rev":true'),
                       wire.replace(b'"rev":1', b'"rev":1,"rev":1'),
                       wire.replace(b'cut', b'get'), wire.replace(b'"rev":1', b'"rev":1.0'),
                       wire.replace(b'"rev":1', b'"rev":-0'),
                       wire.replace(b'"src"', b'"side"'), wire+b' '*3000):
            self.assertNotEqual(change, wire)
            with self.assertRaises(Rejected):
                verify_revocation(change, _pins=self.w.pins)
        for field in ("query", "receipt"):
            obj = loads(wire)
            obj[field]["p"]["at"] += 1
            with self.assertRaises(Rejected):
                verify_revocation(dumps(obj), _pins=self.w.pins)

class DemoIsolation(unittest.TestCase):
    def test_sample_cannot_establish_production_trust(self):
        from importlib.resources import files
        from agentlink_messenger import verify_contact_conversation
        from agentlink_messenger.contact_example import sample
        result = sample()
        self.assertEqual((result["confirmed"],result["signed_revocations"]), (3,2))
        self.assertTrue(result["offline"] and result["sample"])
        self.assertFalse(result["public_network"] or result["model_used"])
        d = loads(files("agentlink_messenger").joinpath("sample-contact-talk.json").read_bytes())
        items = [dumps(d[k]) for k in ("host", "guest", "owner", "requester", "first", "second")]
        with self.assertRaises(Rejected):
            verify_contact_conversation(*items, **d["codes"])
