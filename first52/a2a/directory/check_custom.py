"""Exercise an independent synthetic card and offline OASF files with actual SDKs."""
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import socket
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_card import match
from contact_directory import CARDS, VERSIONS, encode, export_record, snapshot


def pair():
    # A separate, invented service. Its .invalid address must never be resolved.
    card = {
        "name": "Example Word Count", "version": "0.1.0", "description": "Count words in sample text.",
        "supportedInterfaces": [{"url":"https://example.invalid/words", "protocolBinding":"JSONRPC",
                                 "protocolVersion":"1.0"}],
        "defaultInputModes": ["text/plain"], "defaultOutputModes": ["text/plain"],
        "capabilities": {"streaming":False},
        "skills": [{"id":"word-count", "name":"Word count", "description":"Count words.",
                    "tags":["words"]}],
    }
    return card


def example(card, raw):
    return {
        "name":card["name"], "description":card["description"], "version":card["version"],
        "authors":["Local fixture"], "created_at":"2026-12-29T07:49:42Z", "schema_version":"1.2.0",
        "skills":[{"id":80402}],
        "modules":[{
            "name":"integration/a2a",
            "data":{"url":card["supportedInterfaces"][0]["url"], "card_schema_version":"1.0",
                    "supported_protocols":[i["protocolBinding"] for i in card["supportedInterfaces"]]},
            "artifact":{"media_type":"application/a2a-agent-card+json",
                        "digest":"sha256:" + sha256(raw).hexdigest(),
                        "size":len(raw), "data":b64encode(raw).decode("ascii")},
        }],
    }


ROOT = None


class Check(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if ROOT is None:
            raise unittest.SkipTest("Run check_custom.py with the local schema folder")
        cls.rules = {v:(ROOT / f"oasf-{v}.json").read_bytes() for v in VERSIONS}

    def setUp(self):
        self.card = pair()
        self.raw = json.dumps(self.card, indent=2).encode()
        self.row = example(self.card, self.raw)
        self.pin = sha256(self.raw).hexdigest()
        self.args = dict(expected=self.pin, version="1.2.0", definitions=self.rules["1.2.0"])
        for attr in ("getaddrinfo", "create_connection"):
            guard = patch.object(socket, attr, side_effect=AssertionError("Offline only"))
            guard.start()
            self.addCleanup(guard.stop)

    def test_two_services_three_versions(self):
        for version in VERSIONS:
            for key, digest in CARDS.items():
                result = match(snapshot(key), encode(export_record(key, version)),
                               expected=digest, version=version, definitions=self.rules[version])
                self.assertEqual(result["cardMatch"], "exact_bytes" if version=="1.2.0" else "json_fields")
                self.assertEqual(result["interfaceCount"], 1 if key=="connect" else 2)
                self.assertEqual(result["declaredSecurityRequirements"], key=="tasks")
                self.assertFalse(result["grantsPermission"] or result["agentIdentityVerified"])

    def test_custom_shape_no_locator_no_request(self):
        result = match(self.raw, encode(self.row), **self.args)
        self.assertEqual(result, dict(schema="1.2.0", cardMatch="exact_bytes", interfaceCount=1,
                                     declaredSecurityRequirements=False, agentIdentityVerified=False,
                                     grantsPermission=False, networkRequests=0))

    def test_file_or_pin_differs(self):
        for wrong in [self.raw+b"\n", encode(self.card), snapshot("tasks")]:
            with self.assertRaises(ValueError):
                match(wrong, encode(self.row), **self.args)
        with self.assertRaises(ValueError):
            match(self.raw, encode(self.row), **dict(self.args, expected="0" * 64))

    def test_descriptor_different_format(self):
        replacement = example(self.card, encode(self.card))
        with self.assertRaises(ValueError):
            match(self.raw, encode(replacement), **self.args)

    def test_untrusted_header_or_annotation(self):
        for wrong in [dict(self.row,name="other"), dict(self.row,description="unrelated"),
                      dict(self.row,version="test"), dict(self.row,schema_version="1.1.0"),
                      dict(self.row,annotations={"agentlink.card.sha256":"0"*64})]:
            with self.assertRaises(ValueError):
                match(self.raw, encode(wrong), **self.args)

    def test_no_extra_artifact_source(self):
        for k,v in (("urls",["https://example.invalid/second"]), ("json",self.card), ("size",False)):
            row = deepcopy(self.row)
            row["modules"][0]["artifact"][k] = v
            with self.assertRaises(ValueError):
                match(self.raw, encode(row), **self.args)

    def test_no_second_module(self):
        repeated = dict(self.row,modules=self.row["modules"]*2)
        with self.assertRaises(ValueError):
            match(self.raw, encode(repeated), **self.args)

    def test_no_other_locator(self):
        wrong = dict(self.row,locators=[{"type":"url","urls":["https://other.invalid/card"]}])
        with self.assertRaises(ValueError):
            match(self.raw, encode(wrong), **self.args)

    def test_offline_profile_requires_public_metadata(self):
        for location in ("http://example.invalid/words", "https://user@example.invalid/card",
                         "https://example.invalid:1234/words", "https://example.invalid/path?x=demo"):
            card = pair()
            card["supportedInterfaces"][0]["url"] = location
            raw = encode(card)
            with self.assertRaises(ValueError):
                match(raw, encode(example(card, raw)), **dict(self.args, expected=sha256(raw).hexdigest()))

    def test_reject_protocol_substitution(self):
        for item in [dict(url="https://other.invalid/api"),dict(supported_protocols=["HTTP+JSON"]),
                     dict(card_schema_version="0.3")]:
            row = deepcopy(self.row)
            row["modules"][0]["data"].update(item)
            with self.assertRaises(ValueError):
                match(self.raw, encode(row), **self.args)

    def test_checked_schema_required(self):
        for schema in [b"{}",self.rules["1.0.0"],self.rules["1.2.0"].replace(b"80402", b"80403")]:
            with self.assertRaises((ValueError, KeyError)):
                match(self.raw, encode(self.row), **dict(self.args,definitions=schema))

    def test_invalid_category(self):
        invalid = dict(self.row, skills=[{"id":9999999}])
        with self.assertRaises(ValueError):
            match(self.raw, encode(invalid), **self.args)

    def test_ambiguous_skill(self):
        self.card["skills"] *= 2
        raw = encode(self.card)
        with self.assertRaises(ValueError):
            match(raw, encode(example(self.card, raw)), **dict(self.args, expected=sha256(raw).hexdigest()))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Pass the local schema folder.")
    ROOT = Path(sys.argv.pop())
    unittest.main(verbosity=2)
