"""Build the standalone Beacon check kit from an explicit file list."""
import argparse
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

NAME = "AgentLink-Beacon-1.0.0"
FILES = ("README.md", "verify.py", "verify.mjs", "verify_trial.py", "sample.json", "sample-trial.ndjson",
         "test_verify.py", "test_trial.py", "verify.test.mjs", "beacon_http.py", "sdk_trial.py", "sdk_trial.mjs",
         "checks.py", "checks.mjs", "requirements.txt", "package.json", "package-lock.json")


def build(destination):
    destination.mkdir(exist_ok=True, parents=True)
    source = Path(__file__).parent
    entries = {name: (source / name).read_bytes() for name in FILES}
    entries["CONTENTS.sha256"] = "".join(
        sha256(body).hexdigest()+"  "+name+"\n" for name, body in sorted(entries.items())).encode()
    archive = destination / (NAME + ".zip")
    with ZipFile(archive, "x") as out:
        for name, body in sorted(entries.items()):
            info = ZipInfo(NAME+"/"+name, (2026, 12, 27, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            info.compress_type = ZIP_DEFLATED
            out.writestr(info, body)
    digest = sha256(archive.read_bytes()).hexdigest()+"  "+archive.name+"\n"
    with (destination / "SHA256SUMS").open("x", encoding="ascii", newline="\n") as f:
        f.write(digest)
    print(digest, end="")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output)
