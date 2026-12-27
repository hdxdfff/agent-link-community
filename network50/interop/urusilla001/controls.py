"""Recheck a frozen public data pair and the diagnostic JSON, without networking."""
import base64
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sys

SPEC = importlib.util.spec_from_file_location("observe", Path(__file__).with_name("observe.py"))
obs = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(obs)
EXPECTED = "a0d8a0d1f917791581630d52e960bfb6717244b42ada7a36eb0bd107f8632f3e"


def rejected(fn):
    try:
        fn()
    except ValueError:
        return True
    raise ValueError("negative control was unexpectedly accepted")


def check(root):
    report = obs.observation(root)
    target = obs.file(root / "challenge_001.expected.json", 1575)
    obs.require(sha256(target).hexdigest() == EXPECTED)
    projection = (json.dumps(report["message"], indent=2, sort_keys=True, ensure_ascii=True) + "\n").encode()
    obs.require(projection == target, "JSON output")
    original = base64.urlsafe_b64decode(obs.file(root / "challenge_001.b64url", 1024).strip())
    obs.require(obs.reconstruct(json.loads(target)) == original, "JSON to bytes")
    goal = report["message"]["body"]
    obs.require(report["message"]["act"] == "REQUEST" and goal["kind"] == "goal")
    obs.require(goal["condition"]["arguments"][0]["uri"] == "sha256:" + obs.CAPSULE)
    safety = next(c["condition"] for c in goal["constraints"] if c["scope"] == "safety")
    obs.require(set(safety) == {"persistence", "permission_expansion", "external_effects", "spending_authority"})
    obs.require(all(v is False for v in safety.values()))

    vector = base64.b64decode(json.loads(obs.file(root / "urusilla_capsule_v0_1.json", 33476))
                              ["conformance"]["positive_vectors"][0]["wire_base64"], validate=True)
    obs.require(len(vector) == 221)
    bad_length = vector[:7] + b"\x81\x00" + vector[8:-16]
    # The last two inputs have valid checksums but noncanonical or excess bytes.
    obs.require(vector[7] == 1)
    cases = {
        "truncated": lambda: obs.diagnose(original[:-1]),
        "checksum": lambda: obs.diagnose(original[:-1] + bytes([original[-1] ^ 1])),
        "nonminimalLength": lambda: obs.diagnose(bad_length + sha256(bad_length).digest()[:16]),
        "trailingPayload": lambda: obs.diagnose(obs.frame(vector[8:-16] + b"\x00")),
    }
    return dict(runtime=report["runtime"], os=report["os"], capsule=obs.CAPSULE,
                strict=report["strict"], declared=report["declared"], observed=report["observed"],
                positiveVectorBytes=len(vector), inputBytes=len(original), inputDigest=obs.CHALLENGE,
                expectedBytes=len(target), generatedJSON=sha256(projection).hexdigest(),
                exactRoundTrip=True, rejected={name: rejected(fn) for name, fn in cases.items()},
                sessionAdopted=False, effectsAuthorized=0, modelComparisons=0)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Supply the folder containing the three original public files.")
    try:
        print(json.dumps(check(Path(sys.argv[1])), indent=2))
    except (ValueError, OSError, IndexError, KeyError, TypeError, StopIteration):
        sys.exit("Fixture mismatch. No action taken.")
