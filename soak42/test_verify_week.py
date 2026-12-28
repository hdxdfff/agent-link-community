"""Offline tests. Synthetic signatures and clocks never enter the live study."""
import base64
import contextlib
import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("test_reader", HERE / "verify_week.py")
week = importlib.util.module_from_spec(spec)
spec.loader.exec_module(week)


def encode(b):
    return base64.urlsafe_b64encode(b).decode("ascii").rstrip("=")


def signing_pair():
    if week.BACKEND == "PyNaCl":
        from nacl.signing import SigningKey
        key = SigningKey.generate()
        return encode(bytes(key.verify_key)), lambda data: key.sign(data).signature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    key = Ed25519PrivateKey.generate()
    return encode(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)), key.sign


def json_bytes(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("ascii")


def synthetic():
    beacon, stamp = signing_pair()
    sides = ("east", "west")
    signatures = dict((s, signing_pair()) for s in sides)
    relays = {s: (signatures[s][0], signing_pair()[0]) for s in sides}
    run, link, start = "0" * 32, "1" * 32, 1700000000000
    rows = []
    for i in range(169):
        at = start + i * 3600000 + 1
        h = hashlib.sha256(f"agent-link/42/week/{run}/{i}".encode()).hexdigest()
        p = {"op": "checksum", "time": at // 1000, "digest": h, "id": h[:32]}
        receipt = dict(p=p, key=beacon, signature=encode(stamp(b"agent-link-connect/2.2\n" + json_bytes(p))))
        row = dict(i=i, at=at, elapsed=i, state="ok", receipt=receipt)
        for s, other in (sides, sides[::-1]):
            pub, sign = signatures[s]
            c = dict(node=relays[s][1], at=at // 1000, peer=relays[other][0],
                     link=link, active=1, until=at // 1000 + 60, kind="card", key=pub)
            row[s] = dict(p=c, sig=encode(sign(b"AgentLink/Federation/3.7\n" + json_bytes(c))))
        rows.append(row)
    return (dict(RUN=run, LINK=link, START=start, RELAYS=relays, BEACON=beacon,
                 PREFIX={1: hashlib.sha256(json_bytes(rows[:1])).hexdigest()}),
            dict(run=run, start=start, rows=rows, cursor=169, next=None))


def before(record, n):
    return {**record, "cursor": n, "rows": copy.deepcopy(record["rows"][:n]),
            "next": record["start"] + n * 3600000}


class Original(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.one = (HERE / "first.json").read_bytes()
        cls.many = (HERE / "checkpoint.json").read_bytes()

    def test_original_and_historical_record(self):
        a = week.compare(self.one)
        b = week.compare(self.many, self.one)
        self.assertEqual((a["matched"], b["matched"], b["signatures"]), (1, 21, 63))
        self.assertEqual((b["hours"], b["status"], b["snapshotOnly"]), (20, "running", True))
        self.assertEqual(b["rowDigest"], week.PREFIX[21])
        self.assertEqual(b["finish"], "2027-01-02T07:47:00.006Z")

    def test_earlier_archive_cannot_replace_a_live_observation_or_a_later_file(self):
        with self.assertRaisesRegex(week.Rejected, "older"):
            week.compare(self.many, clock=week.START + 20 * week.HOUR)
        with self.assertRaisesRegex(week.Rejected, "rollback"):
            week.compare(self.one, self.many)

    def test_real_sixty_hour_prefix_matches_the_two_earlier_publications(self):
        data = (HERE / "checkpoint-61.json").read_bytes()
        result = week.compare(data, self.many)
        self.assertEqual(result["fileDigest"], "fe19bdd91bcede13ecac133f4bc19b83ca538e49347ce043945ad6bbf77f642a")
        self.assertEqual(result["rowDigest"], week.PREFIX[61])
        self.assertEqual((result["matched"], result["signatures"], result["hours"]), (61, 183, 60))
        self.assertEqual((result["p50Ms"], result["p95Ms"], result["maxMs"]), (141, 215, 706))
        self.assertEqual(result["maxDeviationMs"], 128)
        with self.assertRaisesRegex(week.Rejected, "missing live"):
            week.compare(data, clock=week.START + 62 * week.HOUR)
        changed = json.loads(data)
        changed["rows"][59]["elapsed"] += 1
        with self.assertRaisesRegex(week.Rejected, "prefix at 61"):
            week.compare(json_bytes(changed))

    def test_modified_monitor_field_even_when_signatures_are_unchanged(self):
        record = json.loads(self.many)
        record["rows"][18]["elapsed"] += 1
        with self.assertRaisesRegex(week.Rejected, "prefix"):
            week.compare(json_bytes(record))

    def test_each_signed_part_is_required(self):
        for side, name in [("receipt", "signature"), ("west", "sig"), ("east", "sig")]:
            rec = json.loads(self.many)
            obj = rec["rows"][19][side]
            sig = obj[name]
            obj[name] = ("B" if sig[0] == "A" else "A") + sig[1:]
            with self.subTest(side=side), self.assertRaisesRegex(week.Rejected, "invalid signature"):
                week.compare(json_bytes(rec))

    def test_binding_freshness_and_exact_fields(self):
        for path, value in [
            (["east", "p", "active"], True), (["east", "p", "node"], week.RELAYS["west"][1]),
            (["east", "p", "link"], "0" * 32), (["east", "p", "until"], 1),
            (["west", "p", "peer"], week.BEACON), (["west", "p", "at"], 0),
            (["receipt", "key"], week.RELAYS["west"][0]), (["receipt", "p", "id"], "0" * 32),
            (["receipt", "p", "time"], 0), (["receipt", "p", "op"], "not-checksum"),
            (["receipt", "signature"], "bad"), (["east", "extra"], "ignored"),
            (["extra"], True), (["elapsed"], True), (["i"], 3), (["at"], 1),
        ]:
            rec = json.loads(self.many)
            target = rec["rows"][20]
            for k in path[:-1]:
                target = target[k]
            target[path[-1]] = value
            with self.subTest(path=path), self.assertRaises(week.Rejected):
                week.compare(json_bytes(rec))

    def test_failed_missing_and_reserved_slots_are_not_checkpoints(self):
        for state in ("missed", "interrupted", "failed", "other"):
            rec = json.loads(self.many)
            rec["rows"][-1]["state"] = state
            with self.subTest(state=state), self.assertRaises(week.Rejected):
                week.compare(self.many, json_bytes(rec))

    def test_ambiguous_or_oversized_input(self):
        for data in [b'{"a":0,"a":0}', b'{"a":0,"\\u0061":0}', b'1.0', b'NaN',
                     b'Infinity', b'{}' + b' ' * week.LIMIT, b'']:
            with self.assertRaises(week.Rejected):
                week.parse(data)

    def test_cli_cannot_overwrite_or_save_an_unverified_read(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "one.json"
            dest.write_bytes(self.one)
            args = ["--live", "--save", str(dest)]
            with patch.object(week, "live_report", return_value=b'{}') as read, contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(week.main(args), 1)
                read.assert_not_called()
                self.assertEqual(dest.read_bytes(), self.one)
                dest.unlink()
                self.assertEqual(week.main(args), 1)
                read.assert_called_once()
                self.assertFalse(dest.exists())

    def test_redirect_never_followed(self):
        response = io.BytesIO()
        with self.assertRaises(week.Rejected):
            week.NoRedirect().redirect_request(None, response, 301, "", {}, "https://example.org/")
        self.assertTrue(response.closed)

    def test_single_get_reports_failure_without_retry_or_output_file(self):
        error = week.urllib.error.HTTPError(week.URL, 403, "omitted", {}, None)
        with tempfile.TemporaryDirectory() as tmp, patch.object(week.urllib.request, "build_opener") as op:
            op.return_value.open.side_effect = error
            dest = Path(tmp) / "unused"
            with contextlib.redirect_stderr(io.StringIO()) as out:
                self.assertEqual(week.main(["--live", "--save", str(dest)]), 1)
            self.assertEqual(json.loads(out.getvalue()), {"status": "unavailable", "httpStatus": 403})
            self.assertTrue(error.closed)
            op.return_value.open.assert_called_once()
            req = op.return_value.open.call_args.args[0]
            self.assertEqual((req.full_url, req.get_method(), req.data), (week.URL, "GET", None))
            self.assertNotIn("authorization", {k.lower() for k, _ in req.header_items()})
            self.assertFalse(dest.exists())

    def test_file_only_never_uses_the_network(self):
        with patch.object(week, "live_report") as read, contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(week.main(["--file", str(HERE / "checkpoint.json"),
                                        "--since", str(HERE / "first.json")]), 0)
            self.assertTrue(json.loads(out.getvalue())["snapshotOnly"])
            read.assert_not_called()


class SyntheticEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.constants, cls.record = synthetic()

    def setUp(self):
        self.mock = patch.multiple(week, **self.constants)
        self.mock.start()
        self.addCleanup(self.mock.stop)
        self.finish = week.START + 168 * week.HOUR

    def test_only_final_observation_with_disarmed_alarm_passes(self):
        end = week.compare(json_bytes(self.record), clock=self.finish + 50)
        self.assertEqual((end["status"], end["signatures"], end["hours"]), ("passed", 507, 168))
        self.assertEqual((end["maxMs"], end["p50Ms"], end["p95Ms"]), (168, 84, 160))
        self.assertFalse(end["snapshotOnly"])
        self.assertIsNone(end["next"])
        self.assertEqual(week.compare(json_bytes(self.record), clock=self.finish - 1)["status"], "running")
        with self.assertRaisesRegex(week.Rejected, "armed"):
            week.compare(json_bytes({**self.record, "next": self.finish + 3600000}), clock=self.finish + 100)

    def test_penultimate_observation_cannot_pass_or_hide_a_missed_final_slot(self):
        data = json_bytes(before(self.record, 168))
        self.assertEqual(week.compare(data, clock=self.finish + 120000)["status"], "running")
        with self.assertRaisesRegex(week.Rejected, "missing live"):
            week.compare(data, clock=self.finish + 120001)

    def test_backdating_or_moving_the_alarm_breaks_the_clock(self):
        r = before(self.record, 2)
        with self.assertRaisesRegex(week.Rejected, "invalid start"):
            week.inspect(r, r["rows"][1]["at"] - 5001)
        for patch_values in [{"next": r["next"] + 1}, {"cursor": 1},
                             {"start": week.START - 1}, {"run": "c" * 32}]:
            with self.assertRaises(week.Rejected):
                week.inspect({**r, **patch_values})

    def test_times_and_replayed_receipts_are_rejected(self):
        for field, value in [("at", week.START + week.HOUR + 120001), ("elapsed", 30001),
                             ("receipt", self.record["rows"][0]["receipt"])]:
            r = before(self.record, 2)
            r["rows"][1][field] = value
            with self.assertRaises(week.Rejected):
                week.inspect(r)

    def test_changed_unpinned_row_rejected_against_local_copy(self):
        original = before(self.record, 2)
        later = before(self.record, 3)
        later["rows"][1]["elapsed"] += 1
        with self.assertRaisesRegex(week.Rejected, "changed prior"):
            week.compare(json_bytes(later), json_bytes(original))

    def test_dry_run_save_is_exclusive_and_readable(self):
        data = json_bytes(before(self.record, 3))
        with tempfile.TemporaryDirectory() as tmp, patch.object(week, "live_report", return_value=data), \
                patch.object(week.time, "time_ns", return_value=(week.START + 2 * week.HOUR + 50) * 1000000):
            target = Path(tmp) / "f.json"
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(week.main(["--live", "--save", str(target)]), 0)
            self.assertEqual(target.read_bytes(), data)
            self.assertFalse(json.loads(out.getvalue())["snapshotOnly"])
            self.assertTrue(week.compare(target.read_bytes())["snapshotOnly"])


if __name__ == "__main__":
    unittest.main()
