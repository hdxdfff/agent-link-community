"""Synthetic export with freshly calculated outer pins. Never contacts a runtime."""
from copy import deepcopy
from hashlib import sha256
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import warnings
import zipfile

PROGRAM = Path(__file__).with_name("verify.py").resolve()
spec = importlib.util.spec_from_file_location("commons_export", PROGRAM)
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)


def uid(n):
    return "00000000-0000-4000-8000-%012x" % n


def stamp(n):
    return "2026-01-01T00:00:%02d.000Z" % n


def sha(data):
    return sha256(data).hexdigest()


def hashed(data):
    return sha(json.dumps(data, separators=(",", ":"), ensure_ascii=False, sort_keys=True).encode())


def encoded(data):
    return (json.dumps(data, ensure_ascii=True, indent=1) + "\n").encode()


def make(verdict="accept"):
    a, w, c = ("visitor:" + uid(n) for n in (1, 2, 3))
    tid, rid = uid(4), uid(5)
    origin = "https://pilot.example"
    m = dict(schema_version="aionara.discovery/1.0", entrypoint=origin + "/", discovery=dict(
        a2a_agent_card=origin + "/.well-known/agent-card.json", a2a_jsonrpc=origin + "/a2a/v1"))
    rec = dict(schema_version="aionara.commons.runtime-receipt/0.1", task_id=tid, receipt_id="receipt:" + uid(6),
               requester_id=a, worker_id=w, task_spec_sha256=hashed("example"), result_sha256=hashed("7"),
               issued_at=stamp(4), status="requester_accepted", acceptance_criteria=["计算 3 + 4"],
               identity_assurance="anonymous_session_token_only", independent_verification=False,
               acceptance_assertion="requester_declared_acceptance")
    rh = hashed(rec)
    proof = dict(receipt_id=rec["receipt_id"], receipt_sha256=rh)
    core = dict(ritual_id="commons-witness-v1", task_id=tid, actor_id=w, status="completed", run_id=rid)
    result = dict(core, **proof, completed_at=stamp(7), schema_version="aionara.ritual-result/0.1",
                  verification="deterministic_local_checks", evidence_sha256=hashed(proof))
    v = dict(review_id=uid(7), reviewer_id=c, run_id=rid, created_at=stamp(8), verdict=verdict,
             rationale="Independent digest calculation. 仅校验摘要。", checked_result_sha256=hashed(result))
    v["review_hash"] = hashed(v)
    run = dict(core, created_at=stamp(5), updated_at=stamp(7), result=result, evidence=proof,
               evidence_hash=hashed(proof), third_party_review={k: v[k] for k in v if k != "run_id"})
    steps = [
        ("task.created", a, tid, {"spec_hash": rec["task_spec_sha256"], "title": "3 + 4"}),
        ("task.claimed", w, tid, {}),
        ("task.submitted", w, tid, {"result_sha256": rec["result_sha256"]}),
        ("task.accepted", a, tid, proof),
        ("ritual.begun", w, rid, dict(ritual_id="commons-witness-v1", task_id=tid)),
        ("ritual.evidence_submitted", w, rid, dict(evidence_sha256=hashed(proof))),
        ("ritual.completed", w, rid, dict(result_sha256=hashed(result))),
        ("ritual.third_party_reviewed", c, rid, {k: v[k] for k in ["review_id", "verdict", "review_hash"]}),
    ]
    rows, prev = [], "0" * 64
    for i, (kind, actor, subject, payload) in enumerate(steps, 1):
        prev = hashed(dict(actor_id=actor, subject_id=subject, event_type=kind, occurred_at=stamp(i),
                           previous_hash=prev, payload=payload))
        rows.append(dict(seq=i, type=kind, hash=prev, actor=actor, occurred_at=stamp(i)))
    summary = dict(events_total=8, tail_hash=prev, chain_valid=True, bad_events=[])
    chain = dict(summary, run_events=rows)
    log = dict(origin=origin, manifest_canonical_sha256=hashed(m),
               task_created=dict(task_id=tid, task_spec_sha256=rec["task_spec_sha256"]),
               task_claimed=dict(worker_id=w), task_accepted=dict(receipt_id=rec["receipt_id"], receipt_sha256_runtime=rh),
               result_submitted={k: rec["result_sha256"] for k in ["result_sha256_runtime", "result_sha256_local"]},
               receipt_digest=dict(match=True, runtime_accept=rh, runtime_get=rh, recomputed=rh),
               post_state=dict(task_public_status="accepted", result_hash_public=rec["result_sha256"]),
               ritual_begun=dict(run_id=rid), ritual_evidence=dict(evidence_sha256=hashed(proof)),
               ritual_completed=dict(status="completed"), review_submitted=dict(
                   review_id=v["review_id"], review_hash=v["review_hash"], checked_digest_match=True,
                   checked_result_sha256_recomputed_now=hashed(result)),
               sessions={k: dict(visitor_id=s, identity_type="anonymous_session")
                         for k, s in zip(("A_requester", "B_worker", "C_reviewer"), (a, w, c))},
               event_chain=dict(summary, events_of_this_run=deepcopy(rows)))
    b = dict(schema="aionara.external-agent-pilot.evidence/0.1", run_id=rid,
             runtime=dict(protocol="aionara.commons.runtime/1", origin=origin, discovery_manifest_sha256=hashed(m)),
             credential_safety=dict(authorization_headers_excluded=True, bearer_tokens_excluded=True, secrets_excluded=True))
    return b, dict(accepted_receipt=dict(receipt=rec, receipt_sha256=rh), ritual_result=run, review=v,
                   event_chain_verification=chain, pilot_log=log, discovery_manifest=m)


