"""Offline structural observation of the two pinned UrusillaWire 0.1 examples.

This is a diagnostic for the public vectors only. Never negotiate a profile or
authorize an action on the basis of a header, checksum or decoded sender.
Python 3.10+, standard library. No imports from the participant, no sockets.
"""
import argparse
import base64
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys
from uuid import UUID

CAPSULE = "588034f997fb4f3d35dfdbb68afd9232a78192ac1fa497d565f67e0892358a27"
CHALLENGE = "490356636a8ebffa6cf4eb27b711459ce849bcbaf87bbf389e57545863054ce7"
VECTOR = "b84cd6ac927d4098651397141a9759103b3dcd3142e37aefcdfb07b1738839d1"
OBSERVED = bytes.fromhex("5552534c01")
ACTS = ["ASSERT", "QUERY", "REQUEST", "PROPOSE", "COMMIT", "RESOLVE", "RETRACT"]


def require(ok, why="unsupported or malformed fixture"):
    if not ok:
        raise ValueError(why)


def file(path, size):
    require(path.is_file() and not path.is_symlink())
    with path.open("rb") as f:
        raw = f.read(size + 1)
    require(0 < len(raw) <= size)
    return raw


def u(n):
    require(type(n) is int and 0 <= n < 2**64)
    result = bytearray()
    while n >= 128:
        result.append((n & 127) | 128)
        n >>= 7
    result.append(n)
    return bytes(result)


class Cursor:
    def __init__(self, b):
        self.b = b
        self.pos = 0
        self.words = []

    def take(self, n):
        end = self.pos + n
        require(n >= 0 and end <= len(self.b))
        data = self.b[self.pos:end]
        self.pos = end
        return data

    def octet(self):
        return self.take(1)[0]

    def natural(self):
        begin = self.pos
        value = 0
        for shift in range(0, 70, 7):
            x = self.octet()
            value |= (x & 127) << shift
            if not x & 128:
                require(u(value) == self.b[begin:self.pos])
                return value
        raise ValueError("integer limit")

    def count(self):
        n = self.natural()
        require(n <= 750)
        return n

    def word(self):
        i = self.natural()
        require(i < len(self.words))
        return self.words[i]

    def item(self, depth=0):
        require(depth <= 64)
        tag = self.octet()
        if tag < 3:
            return (None, False, True)[tag]
        if tag == 3:
            return self.natural()
        if tag == 6:
            return self.word()
        if tag == 8:
            return [self.item(depth + 1) for _ in range(self.count())]
        if tag == 9:
            m = {}
            for _ in range(self.count()):
                name = self.word()
                require(name not in m)
                m[name] = self.item(depth + 1)
            return m
        raise ValueError("outside the diagnostic subset")

    def uuid(self):
        return str(UUID(bytes=self.take(16)))


def frame(data):
    require(0 < len(data) <= 750)
    head = OBSERVED + b"\x01" + u(len(data)) + data
    return head + sha256(head).digest()[:16]


def reconstruct(m):
    weights = Counter([m["sender"], *m["recipients"], m["schema"]])

    def count(x):
        if type(x) is dict:
            for key, value in x.items():
                weights[key] += 1
                count(value)
        elif type(x) is list:
            for v in x:
                count(v)
        elif type(x) is str:
            weights[x] += 1

    count(m["body"])
    count(m["meta"])
    words = sorted(weights, key=lambda x: (-weights[x], len(x.encode()), x.encode()))
    ref = {x: u(i) for i, x in enumerate(words)}

    def emit(x):
        if x is None:
            return b"\x00"
        if type(x) is bool:
            return b"\x02" if x else b"\x01"
        if type(x) is int:
            return b"\x03" + u(x)
        if type(x) is str:
            return b"\x06" + ref[x]
        if type(x) is list:
            return b"\x08" + u(len(x)) + b"".join(emit(v) for v in x)
        require(type(x) is dict)
        return b"\x09" + u(len(x)) + b"".join(ref[k] + emit(x[k]) for k in sorted(x, key=str.encode))

    payload = [
        u(len(words)), *(u(len(w.encode())) + w.encode() for w in words),
        UUID(m["id"]).bytes, UUID(m["session"]).bytes, ref[m["sender"]],
        u(len(m["recipients"])), *(ref[r] for r in m["recipients"]),
        bytes([ACTS.index(m["act"])]),
        b"\x00" if m["reply_to"] is None else b"\x01" + UUID(m["reply_to"]).bytes,
        ref[m["schema"]], u(m["logical_clock"]), u(m["expires_ms"]),
        u(0 if m["confidence_ppm"] is None else m["confidence_ppm"] + 1),
        bytes([sum(1 << ACTS.index(x) for x in m["expected"])]), emit(m["body"]), emit(m["meta"]),
    ]
    return frame(b"".join(payload))


