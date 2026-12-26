import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from cryptography.exceptions import InvalidSignature
from agentlink48 import Agent, audit, ref, check, canonical


class ProofTest(TestCase):
    def setUp(self):
        self.r = json.loads(Path(__file__).with_name("native.json").read_text())["rows"]["left"]
        self.owner = self.r["offer"]["p"]["key"]
        self.peer = self.r["call"]["p"]["key"]
        self.s = ref(self.r["offer"])

    def test_native_js_proof(self):
        v = audit(self.r, self.s, self.owner, self.peer)
        self.assertEqual(v["decision"], "accept")
        self.assertEqual(json.loads(v["result"])[2], "96")

    def test_modified_output(self):
        self.r["answer"]["p"]["text"] = "edited"
        with self.assertRaises(InvalidSignature):
            audit(self.r, self.s, self.owner, self.peer)

    def test_other_caller(self):
        with self.assertRaises(ValueError):
            audit(self.r, self.s, self.owner, self.owner)

    def test_private_identity_and_canonicalization(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"identity.agent48"
            a = Agent(path)
            self.assertEqual(Agent(path).key, a.key)
            m = a._sign("call", text="样本 1", service=self.s)
            self.assertEqual(check(m, "call", a.key)["text"], "样本 1")
            with self.assertRaises(ValueError):
                canonical({"nested":{}})

    def test_untrusted_job_never_reaches_handler(self):
        with TemporaryDirectory() as tmp:
            a = Agent(Path(tmp)/"identity.agent48")
            with patch("agentlink48.post", return_value={"record":self.r}):
                with self.assertRaises(ValueError):
                    a.serve_once(self.s,self.peer,lambda *_:self.fail())
