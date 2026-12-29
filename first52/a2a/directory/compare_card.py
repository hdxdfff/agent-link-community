"""Compare one owner-selected public A2A card with a local OASF record. No network I/O."""
from __future__ import annotations

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from check_profiles import MAXIMUM, embedded, schema
from contact_directory import VERSIONS, decode, encode, require


def read(path, limit):
    require(path.is_file())
    with path.open("rb") as source:
        content = source.read(limit + 1)
    require(0 < len(content) <= limit)
    return content


def endpoint(value):
    require(type(value) is str and value.isascii() and value.startswith("https://"))
    require(all(32 < ord(ch) < 127 for ch in value))
    require(all(s not in value for s in ("?", "#", "@", "\\")))
    parts = urlsplit(value)
    require(parts.hostname and parts.netloc and parts.port in (None, 443))


def match(raw_card, raw_record, *, expected, version, definitions):
    """Restricted A2A 1.0 profile. Never returns an address or executes an operation."""
    from a2a.types import AgentCard
    from google.protobuf.json_format import Parse
    from jsonschema import Draft7Validator

    require(type(expected) is str and re.fullmatch("[a-f0-9]{64}", expected))
    require(sha256(raw_card).hexdigest() == expected)
    require(version in VERSIONS)
    record = decode(raw_record, 65536)
    card = decode(raw_card)
    require(type(record) is dict and type(card) is dict)
    require(record.get("schema_version") == version)
    require(record.get("annotations", {}).get("agentlink.card.sha256", expected) == expected)
    require(all(type(card.get(k)) is str and card[k].strip() for k in ("name", "version", "description")))
    require(all(record.get(k) == card[k] for k in ("name", "description", "version")))
    require(type(card.get("skills")) is list and 1 <= len(card["skills"]) <= 32)
    require(all(type(x) is dict and type(x.get("id")) is str and x["id"].strip() for x in card["skills"]))
    require(len({x["id"] for x in card["skills"]}) == len(card["skills"]))
    interfaces = card["supportedInterfaces"]
    require(type(interfaces) is list and 1 <= len(interfaces) <= 8)
    require(all(type(i) is dict and i["protocolVersion"] == "1.0" for i in interfaces))
    transports = [i["protocolBinding"] for i in interfaces]
    require(len(set(transports)) == len(transports) and set(transports) <= {"HTTP+JSON", "JSONRPC", "GRPC"})
    for interface in interfaces:
        endpoint(interface["url"])
    # A locator is for cataloguing. It cannot override the card's service URL.
    require(len(record.get("locators", [])) <= 1)
    for locator in record.get("locators", []):
        require(set(locator) == {"type", "urls"} and locator["type"] == "url")
        require(len(locator["urls"]) == 1)
        address = locator["urls"][0]
        endpoint(address)
        first = urlsplit(interfaces[0]["url"])
        require(address == f"https://{first.netloc}/.well-known/agent-card.json")
    require(len(record.get("skills", [])) <= 16 and len(record.get("domains", [])) <= 16)
    require(len(record["modules"]) == 1)
    module = record["modules"][0]
    require(module.get("name") == "integration/a2a")
    require(type(module.get("id", 203)) is int and module.get("id", 203) == 203)
    data = module["data"]
    require(data["card_schema_version"] == "1.0")
    if version == "1.2.0":
        require(set(module["artifact"]) == {"media_type", "digest", "size", "data"})
        require(type(module["artifact"]["size"]) is int)
        require(data["url"] == interfaces[0]["url"] and data["supported_protocols"] == transports)
        require(embedded(record) == raw_card)
        comparison = "exact_bytes"
    else:
        require("artifact" not in module)
        require(embedded(record) == encode(card))
        comparison = "json_fields"
    Parse(raw_card, AgentCard())
    verified_schema = schema(definitions, version)
    Draft7Validator.check_schema(verified_schema)
    require(Draft7Validator(verified_schema).is_valid(record))
    return dict(schema=version, cardMatch=comparison, interfaceCount=len(interfaces),
                declaredSecurityRequirements=bool(card.get("securityRequirements")),
                agentIdentityVerified=False, grantsPermission=False, networkRequests=0)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--card", required=True, type=Path)
    cli.add_argument("--record", required=True, type=Path)
    cli.add_argument("--sha256", required=True, help="Independent digest of the exact public card")
    cli.add_argument("--schema", required=True, choices=VERSIONS)
    cli.add_argument("--schemas", required=True, type=Path)
    args = cli.parse_args()
    try:
        result = match(read(args.card, 32768), read(args.record, 65536), expected=args.sha256,
                       version=args.schema, definitions=read(args.schemas / f"oasf-{args.schema}.json", MAXIMUM))
    except ImportError:
        raise SystemExit("Install the versions in requirements.txt before checking a record.")
    except Exception:
        raise SystemExit("Unconfirmed. Check the original card, independent digest, record and supported profile.")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
