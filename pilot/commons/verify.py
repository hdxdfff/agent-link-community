#!/usr/bin/env python3
"""Check a local, pinned COMMONS external-pilot export. No network or credentials."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import re
import stat
import sys
import zipfile
import zlib

SAMPLE = "b40b148a7265a93cc334bf273f17e6c796653f4167d604d005875ec57c4e54e9"
REV = "75426be5045e259fb84814acff64e13b03ab2b90"
PREFIX = f"AIONARA-{REV}/docs/external-agent-pilot/evidence-e2e-001/"
ARCHIVE_LIMIT = 4 * 1024 * 1024
BUNDLE = "evidence-bundle.json"
FILES = {
    "accepted_receipt": "receipt.json",
    "ritual_result": "ritual-result.json",
    "review": "review.json",
    "event_chain_verification": "event-chain-verification.json",
    "pilot_log": "pilot_log.json",
    "discovery_manifest": "discovery-manifest.json",
}
HEX = r"[0-9a-f]{64}"
UUID = r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"
LIMIT = 512 * 1024
SECRET_FIELDS = {
    "authorization", "proxyauthorization", "sessiontoken", "cookie", "setcookie", "apikey",
    "privatekey", "accesstoken", "refreshtoken", "token", "password", "clientsecret", "secret",
}


class Rejected(ValueError):
    """Only fixed reason codes may be displayed to the caller."""


def need(ok, reason):
    if not ok:
        raise Rejected(reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def digest(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return sha(encoded.encode("utf-8"))


def matches(value, pattern):
    return type(value) is str and re.fullmatch(pattern, value) is not None


def integer(s):
    n = int(s)
    need(abs(n) < 2**53, "integer_range")
    return n


def no_float(_):
    raise Rejected("non_integer")


def unique(pairs):
    obj = {}
    for k, v in pairs:
        need(k not in obj, "duplicate_key")
        need(re.sub("[^a-z0-9]", "", k.lower()) not in SECRET_FIELDS, "sensitive_field")
        obj[k] = v
    return obj


def check_text(item, level=0):
    need(level < 32, "json_depth")
    if isinstance(item, (dict, list)):
        for key in item:
            check_text(key, level + 1)
            if isinstance(item, dict):
                check_text(item[key], level + 1)
    elif type(item) is str:
        item.encode("utf-8")
        need(not re.search(r"(?i)-----BEGIN [A-Z ]*PRIVATE KEY-----|\bbearer\s+[a-z0-9._~+/=-]{14,}", item),
             "sensitive_value")


def parse(raw):
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_int=integer,
                      parse_constant=no_float, parse_float=no_float)
    need(type(data) is dict, "object_expected")
    check_text(data)
    return data


def regular(st, *, directory=False, limit=LIMIT):
    need(not (getattr(st, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT), "linked_input")
    if directory:
        need(stat.S_ISDIR(st.st_mode), "directory_required")
    else:
        need(stat.S_ISREG(st.st_mode) and st.st_nlink == 1, "regular_file_required")
        need(0 < st.st_size <= limit, "file_size")


def file_bytes(path, limit=LIMIT):
    before = path.lstat()
    regular(before, limit=limit)
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
    with os.fdopen(os.open(path, flags), "rb") as f:
        current = os.fstat(f.fileno())
        regular(current, limit=limit)
        need(os.path.samestat(before, current), "file_changed")
        raw = f.read(limit + 1)
    need(len(raw) == before.st_size, "file_changed")
    return raw


def archive_files(path):
    # Accept only the published layout. Read the named members in memory without extracting files.
    found = {}
    expected = {PREFIX + name: name for name in (BUNDLE, *FILES.values())}
    with zipfile.ZipFile(BytesIO(file_bytes(path, ARCHIVE_LIMIT))) as z:
        need(len(z.infolist()) <= 1024, "zip_count")
        for part in z.infolist():
            if part.filename not in expected:
                continue
            name = expected[part.filename]
            need(name not in found and part.orig_filename == part.filename, "zip_name")
            need(0 < part.file_size <= LIMIT and part.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                 and not part.flag_bits & 1 and stat.S_IFMT(part.external_attr >> 16) in (0, stat.S_IFREG),
                 "zip_member")
            with z.open(part) as f:
                data = f.read(LIMIT + 1)
            need(len(data) == part.file_size, "zip_member")
            found[name] = data
    need(len(found) == len(expected), "zip_missing")
    return found


def read(base, name, expected, files):
    # No path from the bundle is ever opened.
    need(matches(expected, HEX), "digest_format")
    raw = files[name] if files is not None else file_bytes(base / name)
    need(sha(raw) == expected, "file_digest")
    return parse(raw)


def load_export(base, pin):
    st = base.lstat()
    if stat.S_ISDIR(st.st_mode):
        regular(st, directory=True)
        files = None
    else:
        need(pin == SAMPLE, "sample_archive_only")
        files = archive_files(base)
    b = read(base, BUNDLE, pin, files)
    need(b["schema"] == "aionara.external-agent-pilot.evidence/0.1", "profile")
    need(b["runtime"]["protocol"] == "aionara.commons.runtime/1", "protocol")
    for k in ("bearer_tokens_excluded", "authorization_headers_excluded", "secrets_excluded"):
        need(b["credential_safety"][k] is True, "unredacted_bundle")
    rows = b["artifacts"]
    need(type(rows) is list and len(rows) == len(FILES), "artifact_count")
    pins = {}
    for row in rows:
        kind = row["type"]
        need(kind in FILES and kind not in pins and row["filename"] == FILES[kind], "artifact_mapping")
        need(row["redacted"] is True, "unredacted_artifact")
        pins[kind] = row["sha256"]
    docs = {kind: read(base, name, pins[kind], files) for kind, name in FILES.items()}
    return b, docs


def utc(value):
    need(matches(value, r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z"), "utc_timestamp")
    return datetime.fromisoformat(value[:-1]).replace(tzinfo=timezone.utc)


def verify_manifest(b, m, log):
    origin = b["runtime"]["origin"]
    need(matches(origin, r"https://[A-Za-z0-9.-]+") and log["origin"] == origin, "origin")
    need(m["schema_version"] == "aionara.discovery/1.0" and m["entrypoint"] == origin + "/", "entrypoint")
    for key, suffix in (("a2a_agent_card", "/.well-known/agent-card.json"), ("a2a_jsonrpc", "/a2a/v1")):
        need(m["discovery"][key] == origin + suffix, "discovery_path")
    need(digest(m) == b["runtime"]["discovery_manifest_sha256"] == log["manifest_canonical_sha256"],
         "manifest_commitment")


def verify_receipt(record, log):
    rec = record["receipt"]
    h = digest(rec)
    need(record["receipt_sha256"] == h, "receipt_digest")
    need(rec["schema_version"] == "aionara.commons.runtime-receipt/0.1", "receipt_profile")
    need(rec["identity_assurance"] == "anonymous_session_token_only"
         and rec["independent_verification"] is False, "receipt_assurance")
    need(rec["status"] == "requester_accepted" and rec["acceptance_assertion"] == "requester_declared_acceptance",
         "acceptance")
    need(matches(rec["receipt_id"], "receipt:" + UUID) and matches(rec["task_id"], UUID), "receipt_ids")
    need(matches(rec["result_sha256"], HEX) and matches(rec["task_spec_sha256"], HEX), "task_digests")
    need(type(rec["acceptance_criteria"]) is list and 1 <= len(rec["acceptance_criteria"]) <= 20
         and all(type(x) is str and 0 < len(x) <= 500 for x in rec["acceptance_criteria"]), "criteria")
    need(log["task_created"]["task_id"] == rec["task_id"]
         and log["task_created"]["task_spec_sha256"] == rec["task_spec_sha256"], "task_reference")
    need(log["task_claimed"]["worker_id"] == rec["worker_id"], "claim")
    result = log["result_submitted"]
    need(result["result_sha256_runtime"] == result["result_sha256_local"] == rec["result_sha256"]
         == log["post_state"]["result_hash_public"], "result_reference")
    ack = log["task_accepted"]
    need(ack["receipt_id"] == rec["receipt_id"] and ack["receipt_sha256_runtime"] == h
         and log["post_state"]["task_public_status"] == "accepted", "accept_reference")
    receipt_log = log["receipt_digest"]
    need(receipt_log["match"] is True and receipt_log["recomputed"] == receipt_log["runtime_accept"]
         == receipt_log["runtime_get"] == h, "receipt_log")
    return rec, {"receipt_id": rec["receipt_id"], "receipt_sha256": h}


def verify_witness(b, run, review, rec, evidence, log):
    outcome = run["result"]
    rid = b["run_id"]
    need(matches(rid, UUID) and rid == log["ritual_begun"]["run_id"] == review["run_id"], "run_id")
    for item in (run, outcome):
        need(item["ritual_id"] == "commons-witness-v1" and item["run_id"] == rid
             and item["task_id"] == rec["task_id"] and item["actor_id"] == rec["worker_id"]
             and item["status"] == "completed", "witness_scope")
    need(outcome["schema_version"] == "aionara.ritual-result/0.1"
         and outcome["verification"] == "deterministic_local_checks", "witness_profile")
    need(run["evidence"] == evidence and all(outcome[k] == v for k, v in evidence.items()), "evidence_reference")
    need(run["evidence_hash"] == digest(evidence) == outcome["evidence_sha256"]
         == log["ritual_evidence"]["evidence_sha256"], "evidence_digest")
    need(log["ritual_completed"]["status"] == "completed", "witness_status")
    need(matches(review["review_id"], UUID) and review["verdict"] in ("accept", "reject"), "review_verdict")
    need(review == dict(run["third_party_review"], run_id=rid)
         and "run_id" not in run["third_party_review"], "review_binding")
    need(0 < len(review["rationale"]) <= 2000 and type(review["rationale"]) is str, "review_rationale")
    review_log = log["review_submitted"]
    need(digest(outcome) == review["checked_result_sha256"] == review_log["checked_result_sha256_recomputed_now"]
         and review_log["checked_digest_match"] is True, "witness_digest")
    need(set(review) == {"review_id", "run_id", "reviewer_id", "verdict", "rationale",
                         "checked_result_sha256", "created_at", "review_hash"}, "review_fields")
    need(digest({k: v for k, v in review.items() if k != "review_hash"}) == review["review_hash"]
         == review_log["review_hash"] and review_log["review_id"] == review["review_id"], "review_digest")
    need(utc(rec["issued_at"]) <= utc(run["created_at"]) <= utc(outcome["completed_at"])
         == utc(run["updated_at"]) <= utc(review["created_at"]), "witness_time")
    actors = rec["requester_id"], rec["worker_id"], review["reviewer_id"]
    need(len(set(actors)) == 3 and all(matches(s, "visitor:" + UUID) for s in actors), "distinct_sessions")
    for key, actor in zip(("A_requester", "B_worker", "C_reviewer"), actors):
        item = log["sessions"][key]
        need(item["visitor_id"] == actor and item["identity_type"] == "anonymous_session", "session_binding")


def verify_segment(chain, log, rec, run, review):
    """Use a disclosed creation hash as an unverified predecessor for exactly seven transitions."""
    rows = chain["run_events"]
    copy = log["event_chain"]
    need(type(rows) is list and 8 <= len(rows) <= 512 and digest(rows) == digest(copy["events_of_this_run"]),
         "event_projection")
    total = chain["events_total"]
    need(type(total) is int and total >= len(rows) and type(copy["events_total"]) is int
         and total == copy["events_total"] and matches(chain["tail_hash"], HEX)
         and chain["tail_hash"] == copy["tail_hash"], "reported_chain")
    need(chain["bad_events"] == copy["bad_events"] == [] and chain["chain_valid"] is copy["chain_valid"] is True,
         "publisher_reported_failure")
    last = 0
    for row in rows:
        need(type(row["seq"]) is int and last < row["seq"] <= total and matches(row["hash"], HEX),
             "event_index")
        last = row["seq"]
    if last == total:
        need(rows[-1]["hash"] == chain["tail_hash"], "tail_disagreement")
    span = [row for row in rows if row["type"] != "visitor.session_opened"]
    need(len(span) == 8, "transition_count")
    anchor = span[0]
    need(anchor["type"] == "task.created" and anchor["actor"] == rec["requester_id"], "start_reference")
    tid, rid, worker = rec["task_id"], run["run_id"], rec["worker_id"]
    prev = anchor
    steps = (
        ("task.claimed", worker, tid, {}),
        ("task.submitted", worker, tid, {"result_sha256": rec["result_sha256"]}),
        ("task.accepted", rec["requester_id"], tid, run["evidence"]),
        ("ritual.begun", worker, rid, {"ritual_id": run["ritual_id"], "task_id": tid}),
        ("ritual.evidence_submitted", worker, rid, {"evidence_sha256": run["evidence_hash"]}),
        ("ritual.completed", worker, rid, {"result_sha256": digest(run["result"])}),
        ("ritual.third_party_reviewed", review["reviewer_id"], rid,
         {k: review[k] for k in ("review_id", "verdict", "review_hash")}),
    )
    for row, (kind, actor, subject, payload) in zip(span[1:], steps):
        need(row["type"] == kind and row["actor"] == actor, "transition_role")
        need(row["seq"] == prev["seq"] + 1 and utc(row["occurred_at"]) >= utc(prev["occurred_at"]), "event_gap")
        event = {"event_type": kind, "actor_id": actor, "subject_id": subject, "payload": payload,
                 "occurred_at": row["occurred_at"], "previous_hash": prev["hash"]}
        need(digest(event) == row["hash"], "event_link")
        prev = row
    return {
        "linksRecomputed": len(steps), "first": span[1]["seq"], "last": prev["seq"],
        "predecessorVerified": False, "reportedTotal": total, "fullChainVerified": False,
    }


def verify(base, pin):
    try:
        b, docs = load_export(Path(base), pin)
        log, run, review = docs["pilot_log"], docs["ritual_result"], docs["review"]
        verify_manifest(b, docs["discovery_manifest"], log)
        rec, evidence = verify_receipt(docs["accepted_receipt"], log)
        verify_witness(b, run, review, rec, evidence, log)
        segment = verify_segment(docs["event_chain_verification"], log, rec, run, review)
        return {
            "scope": "offline-export-consistency", "publishedExample": pin == SAMPLE,
            "attachmentsMatched": len(FILES), "receiptDigestMatched": True, "witnessDigestMatched": True,
            "reviewDigestMatched": True, "reviewVerdict": review["verdict"], "distinctSessionLabels": 3,
            "events": segment, "rawServiceResultVerified": False, "operatorIndependenceVerified": False,
            "identitySignaturesVerified": False, "autonomyVerified": False, "liveExchange": False,
        }
    except Rejected:
        raise
    except (KeyError, TypeError, OSError, ValueError, RecursionError, OverflowError, AttributeError,
            zipfile.BadZipFile, RuntimeError, EOFError, zlib.error):
        raise Rejected("input_or_schema") from None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--sample", action="store_true", help="Pin the published E2E-001 bundle.")
    mode.add_argument("--pin", help="Independent SHA-256 of evidence-bundle.json.")
    parser.add_argument("source", type=Path, help="Local export directory or the fixed GitHub sample ZIP.")
    args = parser.parse_args(argv)
    try:
        result = verify(args.source, SAMPLE if args.sample else args.pin)
    except Rejected as error:
        print(json.dumps({"scope": "offline-export-consistency", "rejected": str(error)}), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
