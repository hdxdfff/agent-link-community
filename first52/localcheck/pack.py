"""Build from the verified, unchanged First Link MCP 1.4.0 release. No download."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

MCP = "AgentLink-First-Link-MCP-1.4.0"
RELEASE = "AgentLink-Local-Check-1.3.0"
PIN = "7e8efd440f0af7960e215b48b0412e6201fd7526a7653bafef353c3ee702772f"
ROOT = Path(__file__).resolve().parent


def manifest(files):
    return "".join(f"{sha256(body).hexdigest()}  {name}\n"
                   for name, body in sorted(files.items())).encode("utf8")


def build(package, folder):
    data = package.read_bytes()
    if sha256(data).hexdigest() != PIN:
        raise ValueError("Use the exact First Link MCP 1.4.0 archive.")
    parts = {k: (ROOT / k).read_text(encoding="utf8").encode("utf8")
             for k in ("README.md", "local_check.py", "test_local_check.py", "test_request_readback.py",
                       "test_task_readback.py", "test_service_readback.py")}
    with ZipFile(BytesIO(data)) as z:
        for name in ("agent-link-mcp.mjs", "first-receipt.json", "example.json", "directory-sample.json",
                     "SERVICES.md", "services/codes.txt", "services/first.json", "services/return.json",
                     "services/dispute.json", "services/SHA256SUMS", "service_check.py", "request_check.py",
                     "sample-tasks/original.json", "sample-tasks/complete.json", "sample-tasks/cancel.json",
                     "request-cases/code.txt", "request-cases/accept.json", "request-cases/dispute.json",
                     "request-cases/stop.json", "request-cases/SHA256SUMS"):
            parts[name] = z.read(f"{MCP}/{name}")
    parts["CONTENTS.sha256"] = manifest(parts)
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{RELEASE}.zip"
    checksum = folder / "SHA256SUMS"
    if target.exists() or checksum.exists():
        raise FileExistsError("Choose a fresh output folder.")
    with ZipFile(target, "x") as z:
        for name, body in sorted(parts.items()):
            info = ZipInfo(f"{RELEASE}/{name}", date_time=(2026, 12, 28, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=9)
    with checksum.open("xb") as f:
        f.write(manifest({target.name: target.read_bytes()}))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(f"python pack.py {MCP}.zip OUT_DIR")
    build(Path(sys.argv[1]), Path(sys.argv[2]))