def diagnose(data):
    require(len(data) <= 750 and data.startswith(OBSERVED + b"\x01"))
    require(sha256(data[:-16]).digest()[:16] == data[-16:], "checksum")
    c = Cursor(data[6:-16])
    require(c.natural() == len(c.b) - c.pos, "size")
    c.words = [c.take(c.count()).decode("utf-8", "strict") for _ in range(c.count())]
    require(len(set(c.words)) == len(c.words))
    result = dict(id=c.uuid(), session=c.uuid(), sender=c.word(), recipients=[c.word() for _ in range(c.count())])
    require(result["sender"] and result["recipients"] and all(result["recipients"]))
    require(len(set(result["recipients"])) == len(result["recipients"]))
    act, has_reply = c.octet(), c.octet()
    require(act < len(ACTS) and has_reply in (0, 1))
    result.update(act=ACTS[act], reply_to=c.uuid() if has_reply else None, schema=c.word(),
                  logical_clock=c.natural(), expires_ms=c.natural())
    confidence, bits = c.natural(), c.octet()
    require(confidence <= 1000001 and bits < 128)
    result.update(confidence_ppm=confidence - 1 if confidence else None,
                  expected=[name for i, name in enumerate(ACTS) if bits & (1 << i)],
                  body=c.item(), meta=c.item())
    require(c.pos == len(c.b) and type(result["meta"]) is dict)
    require(reconstruct(result) == data, "round trip")
    return result


def observation(root):
    cap = file(root / "urusilla_capsule_v0_1.json", 33476)
    require(sha256(cap).hexdigest() == CAPSULE, "capsule pin")
    capsule = json.loads(cap)
    magic = bytes.fromhex(capsule["wire_grammar"]["magic_hex"])
    test = capsule["conformance"]["positive_vectors"][0]
    vector = base64.b64decode(test["wire_base64"], validate=True)
    require(sha256(vector).hexdigest() == VECTOR and len(vector) == 221)
    challenge = file(root / "challenge_001.b64url", 1024).strip()
    raw = base64.b64decode(challenge, altchars=b"-_", validate=True)
    require(base64.urlsafe_b64encode(raw) == challenge and len(raw) == 750 and sha256(raw).hexdigest() == CHALLENGE)
    require(not vector.startswith(magic) and not raw.startswith(magic), "reassess the profile")
    require(diagnose(vector) == {**test["input"], **test["normalized_additions"]}, "vector comparison")
    msg = diagnose(raw)
    return dict(capsule=CAPSULE, declared=magic.hex(), observed=raw[:5].hex(), strict="rejected-header",
                diagnostic="pinned-data-only", frame=CHALLENGE, bytes=len(raw), exactReconstruction=True,
                runtime=platform.python_implementation() + " " + platform.python_version(), os=platform.system(),
                adoption=False, authorizedEffects=0, message=msg)


def main():
    parser = argparse.ArgumentParser(description="Inspect only two pinned public diagnostic frames")
    parser.add_argument("data", type=Path, help="folder with original Capsule and challenge_001.b64url")
    args = parser.parse_args()
    try:
        print(json.dumps(observation(args.data), sort_keys=True, ensure_ascii=True, indent=2))
    except (KeyError, ValueError, IndexError, OSError, TypeError):
        sys.exit("Diagnostic failed; no adoption or action.")


if __name__ == "__main__":
    main()