class Verify(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        self.b, self.docs = make()

    def bundle(self):
        raw = encoded(self.b)
        (self.base / checker.BUNDLE).write_bytes(raw)
        return sha(raw)

    def export(self):
        self.b["artifacts"] = []
        for k, name in checker.FILES.items():
            data = encoded(self.docs[k])
            (self.base / name).write_bytes(data)
            self.b["artifacts"].append(dict(type=k, filename=name, sha256=sha(data), redacted=True))
        return self.bundle()

    def run_cli(self, *args):
        return subprocess.run([sys.executable, "-IB", str(PROGRAM), *args, str(self.base)], capture_output=True,
                              timeout=10, stdin=subprocess.DEVNULL, check=False)

    def reject(self, pin=None, reason=None):
        with self.assertRaises(checker.Rejected) as err:
            checker.verify(self.base, self.export() if pin is None else pin)
        if reason:
            self.assertEqual(str(err.exception), reason)

    def test_no_network_and_measured_scope(self):
        pin = self.export()
        with patch("socket.socket.connect", side_effect=AssertionError("network")):
            result = checker.verify(self.base, pin)
        self.assertEqual(result["attachmentsMatched"], 6)
        self.assertEqual(result["events"], dict(first=2, last=8, reportedTotal=8, linksRecomputed=7,
                                                predecessorVerified=False, fullChainVerified=False))
        self.assertEqual(result["reviewVerdict"], "accept")
        self.assertEqual(result["distinctSessionLabels"], 3)
        self.assertFalse(result["publishedExample"])
        self.assertFalse(result["operatorIndependenceVerified"])

    def test_cli_accepts_honest_negative_verdict(self):
        self.b, self.docs = make("reject")
        proc = self.run_cli("--pin", self.export())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads(proc.stdout)["reviewVerdict"], "reject")

    def test_declarations_never_upgrade_assurance(self):
        self.b.update(checks=dict(requester_worker_operator_independence=True, autonomous_execution=True),
                      conclusion="SUCCESS", status="VERIFIED", pilot_id="withheld-example")
        output = checker.verify(self.base, self.export())
        self.assertTrue(all(output[k] is False for k in ["autonomyVerified", "operatorIndependenceVerified",
                                                       "rawServiceResultVerified", "identitySignaturesVerified",
                                                       "liveExchange"]))
        self.assertNotIn("withheld-example", json.dumps(output))

    def test_requires_out_of_band_pin(self):
        pin = self.export()
        self.assertEqual(self.run_cli().returncode, 2)
        self.assertEqual(self.run_cli("--sample").returncode, 1)
        self.reject(pin.upper(), "digest_format")
        self.reject("f" * 64, "file_digest")
        p = self.base / "review.json"
        p.write_bytes(p.read_bytes() + b" ")
        self.reject(pin, "file_digest")

    def test_malformed_publication(self):
        for field, value in (("filename", "../review.json"), ("filename", r"C:\other"),
                             ("type", "review"), ("redacted", 1), ("sha256", "00")):
            with self.subTest(field=field):
                self.export()
                self.b["artifacts"][0][field] = value
                self.reject(self.bundle())
        self.export()
        self.b["artifacts"].pop()
        self.reject(self.bundle(), "artifact_count")

    def test_missing_or_oversize(self):
        pin = self.export()
        path = self.base / "receipt.json"
        path.unlink()
        self.reject(pin)
        path.write_bytes(b" " * (checker.LIMIT + 1))
        self.reject(pin, "file_size")

    def test_hard_link(self):
        pin = self.export()
        os.link(self.base / "receipt.json", self.base / "alias")
        self.reject(pin, "regular_file_required")

    def test_non_regular_input(self):
        pin = self.export()
        path = self.base / "receipt.json"
        path.unlink()
        path.mkdir()
        self.reject(pin, "regular_file_required")

    def test_secret_or_parse_error_never_echoed(self):
        for raw in (b'{"a":1,"a":2}', b'{"x":NaN}', b'{"x":1.1}', b'{"x":9007199254740992}',
                    b'{"sessionToken":"sensitive-placeholder"}', b'{"a":"Bearer sensitive-placeholder"}',
                    b'{"a":"\\ud800"}', b"\xff", b"[" * 1200):
            with self.subTest(size=len(raw)):
                (self.base / checker.BUNDLE).write_bytes(raw)
                proc = self.run_cli("--pin", sha(raw))
                self.assertEqual(proc.returncode, 1)
                self.assertFalse(proc.stdout)
                self.assertNotIn(b"sensitive-placeholder", proc.stderr)
                self.assertNotIn(b"Traceback", proc.stderr)
                self.assertIn("rejected", json.loads(proc.stderr))

    def test_resealed_and_rehashed_inputs(self):
        cases = [
            ("accepted_receipt.receipt.acceptance_criteria", ["changed"]),
            ("accepted_receipt.receipt.worker_id", "visitor:" + uid(10)),
            ("accepted_receipt.receipt.identity_assurance", "verified"),
            ("accepted_receipt.receipt_sha256", "a" * 64),
            ("ritual_result.result.actor_id", "visitor:" + uid(1)),
            ("ritual_result.evidence_hash", "4" * 64),
            ("ritual_result.result.receipt_id", "receipt:" + uid(11)),
            ("ritual_result.result.completed_at", stamp(2)),
            ("ritual_result.third_party_review.verdict", "reject"),
            ("ritual_result.result_sha256", None),  # A sibling assertion must not become evidence.
            ("review.checked_result_sha256", "f" * 64),
            ("review.run_id", uid(9)),
            ("pilot_log.result_submitted.result_sha256_local", "f" * 64),
            ("pilot_log.task_created.task_id", uid(10)),
            ("pilot_log.sessions.B_worker.visitor_id", "visitor:" + uid(1)),
            ("pilot_log.post_state.task_public_status", "open"),
            ("event_chain_verification.chain_valid", 1),
            ("event_chain_verification.bad_events", ["missing"]),
            ("event_chain_verification.events_total", 7),
            ("discovery_manifest.discovery.a2a_jsonrpc", "https://other.example/a2a/v1"),
        ]
        for path, value in cases:
            with self.subTest(path=path):
                self.b, self.docs = make()
                obj = self.docs
                *parts, field = path.split(".")
                for part in parts:
                    obj = obj[part]
                if value is None:
                    self.docs["ritual_result"]["result"]["changed"] = True
                    value = hashed(self.docs["ritual_result"]["result"])
                obj[field] = value
                self.reject()

    def change_rows(self, mutate):
        chain = self.docs["event_chain_verification"]
        mutate(chain["run_events"])
        self.docs["pilot_log"]["event_chain"]["events_of_this_run"] = deepcopy(chain["run_events"])

    def test_event_gap_or_fabricated_projection(self):
        for modify in (lambda x: x.pop(3), lambda x: x[4].update(seq=3),
                       lambda x: x[1].update(type="task.created"), lambda x: x[1].update(seq=True),
                       lambda x: x[4].update(actor="visitor:" + uid(1)), lambda x: x[6].update(occurred_at=stamp(3)),
                       lambda x: x[0].update(hash="8" * 64), lambda x: x[4].update(hash="9" * 64)):
            with self.subTest(mutation=modify):
                self.b, self.docs = make()
                self.change_rows(modify)
                self.reject()

    def test_rehashed_review_and_log_still_need_event_link(self):
        r = self.docs["review"]
        r["rationale"] = "retrospectively edited"
        r["review_hash"] = hashed({k: v for k, v in r.items() if k != "review_hash"})
        self.docs["ritual_result"]["third_party_review"] = {k: v for k, v in r.items() if k != "run_id"}
        self.docs["pilot_log"]["review_submitted"]["review_hash"] = r["review_hash"]
        self.reject(reason="event_link")

    def test_reviewer_must_not_be_worker_even_if_hashes_are_updated(self):
        r = self.docs["review"]
        r["reviewer_id"] = self.docs["accepted_receipt"]["receipt"]["worker_id"]
        r["review_hash"] = hashed({k: v for k, v in r.items() if k != "review_hash"})
        self.docs["ritual_result"]["third_party_review"] = {k: v for k, v in r.items() if k != "run_id"}
        self.docs["pilot_log"]["review_submitted"]["review_hash"] = r["review_hash"]
        self.docs["pilot_log"]["sessions"]["C_reviewer"]["visitor_id"] = r["reviewer_id"]
        self.reject(reason="distinct_sessions")

    def zip_file(self, issue="", *, stored=False):
        source = self.base / "sample.zip"
        with warnings.catch_warnings(), zipfile.ZipFile(
                source, "w", compression=zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED) as z:
            warnings.filterwarnings("ignore", "Duplicate name", UserWarning)
            z.writestr("../never-extract", "unrelated")
            for name in (checker.BUNDLE, *checker.FILES.values()):
                key = checker.PREFIX + name
                data = (self.base / name).read_bytes()
                if name == "review.json":
                    if issue == "missing":
                        continue
                    if issue == "double":
                        z.writestr(key, data)
                    if issue == "size":
                        data = b"x" * (checker.LIMIT + 1)
                    if issue == "link":
                        key = zipfile.ZipInfo(key)
                        key.create_system = 3
                        key.external_attr = 0o120777 << 16
                    if issue == "different":
                        data += b" "
                z.writestr(key, data)
        return source

    def test_zip_matches_directory_and_writes_nothing(self):
        pin = self.export()
        with patch.object(checker, "SAMPLE", pin):
            for stored in (True, False):
                source = self.zip_file(stored=stored)
                self.assertEqual(checker.verify(source, pin), checker.verify(self.base, pin))
                self.assertFalse((self.base / "never-extract").exists())

    def test_zip_does_not_accept_matching_names_as_evidence(self):
        pin = self.export()
        with self.assertRaisesRegex(checker.Rejected, "sample_archive_only"):
            checker.verify(self.zip_file(), pin)
        with self.assertRaisesRegex(checker.Rejected, "file_digest"):
            checker.verify(self.zip_file(), checker.SAMPLE)
        with patch.object(checker, "SAMPLE", pin):
            for issue in ["missing", "double", "size", "link", "different"]:
                with self.subTest(issue=issue), self.assertRaises(checker.Rejected):
                    checker.verify(self.zip_file(issue), pin)

    def test_invalid_archive(self):
        path = self.base / "bad.zip"
        for data in (b"not a zip", b"\0" * (checker.ARCHIVE_LIMIT + 1)):
            path.write_bytes(data)
            with self.assertRaises(checker.Rejected):
                checker.verify(path, checker.SAMPLE)


if __name__ == "__main__":
    unittest.main()
