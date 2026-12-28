"""Reproducible source ZIP. Build with Python 3.10+ in a new directory."""
from hashlib import sha256
from pathlib import Path
import sys
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
LABEL = "AgentLink-Local-A2A-1.0.0"
PINS = {
    "click49/sdk/agentlink52.py": "3b959375d596d75e23d1f5ff7f278c42237b4d1df35fa3866cff772757bbdb81",
    "first52/first_link.py": "650b9cf0de540495369f79b2482fc2ccf97208eaf9b02bebaacfd0a15af5b940",
}


def source(p):
    if p.resolve() != p or not p.is_file():
        raise ValueError("Build from the source tree")
    return p.read_bytes().replace(b"\r\n", b"\n")


def sums(files):
    return "".join(f"{sha256(b).hexdigest()}  {n}\n" for n, b in sorted(files.items())).encode()


def build(out):
    files = {name: source(HERE/name) for name in ("connect.py", "example_server.py", "checksum.json",
                                                  "tickets.json", "requirements-example.txt", "README.md")}
    for member in ("__init__.py", "cli.py", "lease.py", "protocol.py", "transport.py", "test_adapter.py"):
        files["first52/a2a/local_http/" + member] = source(HERE/member)
    for name, pin in PINS.items():
        data = source(ROOT/name)
        if sha256(data).hexdigest() != pin:
            raise ValueError("Review the desktop and public transports")
        files[name] = data
    # Give the kit's packages precedence over other installed namespace packages.
    for package in ("click49", "click49/sdk", "first52", "first52/a2a"):
        files[package+"/__init__.py"] = b"# Agent Link local connector\n"
    files["CONTENTS.sha256"] = sums(files)
    out.mkdir(parents=True, exist_ok=False)
    path = out / (LABEL + ".zip")
    with ZipFile(path, "x") as z:
        for name, data in sorted(files.items()):
            entry = ZipInfo(LABEL+"/"+name, date_time=(2026, 12, 28, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    (out/"SHA256SUMS").write_bytes(sums({path.name: path.read_bytes()}))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("python -I pack.py NEW_DIRECTORY")
    build(Path(sys.argv[1]))
