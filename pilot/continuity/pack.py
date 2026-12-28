"""Build the small offline add-on. Use the verified environment already set up for Choice."""
from pathlib import Path
from hashlib import sha256
from io import BytesIO
from zipfile import ZipFile, ZipInfo, ZIP_STORED
import sys

NAME = "AgentLink-Contact-History-1.0.0"
ROOT = Path(__file__).resolve().parents[2]
FILES = """
pilot/continuity/check.py pilot/continuity/evidence.py pilot/continuity/operator.mjs
pilot/check/verify_review.py first52/choice/agent_link_pair.py
pilot/read.mjs pilot/review-session.mjs pilot/operator-review.mjs pilot/protocol.mjs
mesh/wire.mjs joint/evidence.mjs resident/protocol.mjs resident/verify.mjs
""".split()


def manifest(files):
    return "".join(f"{sha256(data).hexdigest()}  {name}\n" for name, data in sorted(files.items())).encode()


def assemble():
    files = {}
    for name in [*FILES, "pilot/continuity/README.md"]:
        path = ROOT / name
        if not path.is_file() or path.resolve() != path or not 0 < path.stat().st_size <= 130000:
            raise ValueError(name)
        files["README.md" if name.endswith(".md") else name] = path.read_text(encoding="utf-8").encode("utf-8")
    files["CONTENTS.sha256"] = manifest(files)
    buffer = BytesIO()
    with ZipFile(buffer, "w") as z:
        for name, data in sorted(files.items()):
            member = ZipInfo(NAME+"/"+name, (2026,12,29,0,0,0))
            member.create_system = 3
            member.external_attr = 0o100644 << 16
            # Avoid compressor-dependent output. Windows and Linux should
            # reproduce the same ZIP bytes as well as the same members.
            z.writestr(member, data, ZIP_STORED)
    return buffer.getvalue()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("python3 -IB pilot/continuity/pack.py NEW_FOLDER")
    out = Path(sys.argv[1])
    data = assemble()
    out.mkdir(mode=0o700)
    name = NAME + ".zip"
    (out/name).write_bytes(data)
    (out/"SHA256SUMS").write_bytes(manifest({name: data}))
    print(sha256(data).hexdigest(), name, len(data))
