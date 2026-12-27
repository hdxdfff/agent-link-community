"""Build the standalone Beacon check kit from an explicit file list."""
import argparse
import shutil
import subprocess
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

NAME = "AgentLink-Beacon-1.1.0"
FILES = ("README.md", "verify.py", "verify.mjs", "verify_trial.py", "sample.json", "sample-trial.ndjson",
         "test_verify.py", "test_trial.py", "verify.test.mjs", "beacon_http.py", "sdk_trial.py", "sdk_trial.mjs",
         "checks.py", "checks.mjs", "requirements.txt", "package.json", "package-lock.json",
         "task-issuer.json", "task_check.py", "task_sdk.py", "task_sdk.mjs", "checks_task_sdk.py",
         "test_task_check.py", "task.test.mjs", "sample-tasks/complete.json", "sample-tasks/cancel.json",
         "sample-tasks/original.json")


def build(destination):
    destination.mkdir(exist_ok=True, parents=True)
    source = Path(__file__).parent
    entries = {name: (source / name).read_bytes() for name in FILES}
    tool = shutil.which("esbuild")
    if not tool or subprocess.check_output([tool, "--version"], text=True).strip() != "0.28.2":
        raise SystemExit("Use esbuild 0.28.2 for a reproducible client")
    # Only local protocol helpers are bundled. Leave the existing offline
    # reader external so its own CLI entry point never runs under task.mjs.
    entries["task.mjs"] = subprocess.check_output(
        [tool, "task.mjs", "--bundle", "--platform=node", "--format=esm", "--target=node22.23",
         "--external:./verify.mjs", "--log-level=warning"], cwd=source)
    entries["CONTENTS.sha256"] = "".join(
        sha256(body).hexdigest()+"  "+name+"\n" for name, body in sorted(entries.items())).encode()
    archive = destination / (NAME + ".zip")
    with ZipFile(archive, "x") as out:
        for name, body in sorted(entries.items()):
            info = ZipInfo(NAME+"/"+name, (2026, 12, 28, 0, 0, 0))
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
