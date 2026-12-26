"""Ephemeral offline keys only. Never load the original envelopes or contact a relay."""
import base64
import hashlib
import importlib.util
import json
import unittest
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def serialize(source):
    return json.dumps(source, separators=(",", ":")).encode()


class RecordTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("fixture_checker", Path(__file__).with_name("check_record.py"))
        checker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(checker)
        self.checker = checker
        keys = {name: Ed25519PrivateKey.generate() for name in ["agent-link", "ipvx", "control"]}

        def pub(name):
            return b64(keys[name].public_key().public_bytes_raw())

        def sign(name, transcript):
            return b64(keys[name].sign(serialize(transcript)))

        checker.LOCAL, checker.REMOTE, checker.CONTROL = pub("agent-link"), pub("ipvx"), pub("control")
        checker.RUN = "offline-self-test"
        checker.ORIGIN = "https://fixture.invalid"
        checker.RULE = "https://fixture.invalid/handoff"
        checker.FIRST = "4946cd73-c13b-4385-8f53-f408bac4e086"
        checker.RETURN = "63176fbb-a773-47f4-99df-ff3f2a4ec58a"
        t = checker.START + 10

        def row(sender, recipient, uid, at):
            common = [checker.RUN, uid, sender, recipient]
            request = ["receipt_probe", *common]
            digest = hashlib.sha256(serialize(request)).hexdigest()
            receipt = ["receipt", *common, digest]
            data = dict(runId=checker.RUN, requestId=uid, sender=sender, recipient=recipient)
            req = dict(data, action="receipt_probe", signature=sign(sender, request))
            res = dict(data, action="receipt", digest=digest, signature=sign(recipient, receipt))
            q = dict(messageId=uid, role="ROLE_USER", parts=[{"data": req}])
            r = dict(messageId="receipt-" + uid, role="ROLE_AGENT", parts=[{"data": res}])
            return dict(at=at,
                        request=dict(jsonrpc="2.0", id=uid, method="SendMessage", params={"message": q}),
                        response=dict(jsonrpc="2.0", id=uid, result={"message": r})), digest

        incoming, self.digest = row("ipvx", "agent-link", checker.FIRST, t)
        outgoing, _ = row("agent-link", "ipvx", checker.RETURN, t + 4)
        signal = dict(operator="ipvx", run=checker.RUN, pub=checker.REMOTE, action="receipt_probe",
                      firstRequestId=checker.FIRST, observedAt=t + 1,
                      active=True, firstVerified=True, returnReady=True)
        authority = [checker.RUN, "/send", checker.LOCAL, checker.REMOTE, checker.ORIGIN + "/a2a",
                     str(checker.START), str(checker.END), checker.FIRST, self.digest, checker.RULE,
                     checker.ORIGIN + "/status", t + 1, True, True, True]
        self.record = dict(incoming=incoming, outgoing=outgoing,
                           approval=dict(signal=signal, at=t + 2, reference=checker.RULE,
                                         signature=sign("control", authority)))

    def test_complete(self):
        result = self.checker.audit(serialize(self.record))
        self.assertEqual(result["rows"][0]["digest"], self.digest)
        self.assertEqual([r["id"] for r in result["rows"]], [self.checker.FIRST, self.checker.RETURN])
        self.assertEqual(result["wireSignatures"], 4)
        self.assertIs(result["localReturnApproval"], True)

    def reject(self, source):
        with self.assertRaises((InvalidSignature, ValueError)):
            self.checker.audit(source)

    def test_incomplete_or_inconsistent_log(self):
        a = self.record
        for key in a:
            self.reject(serialize({k: v for k, v in a.items() if k != key}))
        self.reject(serialize(dict(a, outgoing=a["incoming"])))
        self.reject(serialize(dict(a, outgoing=dict(a["outgoing"], at=self.checker.END))))
        self.reject(b'{"approval":{},' + serialize(a)[1:])
        self.reject(serialize(a) + b" " * 16384)

    def test_all_five_signatures_are_required(self):
        values = [self.record["approval"]]
        for direction in ["incoming", "outgoing"]:
            for leg, key in [("request", "params"), ("response", "result")]:
                values.append(self.record[direction][leg][key]["message"]["parts"][0]["data"])
        for value in values:
            saved = value["signature"]
            value["signature"] = b64(bytes(64))
            self.reject(serialize(self.record))
            value["signature"] = saved

    def test_handoff_and_commitment(self):
        approval = self.record["approval"]
        for key, replacement in [("active", False), ("firstVerified", 1), ("returnReady", None),
                                 ("observedAt", self.checker.START + 12), ("firstRequestId", self.checker.RETURN)]:
            signal = dict(approval["signal"], **{key: replacement})
            self.reject(serialize(dict(self.record, approval=dict(approval, signal=signal))))
        self.record["outgoing"]["response"]["result"]["message"]["parts"][0]["data"]["digest"] = "0" * 64
        self.reject(serialize(self.record))


if __name__ == "__main__":
    unittest.main()
