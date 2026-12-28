"""The examples are fictional. No connections to the gateway or third-party accounts."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
SCRIPT = HERE / "check.py"
spec = importlib.util.spec_from_file_location("read_two_turns", SCRIPT)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


def rehash(rec):
    data = {k: v for k, v in rec.items() if k != "digest_sha256"}
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    rec["digest_sha256"] = sha256(raw.encode("utf8")).hexdigest()
    return rec


class ContactTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("socket.socket.connect", side_effect=AssertionError("Network")))
        self.record = reader.fictional()
        self.turns = self.record["exchanges"]
        self.text = self.turns[1]["response"]["message"]["parts"][0]

    def reject(self, obj):
        with self.assertRaises(ValueError):
            reader.inspect(rehash(obj))

    def test_digest_is_utf8_and_preserves_original_unicode(self):
        self.text["text"] = "只到过一次。🕊\nDeuxième ligne."
        rehash(self.record)
        encoded = json.dumps(self.record, indent=2).encode()
        loaded = reader.decode(encoded)
        self.assertEqual(reader.inspect(loaded)["recordSha256"], self.record["digest_sha256"])
        self.assertEqual(reader.decode(b"\xef\xbb\xbf" + encoded), loaded)
        self.assertNotIn(self.text["text"], str(reader.review(loaded)))

    def test_comparison_distinguishes_messages_and_declarations(self):
        for key in ("operator", "note", "provenance", "attempted_at"):
            changed = deepcopy(self.record)
            changed[key] = {"operator":"another", "note":"withheld", "provenance":"human-relayed",
                            "attempted_at":"2026-03-02T10:31:00+00:00"}[key]
            result = reader.review(self.record, rehash(changed))
            self.assertFalse(result["sameRecord"])
            self.assertTrue(result["sameMessages"])
            self.assertEqual(result["changedFields"], [key])
            self.assertEqual(result["changedMessages"], [])

    def test_same_evidence_reordered_and_reformatted(self):
        result = reader.review(reader.decode(json.dumps(self.record, indent=4).encode()),
                               dict(reversed(list(self.record.items()))), pin=self.record["digest_sha256"])
        self.assertTrue(result["firstMatchesPin"])
        self.assertTrue(result["sameRecord"])
        self.assertEqual(result["changedMessages"], [])
        for side in ("first","second"):
            self.assertEqual(result[side]["distinctMessageIds"], 4)
            self.assertTrue(result[side]["sameContext"])
            for key in ("modelIdentityVerified", "operatorIndependenceVerified", "transportWitnessed"):
                self.assertFalse(result[side][key])
            self.assertEqual(result[side]["authority"], "none")

    def test_every_rehashed_message_difference_is_localized(self):
        for i in range(2):
            for key in ("request","response"):
                changed = deepcopy(self.record)
                changed["exchanges"][i][key]["message"]["parts"][0]["text"] += " extra"
                with self.assertRaises(ValueError):
                    reader.review(self.record, changed)
                result = reader.review(self.record, rehash(changed))
                self.assertFalse(result["sameRecord"])
                self.assertFalse(result["sameMessages"])
                self.assertEqual(result["changedMessages"], [f"{i+1}.{key}"])
                self.assertEqual(result["changedFields"], [])

    def test_replacing_a_proof_and_its_own_digest_does_not_preserve_an_external_pin(self):
        pin = self.record["digest_sha256"]
        self.text["text"] = "Two."
        self.assertFalse(reader.review(rehash(self.record), pin=pin)["firstMatchesPin"])
        for bad in ("", "x" * 64, "  " + pin, pin + "\n", 1):
            with self.assertRaises(ValueError):
                reader.review(self.record, pin=bad)

    def test_two_turns_exactly(self):
        for turns in (self.turns[:1], [], self.turns * 2, list(reversed(self.turns)), None):
            self.reject(self.record | {"exchanges":turns})

    def test_known_protocol_and_provenance_only(self):
        for key, value in (("schema", "trial"), ("operator", ""), ("provenance", "trusted"),
                           ("transport","json-rpc"), ("new", False), ("note"," ")):
            self.reject(self.record | {key:value})
        for key in reader.REQUIRED - {"digest_sha256"}:
            obj = dict(self.record)
            del obj[key]
            self.reject(obj)

    def test_dates_need_valid_absolute_timezone(self):
        for stamp in ("", "2026-01-02T00:00:00", "2026-02-29T00:00:00Z",
                      "2026-01-02T00:00:00+01:69", "2026-01-02 10:00:00Z"):
            self.reject(self.record | {"attempted_at":stamp})

    def test_card_is_an_https_reference_only(self):
        for bad in ("not a url", "http://sample.test/.well-known/agent-card.json",
                    "https://auth@sample.test/.well-known/agent-card.json", "https://sample.test/",
                    "https://sample.test/.well-known/agent-card.json?query=1", "https://sample.test/../.well-known/agent-card.json"):
            self.reject(self.record | {"agent_card":bad})

    def test_nonce_is_whole_bytes_and_must_occur_in_first_question(self):
        self.reject(self.record | {"challenge_nonce":"f" * 32})
        for bad in ("0" * 30, "0" * 37, "a" * 66, "z" * 32, []):
            obj = deepcopy(self.record)
            obj["challenge_nonce"] = bad
            obj["exchanges"][0]["request"]["message"]["parts"][0]["text"] += str(bad)
            self.reject(obj)

    def test_context_is_first_issued_then_reused(self):
        other = "00000000-0000-4000-8000-000000000002"
        for i in range(2):
            for key in ("request", "response"):
                for ctx in ("", other, "a" * 36, "0"*8 + "-0000-0000-0000-000000000000"):
                    obj = deepcopy(self.record)
                    obj["exchanges"][i][key]["message"]["contextId"] = ctx
                    self.reject(obj)

    def test_repeated_message_ids_in_both_directions_are_refused(self):
        for i in range(2):
            for key in ("request", "response"):
                for mid in ("", " ", "too long" * 18, "q1" if key == "response" else "a2",
                            "a2" if key == "response" and i == 0 else "a1" if key == "response" else "q2" if i == 0 else "q1"):
                    obj = deepcopy(self.record)
                    obj["exchanges"][i][key]["message"]["messageId"] = mid
                    self.reject(obj)

    def test_no_extra_command_file_or_metadata(self):
        for i in range(2):
            for key in ("request", "response"):
                for field, value in (("role","admin"), ("parts", [{}]), ("parts", [{"text":"x","data":{}}]),
                                     ("parts",[{"file":"not opened"}]), ("metadata",{"ok":True}), ("taskId","task")):
                    obj = deepcopy(self.record)
                    obj["exchanges"][i][key]["message"][field] = value
                    self.reject(obj)
        self.turns[0]["response"]["other"] = {}
        self.reject(self.record)

    def test_size_bounds_and_plain_text(self):
        for value in ("", " ", None, "x" * 2501, "\x1b[1m"):
            self.text["text"] = value
            self.reject(self.record)
        obj = reader.fictional()
        for i, turn in enumerate(obj["exchanges"]):
            turn["request"]["message"]["parts"][0]["text"] += "字" * 1200
            turn["response"]["message"]["parts"][0]["text"] += "字" * 2300
        self.reject(obj)

    def test_one_public_issue_block_only(self):
        payload = json.dumps(self.record, ensure_ascii=False, indent=2)
        source = "### Evidence JSON\n\n```json\n" + payload + "\n```\n\n### Other form fields\n\nSample"
        for text in (source, source.replace("\n","\r\n")):
            self.assertEqual(reader.decode(text.encode()), self.record)
        for text in (source + source, source + "\n```json\n{}\n```", source.replace("```json","```js")):
            with self.assertRaises(ValueError):
                reader.decode(text.encode())

    def test_reject_duplicate_field_and_ambiguous_encoding(self):
        for bad in (b'{"a":"one","\\u0061":"two"}',b'{"a":{"b":null,"b":true}}',
                    b"{}",b"null",b'\x80',b'[]',b'{"a":NaN}', b'{"b":"\\ud800"}',b" " * 65537):
            with self.assertRaises(ValueError):
                reader.inspect(reader.decode(bad))

    def test_nonregular_or_shared_input(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / "public.json"
            with self.assertRaises(ValueError):
                reader.local(folder)
            p.write_bytes(b"x"*65537)
            with self.assertRaises(ValueError):
                reader.local(p)
            p.write_bytes(b"x")
            os.link(p, p.with_name("copy"))
            with self.assertRaises(ValueError):
                reader.local(p)

    def test_cli_returns_distinct_failures_without_echo(self):
        def cli(*args):
            return subprocess.run([sys.executable, "-IB", SCRIPT, *args], capture_output=True, timeout=10)
        with tempfile.TemporaryDirectory() as folder:
            a,b = (Path(folder)/name for name in ("sample file.json", "redacted.json"))
            a.write_bytes(reader.encoded(self.record))
            self.assertEqual(cli(a).returncode, 0)
            self.assertEqual(cli(a,a,"--pin",self.record["digest_sha256"]).returncode, 0)
            self.assertEqual(cli(a,"--pin","0"*64).returncode, 3)
            b.write_text("test-message", encoding="utf8")
            err = cli(a, b)
            self.assertEqual(err.returncode, 1)
            self.assertEqual(err.stdout, b"")
            self.assertNotIn(b"test-message", err.stderr)
            self.assertNotIn(b"redacted", err.stderr)
            self.assertEqual(cli().returncode, 2)
            self.assertEqual(cli("--demo").returncode, 0)
            self.text["text"] = "test-message"
            b.write_bytes(reader.encoded(rehash(self.record)))
            diff = cli(a,b)
            self.assertEqual(diff.returncode, 3)
            self.assertNotIn(b"test-message", diff.stdout)
            self.assertEqual(json.loads(diff.stdout)["changedMessages"], ["2.response"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
