"""Offline Agent Link discovery exercise. No URL resolution and no service calls."""
from __future__ import annotations

import argparse
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path


CARDS = {
    "connect": "1499efb07f7c472dfd3735ee92550f27a1f3cb7d15b92717b12433efdcdfe5a5",
    "tasks": "3f52ad728429cfd69511035972320b54a720388c3e8bd6a1360891a745f14968",
}
VERSIONS = ("1.0.0", "1.1.0", "1.2.0")
FILES = Path(__file__).resolve().parent
CREATED = "2026-12-29T07:49:42Z"


def require(ok):
    if not ok:
        raise ValueError("The discovery example does not match the reviewed inputs")


def unique(pairs):
    result = dict(pairs)
    require(len(pairs) == len(result))
    return result


def decode(raw, limit=32768):
    require(type(raw) is bytes and 0 < len(raw) <= limit)
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique, parse_constant=lambda _: require(False))


def encode(item):
    return json.dumps(item, sort_keys=True, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode()


def snapshot(service):
    require(service in CARDS)
    with (FILES / (service + "-card.json")).open("rb") as fp:
        data = fp.read(4097)
    require(len(data) <= 4096 and sha256(data).hexdigest() == CARDS[service])
    return data


def export_record(service, version):
    """Map two fixed, public A2A test services. Exports no claims about their operators."""
    require(version in VERSIONS)
    raw = snapshot(service)
    card = decode(raw)
    interfaces = card["supportedInterfaces"]
    require({i["protocolVersion"] for i in interfaces} == {"1.0"})
    source = f"https://agent-link-{service}.agentlink-lab.workers.dev/.well-known/agent-card.json"
    module = {"id": 203, "name": "integration/a2a", "data": {"card_schema_version": "1.0"}}
    if version == "1.2.0":
        module["data"].update(url=interfaces[0]["url"],
                              supported_protocols=[i["protocolBinding"] for i in interfaces])
        module["artifact"] = {"media_type": "application/a2a-agent-card+json",
                              "digest": "sha256:" + CARDS[service], "size": len(raw),
                              "data": b64encode(raw).decode("ascii")}
    else:
        module["data"]["card_data"] = card
    if version == "1.0.0":
        skill = {"name": "data_engineering/data_transformation_pipeline", "id": 904}
    else:
        skill = {"name": "data_engineering_analytics/data_pipelines/data_transformation_pipeline", "id": 80402}
    return {
        "name": card["name"], "version": card["version"], "description": card["description"],
        "created_at": CREATED, "authors": ["Agent Link"], "schema_version": version,
        "skills": [skill], "domains": [{"name": "technology/communication_systems", "id": 108}],
        "locators": [{"type": "url", "urls": [source]}], "modules": [module],
        "annotations": {"agentlink.example": "discovery-only", "agentlink.card.sha256": CARDS[service]},
    }


def inspect_record(record, *, service, version):
    """Use caller-selected expectations rather than trusting metadata inside the record."""
    item = decode(record)
    require(encode(item) == encode(export_record(service, version)))
    card = decode(snapshot(service))
    return {
        "name": card["name"], "service": service, "cardSha256": CARDS[service],
        "skillIds": [skill["id"] for skill in card["skills"]],
        "bindings": [i["protocolBinding"] for i in card["supportedInterfaces"]],
        "securityProfile": "trial" if card.get("securityRequirements") else "none_declared",
        "agentIdentityVerified": False, "grantsPermission": False,
    }


def discover(records, *, version, skill):
    """Return every match without picking a peer or combining two security profiles."""
    require(version in VERSIONS and set(records) == set(CARDS))
    views = [inspect_record(records[s], service=s, version=version) for s in CARDS]
    return [v for v in views if skill in v["skillIds"]]


def run():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=("find", "export", "check"))
    cli.add_argument("--service", choices=tuple(CARDS))
    cli.add_argument("--schema", choices=VERSIONS, default="1.2.0")
    cli.add_argument("--file", type=Path, help="A record to check or a new export path")
    args = cli.parse_args()
    if args.mode == "find":
        if args.service or args.file:
            cli.error("find uses the two fixed samples")
        records = {k: encode(export_record(k, args.schema)) for k in CARDS}
        result = discover(records, version=args.schema, skill="checksum")
    elif args.mode == "export":
        if not args.service:
            cli.error("export requires --service")
        result = export_record(args.service, args.schema)
        if args.file:
            with args.file.open("xb") as target:
                target.write(encode(result) + b"\n")
            print("Saved one example. No directory entry or permission was created.")
            return
    else:
        if not args.service or not args.file:
            cli.error("check requires --service and --file")
        with args.file.open("rb") as fp:
            result = inspect_record(fp.read(32769), service=args.service, version=args.schema)
    print(json.dumps(result, indent=2, ensure_ascii=True))


if __name__ == "__main__":
    try:
        run()
    except FileExistsError:
        raise SystemExit("This destination already exists. Choose a new file.")
    except (OSError, ValueError, RecursionError):
        raise SystemExit("Unconfirmed. Check the file, service, schema version and original example.")
