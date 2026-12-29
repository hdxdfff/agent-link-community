"""Check the six public-card mappings against the official A2A SDK and OASF schemas."""
from __future__ import annotations

import argparse
from base64 import b64decode
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import sys
from urllib.request import HTTPRedirectHandler, build_opener

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contact_directory import CARDS, VERSIONS, decode, encode, export_record, inspect_record, require, snapshot

PINS = {
    "1.0.0": "c404183f9640ed9c59964a282d90fcd1d19551d12dcf73e271785f2050c5c8bf",
    "1.1.0": "8d7c939a8f8f85fa2a2ee035c0bb9fde5314ff03d74524bc9aadc17f333edbf4",
    "1.2.0": "c42b2d956ac62155f3f8a16c33dba9feb3dba4c92b129fb7cef661ca02928380",
}
MAXIMUM = 420000


def normalized(item, key=""):
    """The schema server varies the order of alternatives. Only for checking schema files."""
    if type(item) is list:
        values = [normalized(v) for v in item]
        return sorted(values, key=encode) if key in ("oneOf", "anyOf", "required", "enum") else values
    if type(item) is dict:
        return {k: normalized(v, k) for k, v in item.items()}
    return item


def url(version):
    require(version in VERSIONS)
    return f"https://schema.oasf.outshift.com/schema/{version}/objects/record"


def schema(raw, version):
    data = decode(raw, MAXIMUM)
    require(data["$id"] == url(version))
    require(sha256(encode(normalized(data))).hexdigest() == PINS[version])
    return data


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("Unexpected schema redirect")


def get_schemas(folder):
    """Fetch only three fixed public schemas. No records leave this computer."""
    require(not folder.exists())
    items = {}
    for version in VERSIONS:
        with build_opener(NoRedirect()).open(url(version), timeout=25) as res:
            require(res.status == 200 and res.url == url(version))
            raw = res.read(MAXIMUM + 1)
        schema(raw, version)
        items[version] = raw
    folder.mkdir(mode=0o700)
    for version, raw in items.items():
        with (folder / f"oasf-{version}.json").open("xb") as f:
            f.write(raw)


def embedded(row):
    mod, = row["modules"]
    if row["schema_version"] == "1.2.0":
        artifact = mod["artifact"]
        raw = b64decode(artifact["data"], validate=True)
        require(artifact["size"] == len(raw))
        require(artifact["digest"] == "sha256:" + sha256(raw).hexdigest())
        require(artifact["media_type"] == "application/a2a-agent-card+json")
        return raw
    return encode(mod["data"]["card_data"])


def validate(folder):
    from a2a.types import AgentCard
    from google.protobuf.json_format import Parse
    from jsonschema import Draft7Validator

    checked = []
    for version in VERSIONS:
        with (folder / f"oasf-{version}.json").open("rb") as f:
            definitions = schema(f.read(MAXIMUM + 1), version)
        Draft7Validator.check_schema(definitions)
        validator = Draft7Validator(definitions)
        for service in CARDS:
            raw = snapshot(service)
            item = export_record(service, version)
            validator.validate(item)
            outgoing = embedded(item)
            require(decode(outgoing) == decode(raw))
            require(Parse(raw, AgentCard()) == Parse(outgoing, AgentCard()))
            if version == "1.2.0":
                require(raw == outgoing)
                interfaces = decode(outgoing)["supportedInterfaces"]
                index = item["modules"][0]["data"]
                require(index["url"] == interfaces[0]["url"])
                require(index["supported_protocols"] == [i["protocolBinding"] for i in interfaces])
            checked_view = inspect_record(encode(item), service=service, version=version)
            require(checked_view["grantsPermission"] is False)

            # Substitution remains a valid generic record, even with a different security profile.
            other = "connect" if service == "tasks" else "tasks"
            swapped = deepcopy(item)
            swapped["modules"] = export_record(other, version)["modules"]
            validator.validate(swapped)
            try:
                inspect_record(encode(swapped), service=service, version=version)
            except ValueError:
                pass
            else:
                raise AssertionError("An unexpected service was accepted")
            checked.append(dict(schema=version, service=service, a2aRoundTrip=True,
                                substitutionSchemaValid=True, substitutionLocallyRejected=True))
    return checked


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--download", action="store_true", help="First fetch three schemas into a new directory")
    args = parser.parse_args()
    if args.download:
        get_schemas(args.folder)
    print(json.dumps(validate(args.folder), indent=2))
