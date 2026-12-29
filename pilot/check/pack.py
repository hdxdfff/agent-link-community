"""Build Operator Check 1.8.0 offline. Input is an explicit public source list."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import posixpath
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[2]
NAME = "AgentLink-Operator-Check-1.8.0"
WEB = "https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/"
FILES = """
relay.mjs pilot/RELAY.md pilot/check/relay.test.mjs
review.mjs pilot/REVIEW.md pilot/operator-review.mjs pilot/review-session.mjs pilot/review-cli.mjs
pilot/check/review-demo.mjs pilot/check/review-cross.mjs pilot/check/review.test.mjs pilot/check/verify_review.py
mesh/vendor/LICENSE mesh/vendor/nacl-fast.cjs mesh/wire.mjs mesh/agent.mjs
resident/verify.mjs resident/protocol.mjs joint/evidence.mjs
pilot/README.md pilot/APPOINTMENT.md pilot/after-close.mjs pilot/appointment.json
pilot/sample.json pilot/cli.mjs pilot/private-input.mjs pilot/trial-action.mjs pilot/client.mjs pilot/files.mjs pilot/worker.mjs
pilot/read.mjs pilot/protocol.mjs pilot/ready.mjs pilot/reconcile/read.mjs
pilot/check/README.md pilot/check/local.mjs pilot/check/records.mjs
pilot/check/process.mjs pilot/check/rehearse.mjs pilot/check/ready.test.mjs
pilot/check/destinations.mjs pilot/check/pickup.test.mjs pilot/pickup.mjs
pilot/MEET.md pilot/meet.mjs pilot/meet-cli.mjs pilot/meet-store.mjs pilot/meet-client.mjs pilot/meeting-commands.mjs
pilot/check/meet.mjs pilot/check/meet.test.mjs pilot/check/meet-authorization.test.mjs pilot/check/private-entry.test.mjs
pilot/LOCAL.md pilot/visitor.mjs pilot/check/visit.mjs pilot/check/visitor.test.mjs
pilot/check/verify_visit.py python/agentlink_messenger/_wire.py python/agentlink_messenger/operator_trial.py
pilot/hosted/cli.mjs pilot/hosted/session.mjs pilot/hosted/policy.mjs pilot/hosted/remote.mjs
pilot/hosted/project.mjs pilot/hosted/project.json pilot/hosted/README.md
pilot/hosted/NOTE.md pilot/hosted/note.mjs pilot/hosted/note-thread.mjs pilot/hosted/note-session.mjs
pilot/hosted/note-command.mjs pilot/hosted/note-cli.mjs pilot/hosted/note.test.mjs pilot/check/verify_note.py
pilot/hosted/fixture.mjs pilot/hosted/service.mjs pilot/hosted/service.test.mjs pilot/hosted/session.test.mjs
""".split()


def manifest(files):
    return "".join(f"{sha256(v).hexdigest()}  {k}\n" for k, v in sorted(files.items())).encode()


def assemble():
    data = {}
    for name in FILES:
        src = ROOT / name
        if src.is_symlink() or src.resolve() != src or not src.is_file():
            raise ValueError(name)
        raw = src.read_bytes().replace(b"\r\n", b"\n")
        if name.endswith(".md"):
            for ref, target in (("../python/OPERATORS.md", "python/OPERATORS.md"),
                                ("../joint/README.md", "joint/README.md"),
                                ("reconcile/README.md", "pilot/reconcile/README.md")):
                raw = raw.replace(("](" + ref).encode(), ("](" + WEB + target).encode())
        data[name] = raw
    data["README.md"] = data["pilot/check/README.md"].replace(b"](../", b"](pilot/")
    data["visit.mjs"] = b"#!/usr/bin/env node\nimport './pilot/hosted/cli.mjs'\n"
    data["visit-note.mjs"] = b"#!/usr/bin/env node\nimport './pilot/hosted/note-cli.mjs'\n"
    data["meet.mjs"] = b"#!/usr/bin/env node\nimport './pilot/meet-cli.mjs'\n"
    data["python/agentlink_messenger/__init__.py"] = b'"""Offline operator evidence subset, not the full Messenger SDK."""\n'
    for name, raw in data.items():
        if not name.endswith(".md"):
            continue
        for link in re.findall(r"\]\(([^)]+)\)", raw.decode()):
            if link.startswith(("https://", "#")):
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(name), link.split("#")[0]))
            if target not in data:
                raise ValueError((name, link))
    data["CONTENTS.sha256"] = manifest(data)
    result = BytesIO()
    with ZipFile(result, "w", compression=ZIP_DEFLATED, compresslevel=9) as z:
        for k, v in sorted(data.items()):
            info = ZipInfo(NAME + "/" + k, (2026, 12, 29, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, v, compress_type=ZIP_DEFLATED, compresslevel=9)
    return result.getvalue()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("python3 pilot/check/pack.py NEW_DIRECTORY")
    output = Path(sys.argv[1])
    archive = assemble()
    output.mkdir(mode=0o700)
    file = NAME + ".zip"
    (output / file).write_bytes(archive)
    (output / (NAME + ".sha256")).write_bytes(manifest({file: archive}))
    print(sha256(archive).hexdigest(), file, len(archive))
