"""Create deterministic console-only packages, without profiles or keys."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "internal" / "terminal"
TARGETS = {"linux": "Linux", "windows": "Windows", "darwin": "macOS"}


def build(output: Path):
    output = output.resolve()
    if output.is_relative_to(ROOT):
        raise ValueError("Use an empty release folder outside the source tree")
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("Output must be empty")
    code = (SRC / "cli.go").read_text(encoding="utf-8")
    version = re.search(r'const Version = "(\d+\.\d+\.\d+)"', code)[1]
    checks = []
    with tempfile.TemporaryDirectory(dir=output) as scratch:
        for system, label in TARGETS.items():
            for arch, cpu in (("amd64", "x64"), ("arm64", "arm64")):
                app = "agentlink-terminal" + (".exe" if system == "windows" else "")
                appfile = Path(scratch) / app
                env = dict(os.environ, CGO_ENABLED="0", GOOS=system, GOARCH=arch, GOTOOLCHAIN="local")
                subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-p", "4",
                                "-ldflags=-s -w", "-o", str(appfile), "./cmd/agentlink-terminal"],
                               cwd=ROOT, env=env, check=True)
                name = f"AgentLink-Terminal-{version}-{label}-{cpu}"
                path = output / (name + ".zip")
                items = {app: appfile, "README.md": SRC / "README.md",
                         "THIRD_PARTY.txt": ROOT / "THIRD_PARTY.txt"}
                with ZipFile(path, "x", compression=ZIP_DEFLATED, compresslevel=9) as z:
                    for file, source in items.items():
                        item = ZipInfo(name + "/" + file)
                        item.create_system = 3
                        item.external_attr = (0o100755 if file == app else 0o100644) << 16
                        z.writestr(item, source.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
                with ZipFile(path) as z:
                    if z.testzip() is not None or len(z.infolist()) != len(items):
                        raise ValueError("Package integrity error")
                    for file, source in items.items():
                        if z.read(name + "/" + file) != source.read_bytes():
                            raise ValueError("Unexpected package content")
                checks.append(hashlib.sha256(path.read_bytes()).hexdigest() + "  " + path.name)
                print(path.name, flush=True)
    (output / "SHA256SUMS").write_text("\n".join(sorted(checks)) + "\n", encoding="ascii")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("package.py EMPTY_OUTPUT_DIRECTORY")
    build(Path(sys.argv[1]))
