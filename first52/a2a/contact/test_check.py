"""The examples are fictional. No connections to the gateway or third-party accounts."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace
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


class BodyChecks(unittest.TestCase):
    """Fictional data, including byte references computed locally for this test."""
    def setUp(self):
        self.enterContext(patch("socket.socket.connect", side_effect=AssertionError("No network")))
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.folder = self.root / "private data"
        self.folder.mkdir()
        self.record = reader.fictional()
        self.record["exchanges"][1]["response"]["message"]["parts"] = [{"text": "一个。"}]
        self.pin = rehash(self.record)["digest_sha256"]
        self.file = self.root / "saved.json"
        self.file.write_bytes(reader.encoded(self.record))
        self.reference = []
        self.files = []
        for index, turn in enumerate(self.record["exchanges"], 1):
            for side in ("request", "response"):
                if side == "request":
                    wire = reader.encoded(turn[side])
                else:
                    msg = turn[side]["message"]
                    body = {"message": {k: msg[k] for k in ("messageId", "contextId", "role", "parts")}}
                    wire = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode()
                name = f"{index}.{side}.json"
                path = self.folder / name
                path.write_bytes(wire)
                self.files.append(path)
                self.reference.append((len(wire), sha256(wire).hexdigest()))

    def issue(self, folder=None):
        with patch.object(reader, "ISSUE_PIN", self.pin), patch.object(reader, "ISSUE_BODIES", self.reference):
            return reader.body_check(self.record, folder, issue=True)

    def test_local_and_rebuilt_are_distinct_even_when_every_digest_matches(self):
        for folder, source in ((None, "reconstruction"), (self.folder, "local-files")):
            result = self.issue(folder)
            self.assertEqual(result["source"], source)
            self.assertEqual(result["clientDigestMatches"], 4)
            self.assertEqual(result["sameMessages"], True)
            self.assertEqual(result["changedMessages"], [])
            self.assertEqual(result["encodingOnly"], [])
            self.assertTrue(result["matches"])
            self.assertEqual(result["authority"], "none")
            for name in ("gatewayConfirmed", "operatorIndependenceVerified", "modelIdentityVerified",
                         "transportWitnessed", "signedReceipt"):
                self.assertIs(result[name], False)

    def test_general_comparison_does_not_claim_original_bytes(self):
        result = reader.body_check(self.record, self.folder, pin=self.pin)
        self.assertIsNone(result["clientDigestMatches"])
        self.assertIsNone(result["encodingOnly"])
        self.assertTrue(result["sameMessages"])
        self.assertTrue(result["matches"])
        with self.assertRaises(ValueError):
            reader.body_check(self.record, self.folder)

    def test_equal_json_with_different_bytes_is_not_an_exact_capture(self):
        for path in self.files:
            original = path.read_bytes()
            path.write_bytes(json.dumps(json.loads(original), indent=1).encode() + b"\n")
            r = self.issue(self.folder)
            self.assertEqual(r["encodingOnly"], [path.stem])
            self.assertEqual(r["clientDigestMatches"], 3)
            self.assertTrue(r["sameMessages"])
            self.assertFalse(r["matches"])
            path.write_bytes(original)

    def test_content_change_and_encoding_change_are_reported_separately(self):
        self.files[1].write_bytes(self.files[1].read_bytes() + b"\n")
        original = json.loads(self.files[-1].read_bytes())
        original["message"]["parts"][0]["text"] = "test-message"
        self.files[-1].write_bytes(reader.encoded(original))
        r = self.issue(self.folder)
        self.assertEqual(r["clientDigestMatches"], 2)
        self.assertEqual(r["changedMessages"], ["2.response"])
        self.assertEqual(r["encodingOnly"], ["1.response"])
        self.assertFalse(r["sameMessages"])
        self.assertNotIn("test-message", repr(r))

    def test_wrong_pin_fails_before_reading_any_body(self):
        with patch.object(reader, "local", side_effect=AssertionError("Body read")):
            for kwargs in ({"pin": "f"*64}, {"issue": True}):
                r = reader.body_check(self.record, self.folder, **kwargs)
                self.assertIs(r["matches"], False)
                self.assertIs(r["recordMatchesPin"], False)
                self.assertNotIn("sameMessages", r)
            for pin in ("", 0, None, self.pin + " "):
                with self.assertRaises(ValueError):
                    reader.body_check(self.record, self.folder, pin=pin)

    def test_private_input_is_exactly_four_regular_files(self):
        target = self.files[0]
        alias = self.root / "link"
        os.link(target, alias)
        with self.assertRaises(ValueError):
            self.issue(self.folder)
        alias.unlink()
        stray = self.folder / "other"
        stray.write_bytes(b"unrelated")
        with self.assertRaises(ValueError):
            self.issue(self.folder)
        stray.unlink()
        target.unlink()
        with self.assertRaises(ValueError):
            self.issue(self.folder)
        target.mkdir()
        with self.assertRaises(ValueError):
            self.issue(self.folder)

    def test_no_link_inputs(self):
        alias = self.root / "alias"
        try:
            alias.symlink_to(self.folder, target_is_directory=True)
        except OSError as error:
            if getattr(error, "winerror", None) != 1314:
                raise
            self.skipTest("creating a test symlink needs a Windows privilege")
        with self.assertRaises(ValueError):
            self.issue(alias)
        target = self.files[1]
        saved = self.root / "old"
        target.rename(saved)
        target.symlink_to(saved)
        with self.assertRaises(ValueError):
            self.issue(self.folder)

    def test_reparse_attribute_is_refused_before_file_or_directory_access(self):
        for value, fn in ((self.folder, reader._body_files), (self.files[0], reader.local)):
            mocked = SimpleNamespace(st_mode=value.lstat().st_mode,
                                     st_file_attributes=reader.stat.FILE_ATTRIBUTE_REPARSE_POINT)
            with patch.object(Path, "lstat", return_value=mocked), \
                 patch("os.open", side_effect=AssertionError("file read")), \
                 patch("os.scandir", side_effect=AssertionError("directory read")), self.assertRaises(ValueError):
                fn(value)

    def test_report_scopes_do_not_mix_the_case_pin_and_arbitrary_reference(self):
        with self.assertRaises(ValueError):
            reader.body_check(self.record, self.folder, pin=self.pin, issue=True)
        with self.assertRaises(ValueError):
            reader.body_check(self.record, pin=self.pin)
        with self.assertRaises(ValueError):
            reader.body_check(self.record, self.folder, issue=1)

    def test_reject_invalid_body_even_if_original_record_is_valid(self):
        p = self.files[1]
        original = p.read_bytes()
        msg = json.loads(original)["message"]
        for b in (b"", b"\xff", b" "*65537, b'{"message":null,' + original[1:],
                  b"### Evidence JSON\n\n" + bytes([96])*3 + b"json\n" + original + b"\n" + bytes([96])*3,
                  b"POST / HTTP/1.1\r\n\r\n" + original, b"\xef\xbb\xbf" + original,
                  reader.encoded({"message": msg | {"role": "ROLE_USER"}}),
                  reader.encoded({"message": msg | {"contextId": "00000000-0000-4000-8000-000000000009"}}),
                  reader.encoded({"message": msg | {"messageId": "q2"}})):
            p.write_bytes(b)
            with self.assertRaises((ValueError, OSError)):
                self.issue(self.folder)

    def test_cli_no_text_or_location_in_any_output(self):
        def run(*args):
            return subprocess.run([sys.executable, "-IB", SCRIPT, *args], capture_output=True, timeout=10)
        args = ["--http", self.file, self.folder, "--pin", self.pin]
        self.assertEqual(run(*args).returncode, 0)
        self.assertEqual(run("--http", self.file, self.folder).returncode, 2)
        self.assertEqual(run("--issue-11", self.file, self.folder).returncode, 3)
        self.assertEqual(run("--issue-11", self.file, "--pin", self.pin).returncode, 2)
        p = self.files[3]
        altered = json.loads(p.read_bytes())
        altered["message"]["parts"][0]["text"] = "private-test-body"
        for value, status in ((reader.encoded(altered), 3), (b"private-test-body", 1)):
            p.write_bytes(value)
            result = run(*args)
            self.assertEqual(result.returncode, status)
            for hidden in (b"private-test-body", b"private data", b"saved.json", b"Parcel C"):
                self.assertNotIn(hidden, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
