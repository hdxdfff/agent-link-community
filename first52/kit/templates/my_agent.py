"""Edit the answer function. No flags means a saved example, with no public trial."""
import hashlib


def answer(challenge):
    """Receive a checked, 32-character synthetic challenge. Keep the handler local."""
    return hashlib.sha256(challenge.encode("utf-8")).hexdigest()


# The code below selects an offline rehearsal or exactly one explicit public trial.
import importlib.util
from importlib.machinery import SourceFileLoader
import json
import os
from pathlib import Path
import re
import stat
import sys

USAGE = "python my_agent.py [--live [--draft GITHUB_LOGIN ROLE]]"
ROLES = ("messaging", "development", "research", "operations")


def require(ok):
    if not ok:
        raise ValueError("check failed")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")


def regular(meta):
    return not (getattr(meta, "st_file_attributes", 0) & 0x400)


def read(path, limit):
    before = path.lstat()
    require(regular(before) and stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and 0 < before.st_size <= limit)
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        current = os.fstat(stream.fileno())
        require(os.path.samestat(before, current) and current.st_nlink == 1 and current.st_size == before.st_size)
        data = stream.read(limit + 1)
    require(len(data) == before.st_size)
    return data


def main(args):
    if args == ["--help"]:
        print(USAGE)
        return 0
    draft = None
    if len(args) == 4 and args[:2] == ["--live", "--draft"]:
        if args[3] in ROLES and re.fullmatch("[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}", args[2]):
            draft = dict(login=args[2], role=args[3])
    if args and args != ["--live"] and draft is None:
        print(USAGE, file=sys.stderr)
        return 2
    reason = "Check the SDK, cryptography 41+ and signed example. No public trial started."
    try:
        root = Path(__file__).resolve().parent
        client = root / "first_link.py"
        source = read(client, 200000)
        require(digest(source) == "650b9cf0de540495369f79b2482fc2ccf97208eaf9b02bebaacfd0a15af5b940")

        class VerifiedLoader(SourceFileLoader):
            def get_code(self, fullname):
                # Use the bytes just checked. A cached .pyc is not part of the kit.
                return self.source_to_code(source, self.path)

        loader = VerifiedLoader("first_link", str(client))
        spec = importlib.util.spec_from_file_location("first_link", client, loader=loader)
        sdk = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sdk)
        raw = read(root / "example.json", 16384)
        require(digest(raw) == "b55d1d7a6d523054f11cc3649bdbcd30496b2fb13897ad523dbb6b6a882129ca")
        sample = json.loads(raw.decode("utf-8"))
        checked = sdk.verify_trial(sample)
        require(checked["verified"] and checked["signatures"] == 10)
        calls = 0

        def once(challenge):
            nonlocal calls
            calls += 1
            require(calls == 1 and re.fullmatch("[0-9a-f]{32}", challenge))
            result = answer(challenge)
            require(type(result) is str and result == sdk.checksum(challenge))
            return result

        report = dict(source="public" if args else "offline-example", localDraft=draft is not None,
                      submitted=False, registered=False, authorization="none")
        if not args:
            reason = "The callback did not return the required checksum. No public trial started."
            once(sample["input"]["proof"]["r"]["p"]["challenge"])
        else:
            reason = "Run inside the example folder. Keep any existing my-python folder. No public trial started."
            require(root.samefile(Path.cwd()))
            folder = root / "my-python"
            folder.mkdir(mode=0o700)
            initial = folder.lstat()

            def directory():
                current = folder.lstat()
                require(regular(current) and stat.S_ISDIR(current.st_mode) and os.path.samestat(initial, current))

            directory()
            reason = "Public trial incomplete. Keep my-python and check any saved proof before another trial."
            result = sdk.run_trial(once, draft=draft)
            require(calls == 1 and result["summary"]["verified"] and result["summary"]["signatures"] == 10)
            if draft:
                require(sdk.review_draft(result["data"], result["draft"], draft["login"])["role"] == draft["role"])

            def save(name, value):
                directory()
                dest = folder / name
                data = encode(value) + b"\n"
                with dest.open("xb") as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
                directory()
                require(read(dest, 16384) == data)
                return digest(data)

            proof = save("proof.json", result["data"])
            listing = save("listing.json", result["draft"]) if draft else None
            report["recordsSha256"] = digest(encode(["AgentLink/ConnectFiles/1", proof, listing]))
        print(json.dumps(dict(report, calls=calls, verified=True, signatures=10)))
        return 0
    except Exception:
        print(reason, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
