"""Capture public v1.3.0 fixture runs before applying a verdict policy."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import cryptography

ARCHIVE = "b4bf5dd32da914ccc5ed2dded42aac41ae01b868414f7762a8eadadb502604a8"
PREFIX = "AgentLink-First-Link-MCP-1.3.0/"
NAMES = ("accept", "dispute", "stop")
FILES = ("agent-link-mcp.mjs", "request_check.py", "request-cases/SHA256SUMS",
         "request-cases/code.txt", *("request-cases/" + n + ".json" for n in NAMES))


def fingerprint(data):
    return {"bytes": len(data), "sha256": sha256(data).hexdigest()}


def unpack(path, root):
    with path.open("rb") as f:
        data = f.read(71128)
    if len(data) != 71127 or sha256(data).hexdigest() != ARCHIVE:
        raise ValueError("Use the unmodified First Link MCP 1.3.0 release ZIP")
    (root / "request-cases").mkdir()
    with ZipFile(BytesIO(data)) as z:
        for item in FILES:
            (root / item).write_bytes(z.read(PREFIX + item))
    # Change only a byte of the synthetic acknowledgement signature.
    before = (root / "request-cases/stop.json").read_bytes()
    signature = json.loads(before)["noticed"]["sig"].encode("ascii")
    if before.count(signature) != 1:
        raise ValueError("Ambiguous control")
    changed = (b"B" if signature[0] == 65 else b"A") + signature[1:]
    (root / "changed.json").write_bytes(before.replace(signature, changed))
    return {n: fingerprint((root / n).read_bytes()) for n in (*FILES, "changed.json")}


def scenarios():
    for name in NAMES:
        yield name, False, [name]
        for other in NAMES:
            yield name + "+" + other, False, [name, other]
    yield "wrong-anchor", True, ["accept"]
    yield "wrong-pair-anchor", True, ["stop", "accept"]
    yield "changed", False, ["changed"]
    yield "changed+accept", False, ["changed", "accept"]
    yield "accept+changed", False, ["accept", "changed"]


def capture(path):
    with TemporaryDirectory(prefix="agent-link-lab-") as tmp:
        root = Path(tmp)
        inputs = unpack(path, root)
        environment = {k: os.environ[k] for k in
                       ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR")
                       if k in os.environ}
        node = shutil.which("node")
        if not node:
            raise RuntimeError("Node.js 22.23+ is required")
        version = subprocess.check_output([node, "--version"], cwd=root,
                                          env=environment, timeout=10).decode().strip()
        commands = {"node": [node, "agent-link-mcp.mjs", "check", "request"],
                    "python": [sys.executable, "-IB", "request_check.py"]}
        pin = (root / "request-cases/code.txt").read_text(encoding="ascii").strip()
        wrong = ("1" if pin[0] == "0" else "0") + pin[1:]
        results = {}
        for case, mismatch, files in scenarios():
            args = [wrong if mismatch else pin] + [
                ("request-cases/" if n in NAMES else "") + n + ".json" for n in files]
            results[case] = {}
            for name, command in commands.items():
                run = subprocess.run(command + args, cwd=root, env=environment, timeout=15,
                                     stdin=subprocess.DEVNULL, capture_output=True)
                out, err = run.stdout.decode("utf-8"), run.stderr.decode("utf-8")
                if any(x in out + err for x in (pin, wrong, "AL49:", str(root))):
                    raise RuntimeError("Unexpected reader output")
                results[case][name] = {"exit": run.returncode, "stdout": out, "stderr": err}
        return {"format": "AgentLink/request-lab/1", "zip": ARCHIVE, "inputs": inputs,
                "capture": fingerprint(Path(__file__).read_bytes()),
                "environment": {"os": platform.system(), "arch": platform.machine(),
                                "python": platform.python_version(), "node": version,
                                "cryptography": cryptography.__version__}, "results": results}


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: capture.py RELEASE.zip NEW_REPORT.json")
    path, report = map(Path, sys.argv[1:])
    if report.exists():
        raise SystemExit("Choose a fresh report name")
    data = (json.dumps(capture(path), sort_keys=True, indent=2) + "\n").encode()
    with report.open("xb") as f:
        f.write(data)
    print("Captured. SHA-256", sha256(data).hexdigest())


if __name__ == "__main__":
    main()
