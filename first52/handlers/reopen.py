"""Reopen an existing trial without executing the editable handler or making a request."""
import hashlib
import importlib.util
from importlib.machinery import SourceFileLoader
import json
import os
from pathlib import Path
import re
import stat
import sys

ROOT = Path(__file__).resolve().parent
SDK = "650b9cf0de540495369f79b2482fc2ccf97208eaf9b02bebaacfd0a15af5b940"
USAGE = "python -IB reopen.py my-node|my-python [GITHUB_LOGIN]\nRead recordsSha256 from stdin. Offline only."


def require(ok):
    if not ok:
        raise ValueError("check failed")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def local(path):
    meta = path.lstat()
    require(not (getattr(meta, "st_file_attributes", 0) & 0x400) and path.resolve(strict=True) == path)
    return meta


def read(path, limit):
    before = local(path)
    require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and 0 < before.st_size <= limit)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        current = os.fstat(stream.fileno())
        require(os.path.samestat(before, current) and current.st_nlink == 1 and current.st_size == before.st_size)
        data = stream.read(limit + 1)
        require(len(data) == before.st_size and os.path.samestat(current, local(path)))
    return data


def client():
    path = ROOT / "first_link.py"
    source = read(path, 200000)
    require(sha(source) == SDK)

    class VerifiedLoader(SourceFileLoader):
        def get_code(self, fullname):
            return self.source_to_code(source, self.path)

    loader = VerifiedLoader("first_link", str(path))
    spec = importlib.util.spec_from_file_location("first_link", path, loader=loader)
    sdk = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sdk)
    return sdk


def snapshot(folder, with_draft):
    path = ROOT / folder
    before = local(path)
    require(stat.S_ISDIR(before.st_mode))
    expected = ["listing.json", "proof.json"] if with_draft else ["proof.json"]
    require(sorted(p.name for p in path.iterdir()) == expected)
    proof = read(path / "proof.json", 16384)
    draft = read(path / "listing.json", 6499) if with_draft else None
    require(os.path.samestat(before, local(path)))
    pair = ["AgentLink/ConnectFiles/1", sha(proof), sha(draft) if draft else None]
    pin = sha(json.dumps(pair, separators=(",", ":")).encode())
    return proof, draft, pin


def saved_pin():
    if sys.stdin.isatty():
        print("Paste the saved recordsSha256 / 粘贴另存的核对值 > ", end="", file=sys.stderr, flush=True)
    value = sys.stdin.buffer.readline(67).decode("ascii")
    require(re.fullmatch(r"[a-f0-9]{64}(?:\r?\n)?", value))
    return value[:64]


def unique(items):
    result = dict(items)
    require(len(result) == len(items))
    return result


def decode(data):
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique, parse_constant=lambda _: require(False))


def main(args):
    if args == ["--help"]:
        print(USAGE)
        return 0
    if (len(args) not in (1, 2) or args[0] not in ("my-node", "my-python") or
            (len(args) == 2 and not re.fullmatch("[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}", args[1]))):
        print(USAGE, file=sys.stderr)
        return 2
    folder, login = args[0], args[1] if len(args) == 2 else None
    error = "Check the original first_link.py file and cryptography 41+."
    try:
        sdk = client()
        error = "Keep the original trial folder. Include the exact login only if listing.json exists."
        proof, draft, actual = snapshot(folder, bool(login))
        error = "Check the separate 64-character recordsSha256 and keep the original files."
        pin = saved_pin()
        require(actual == pin)
        error = "Check the signed records, exact login and system clock."
        data = decode(proof)
        checked = sdk.verify_trial(data)
        require(checked["verified"] is True and checked["signatures"] == 10)
        posting = "not-requested"
        if draft:
            claim = decode(draft)
            require(claim["claim"]["p"]["login"] == login)
            posting = sdk.review_draft(data, claim, login)["posting"]
        require(snapshot(folder, bool(login))[2] == pin)
        print(json.dumps(dict(source="saved", verified=True, signatures=10, localDraft=bool(draft),
                              posting=posting, submitted=False, registered=False, authorization="none",
                              handlerCalls=0, publicConnections=0), separators=(",", ":")))
        return 0
    except Exception:
        print(error + " Offline only. 未联网，请保留原件。", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
