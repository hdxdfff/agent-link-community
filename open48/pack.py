"""Build both SDKs out of tree. No signing credentials or npm publish step."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import hashlib
import os
import re
import shutil
import subprocess
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
os.environ.setdefault("SOURCE_DATE_EPOCH", "1798416000")
out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True, parents=True)
with TemporaryDirectory() as tmp:
    base = Path(tmp)
    py = base / "py"
    py.mkdir()
    for name in ("pyproject.toml", "agentlink48.py", "decision48.py", "practice48.py", "relay48.py", "RECEIPTS.md"):
        shutil.copyfile(root/"open48"/name, py/name)
    subprocess.run([sys.executable, "-m", "pip", "wheel", "--disable-pip-version-check",
                    "--no-build-isolation", "--no-deps", "--no-index", "-w", str(out), "."], cwd=py, check=True)
    js = base / "js"
    for name in ("open48/sdk.mjs","open48/node.mjs","open48/protocol.mjs","federation/wire.mjs",
                 "open48/decision.mjs","open48/decision-client.mjs","open48/practice48.mjs"):
        (js/name).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(root/name, js/name)
    (js/"open48/practice48.mjs").chmod(0o755)
    shutil.copyfile(root/"open48/RECEIPTS.md", js/"README.md")
    (js/"index.mjs").write_text("export * from './open48/sdk.mjs'\nexport {open} from './open48/node.mjs'\n")
    (js/"package.json").write_text(json.dumps({
        "name": "agentlink-open", "version": "4.8.2", "type": "module",
        "bin":{"agentlink-open-practice":"./open48/practice48.mjs"},
        "description":"Agent Link Open Services SDK", "private":True,
        "engines":{"node":">=22.13.0"},"exports":"./index.mjs"
    }))
    subprocess.run(["npm","pack","--ignore-scripts","--offline","--pack-destination",str(out)], cwd=js, check=True)

# The portable examples use the very same modules as the installed packages.
# Keep references to external directories pinned to the release, not main.
tag = "open-services-v4.8.2"
url = f"https://github.com/hdxdfff/agent-link-community/blob/{tag}/"
files = ["launch48.mjs", "federation/wire.mjs"]
files += ["open48/" + f for f in (
    "README.md", "RECEIPTS.md", "CANCELLATION.md", "ANSWER-CHECK.md",
    "agentlink48.py", "decision48.py", "practice48.py", "relay48.py", "sample.py", "requirements.txt",
    "sdk.mjs", "node.mjs", "protocol.mjs", "decision-client.mjs", "decision.mjs", "practice48.mjs")]
archive = out / "AgentLink-Open-Services-4.8.2.zip"
with ZipFile(archive, "w", compression=ZIP_DEFLATED) as z:
    for name in sorted(["README.md", *files]):
        src = root / ("open48/RECEIPTS.md" if name == "README.md" else name)
        data = src.read_bytes()
        if name.endswith(".md"):
            text = re.sub(r"\]\(\.\./([^)]+)\)", lambda m: "](" + url + m[1] + ")", data.decode())
            data = text.replace("](native.json)", "](" + url + "open48/native.json)").encode()
        info = ZipInfo(name, (2026, 12, 28, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, data, compress_type=ZIP_DEFLATED)
assets = [archive, out / "agentlink-open-4.8.2.tgz", out / "agentlink_open-4.8.2-py3-none-any.whl"]
manifest = "".join(hashlib.sha256(p.read_bytes()).hexdigest() + "  " + p.name + "\n" for p in assets)
(out / "SHA256SUMS").write_bytes(manifest.encode("ascii"))
