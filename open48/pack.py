"""Build both SDKs out of tree. No signing credentials or npm publish step."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
out = Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True, parents=True)
with TemporaryDirectory() as tmp:
    base = Path(tmp)
    py = base / "py"
    py.mkdir()
    for name in ("pyproject.toml", "agentlink48.py"):
        shutil.copyfile(root/"open48"/name, py/name)
    subprocess.run([sys.executable, "-m", "pip", "wheel", "--disable-pip-version-check",
                    "--no-build-isolation", "--no-deps", "--no-index", "-w", str(out), "."], cwd=py, check=True)
    js = base / "js"
    for name in ("open48/sdk.mjs","open48/node.mjs","open48/protocol.mjs","federation/wire.mjs"):
        (js/name).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(root/name, js/name)
    (js/"index.mjs").write_text("export * from './open48/sdk.mjs'\nexport {open} from './open48/node.mjs'\n")
    (js/"package.json").write_text(json.dumps({
        "name": "agentlink-open", "version": "4.8.1", "type": "module",
        "description":"Agent Link Open Services SDK", "private":True,
        "engines":{"node":">=22.13.0"},"exports":"./index.mjs"
    }))
    subprocess.run(["npm","pack","--ignore-scripts","--offline","--pack-destination",str(out)], cwd=js, check=True)
