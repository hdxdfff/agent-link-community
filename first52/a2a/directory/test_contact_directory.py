"""Local discovery and consent boundaries. No external SDK, account or network needed."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contact_directory import CARDS, VERSIONS, discover, encode, export_record, inspect_record
from check_profiles import NoRedirect, embedded, normalized, schema


class Profile(unittest.TestCase):
    def setUp(self):
        guard = patch.object(socket, "getaddrinfo", side_effect=AssertionError("Discovery must be offline"))
        guard.start()
        self.addCleanup(guard.stop)

    def test_cli_export_check_and_wrong_peer(self):
        cli = [sys.executable, "-IB", str(Path(__file__).with_name("contact_directory.py"))]
        with TemporaryDirectory() as root:
            dest = Path(root) / "two words.json"
            opts = ["--service", "tasks", "--file", str(dest)]
            subprocess.run([*cli, "export", *opts], capture_output=True, check=True)
            first = dest.read_bytes()
            self.assertEqual(json.loads(first), export_record("tasks", "1.2.0"))
            again = subprocess.run([*cli, "export", *opts], capture_output=True)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual(dest.read_bytes(), first)
            result = subprocess.check_output([*cli, "check", *opts])
            self.assertEqual(json.loads(result)["securityProfile"], "trial")
            opts[1] = "connect"
            wrong = subprocess.run([*cli, "check", *opts], capture_output=True)
            self.assertNotEqual(wrong.returncode, 0)
            self.assertEqual(wrong.stdout, b"")
            self.assertNotIn(b"Traceback", wrong.stderr)
            self.assertEqual(dest.read_bytes(), first)

    def test_no_grant_or_implicit_peer_selection(self):
        for ver in VERSIONS:
            records = {k: encode(export_record(k, ver)) for k in reversed(CARDS)}
            rows = discover(records, version=ver, skill="checksum")
            self.assertEqual([r["name"] for r in rows], ["Agent Link Beacon", "Agent Link Exchange"])
            self.assertEqual([r["securityProfile"] for r in rows], ["none_declared", "trial"])
            self.assertEqual([r["bindings"] for r in rows], [["JSONRPC"], ["JSONRPC", "HTTP+JSON"]])
            self.assertEqual(len(set(r["cardSha256"] for r in rows)), 2)
            for row in rows:
                self.assertFalse(row["agentIdentityVerified"] or row["grantsPermission"])
                self.assertNotIn("url", row)
            self.assertEqual(discover(records, version=ver, skill="add-friend"), [])

    def test_swapping_inputs_never_selects_a_fallback(self):
        for v in VERSIONS:
            pair = {k: encode(export_record(k, v)) for k in CARDS}
            for damaged in ({"connect": pair["connect"]}, dict(pair, tasks=pair["connect"]),
                            dict(pair, wrong=pair["tasks"])):
                with self.assertRaises(ValueError):
                    discover(damaged, version=v, skill="checksum")

    def test_explicit_expectation_beats_names(self):
        for v in VERSIONS:
            a, b = (export_record(s, v) for s in CARDS)
            for key in ("modules", "name", "description", "annotations", "locators", "version"):
                wrong = dict(a, **{key: b[key]})
                with self.subTest(version=v, key=key), self.assertRaises(ValueError):
                    inspect_record(encode(wrong), service="connect", version=v)

    def test_binding_order_and_first_endpoint(self):
        for replacement in ({"url":"https://example.invalid/"},
                            {"supported_protocols":["HTTP+JSON", "JSONRPC"]},
                            {"supported_protocols":["JSONRPC"]}):
            obj = export_record("tasks", "1.2.0")
            obj["modules"][0]["data"].update(replacement)
            with self.assertRaises(ValueError):
                inspect_record(encode(obj), service="tasks", version="1.2.0")

    def test_artifact_and_index_are_separate(self):
        for service in CARDS:
            item = export_record(service, "1.2.0")
            data = item["modules"][0]["data"]
            self.assertNotIn("card_data", data)
            self.assertEqual(sha256(embedded(item)).hexdigest(), CARDS[service])
            for name, value in (("size", -2), ("media_type", "application/json"),
                                ("digest", "sha256:" + "1"*64), ("data","not base64")):
                bad = deepcopy(item)
                bad["modules"][0]["artifact"][name] = value
                with self.assertRaises(ValueError):
                    embedded(bad)
                with self.assertRaises(ValueError):
                    inspect_record(encode(bad), service=service, version="1.2.0")

    def test_old_card_security_is_kept(self):
        for ver in VERSIONS[:2]:
            rec = export_record("tasks", ver)
            card = rec["modules"][0]["data"]["card_data"]
            self.assertIn("trial", card["securityRequirements"][0]["schemes"])
            card.pop("securityRequirements")
            with self.assertRaises(ValueError):
                inspect_record(encode(rec), service="tasks", version=ver)

    def test_unknown_service_before_path_access(self):
        with self.assertRaises(ValueError):
            export_record("../tasks", "1.2.0")
        with self.assertRaises(ValueError):
            export_record("tasks", "latest")

    def test_changed_source_stops_before_export(self):
        with TemporaryDirectory() as folder:
            (Path(folder) / "tasks-card.json").write_bytes(b"{}")
            with patch("contact_directory.FILES", Path(folder)), self.assertRaises(ValueError):
                export_record("tasks", "1.2.0")

    def test_no_coercion_or_extra_grant(self):
        for ver in VERSIONS:
            record = export_record("tasks", ver)
            for changed in (dict(record, granted=True), dict(record, version=7), dict(record, skills=[])):
                with self.assertRaises(ValueError):
                    inspect_record(encode(changed), service="tasks", version=ver)
            record["modules"][0]["id"] = 203.0
            with self.assertRaises(ValueError):
                inspect_record(encode(record), service="tasks", version=ver)

    def test_input_limits_and_ambiguity(self):
        for raw in (b"{}", b'{"modules":[],"modules":[]}', b'{"x":NaN}', b" " * 34000, b"\xff"):
            with self.assertRaises(ValueError):
                inspect_record(raw, service="connect", version="1.2.0")

    def test_schema_order_only(self):
        for key in ("oneOf", "anyOf", "required", "enum"):
            self.assertEqual(normalized({key:[2,1]}), normalized({key:[1,2]}))
            self.assertNotEqual(normalized({key:[1,1]}), normalized({key:[1]}))
        for key in ("supported_protocols","interfaces","skills","records"):
            self.assertNotEqual(normalized({key:[2,1]}), normalized({key:[1,2]}))

    def test_no_remote_schema_resolution(self):
        changed = {"$id":"https://schema.oasf.outshift.com/schema/1.2.0/objects/record",
                   "$ref":"https://example.invalid/remote-list"}
        with self.assertRaises(ValueError):
            schema(encode(changed), "1.2.0")
        with self.assertRaises(ValueError):
            NoRedirect().redirect_request(None, None, 302, None, {}, "https://example.invalid")

    def test_order_of_object_fields_is_irrelevant(self):
        for version in VERSIONS:
            first = export_record("tasks", version)
            second = dict(reversed(list(first.items())))
            result = inspect_record(json.dumps(second, indent=2).encode(), service="tasks", version=version)
            self.assertEqual(result["service"], "tasks")


if __name__ == "__main__":
    unittest.main()
