#!/usr/bin/env python3
"""Build deterministic Agent Link Host preview archives. No publishing or signing."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
VERSION = "0.2.1"
SDK = ["agentlink/__init__.py", "host_mcp.py", "requirements-mcp.txt", "test_host.py"]


def go(*args, target="linux"):
    env = dict(os.environ, CGO_ENABLED="0", GOOS=target, GOARCH="amd64", GOAMD64="v1")
    return subprocess.check_output(["go", *args], cwd=HERE, env=env, text=True)


def notice():
    items = ["---- " + name + "\n" + (HERE / "host-ui/vendor" / path).read_text("utf-8")
             for name, path in [("@xterm/xterm 6.0.0", "LICENSE"), ("@xterm/addon-fit 0.11.0", "fit-LICENSE")]]
    for mod in json.loads(go("mod", "edit", "-json"))["Require"]:
        path = mod["Path"]
        base = Path(go("list", "-m", "-f", "{{.Dir}}", path).strip())
        names = ["LICENSE", "LICENSE.txt", "LICENSE.md"]
        found = [base / name for name in names if (base / name).is_file()]
        if not found:
            raise ValueError("License file missing for " + path)
        if path == "github.com/jchv/go-webview2":
            found.append(base / "webviewloader/sdk/LICENSE.txt")
        for item in found:
            items.append("---- " + path + "@" + mod["Version"] + "/" +
                         item.relative_to(base).as_posix() + "\n" + item.read_text("utf-8").strip())
    items.append("---- Go LICENSE\n" + (Path(go("env", "GOROOT").strip()) / "LICENSE").read_text("utf-8"))
    return ("\n\n".join(items) + "\n").encode()


def add(z, name, body, executable=False):
    info = ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    z.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=7)


def build(folder):
    folder.mkdir(parents=True, exist_ok=False)
    go("mod", "verify")
    deps = notice()
    files = []
    for target in ("windows", "linux"):
        stem = "Agent-Link-Host-" + VERSION + "-" + target.title() + "-x64"
        windows = target == "windows"
        stage = folder / stem
        stage.mkdir()
        name = "agentlink-host.exe" if windows else "agentlink-host"
        flags = ("build", "-p", "4", "-trimpath", "-buildvcs=false", "-mod=readonly")
        go(*flags, "-ldflags=-s -w", "-o", str(stage / name), ".", target=target)
        if windows:
            go(*flags, "-ldflags=-s -w -H=windowsgui", "-o", str(stage / "Agent Link Host.exe"),
               "./cmd/host-window", target=target)
        archive = folder / (stem + ".zip")
        with ZipFile(archive, "x") as z:
            for file in sorted(stage.iterdir()):
                add(z, stem + "/" + file.name, file.read_bytes(), True)
            if not windows:
                for path in ("agentlink-host.service", "Open-Host.sh"):
                    add(z, stem + "/" + path, (HERE / "host-sdk" / path).read_bytes(), path.endswith(".sh"))
            for path in SDK:
                add(z, stem + "/host-sdk/" + path, (HERE / "host-sdk" / path).read_bytes())
            add(z, stem + "/THIRD_PARTY.txt", deps)
            add(z, stem + "/README.md", (HERE / "HOST-NETWORK.md").read_bytes())
        with ZipFile(archive) as z:
            if z.testzip() is not None:
                raise ValueError("Archive verification failed")
        files.append(archive)
    sums = "".join(hashlib.sha256(f.read_bytes()).hexdigest() + "  " + f.name + "\n" for f in files)
    (folder / "SHA256SUMS").write_text(sums, encoding="ascii", newline="\n")
    print(sums, end="")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 build_host.py NEW_OUTPUT_DIRECTORY")
    build(Path(sys.argv[1]).absolute())
