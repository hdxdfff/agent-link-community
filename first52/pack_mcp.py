"""Reproducible MCP ZIP, offline Python reader and synthetic fixtures."""
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parent
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
name = "AgentLink-First-Link-MCP-1.4.0"


def manifest(parts):
    return "".join(sha256(v).hexdigest() + "  " + k + "\n" for k, v in sorted(parts.items()))


def text(path):
    return path.read_text(encoding="utf-8").encode("utf-8")


data = {n: text(root / n) for n in ("MCP.md", "example.json", "directory-sample.json")}
data["TASKS.md"] = text(root / "TASKS.md")
beacon = root.parent / "beacon"
known = {
    "task-issuer.json": "90ae374b3becfe36b3dfc893a8b78b9e826a029b3dd4ce569f3c1db0384b97c8",
    "sample-tasks/complete.json": "0afb0b92987ebd2404b03fbb1edf9a96453eaf094d67c5b9cfeb9261691cb7a9",
    "sample-tasks/cancel.json": "3e9d41637b06391e0210c591bbd1a3966978e024d835b433f29b9961dbf4e7e8",
    "sample-tasks/original.json": "93fda72992b0b93849751deb6763aefd686f6f2adfdd71f6341ba2affd8d1e1a",
}
for item, expected_hash in known.items():
    data[item] = text(beacon / item)
    if sha256(data[item]).hexdigest() != expected_hash:
        raise ValueError("Use the pinned Beacon 1.1.0 issuer and signed sample.")
for item in ("task_check.py", "verify.py", "test_task_check.py"):
    data[item] = text(beacon / item)
for item in ("REQUEST.md", "request_check.py", "test_request_check.py",
             "SERVICES.md", "service_check.py", "test_service_check.py"):
    data[item] = text(root / item)
services = root / "services"
checks = text(services / "SHA256SUMS")
if sha256(checks).hexdigest() != "7145386f846d46d2019357f2b16e3975d5bc570bd483abacbe38ab98c417bca0":
    raise ValueError("Unexpected service sample manifest")
data["services/SHA256SUMS"] = checks
for line in checks.decode("ascii").splitlines():
    expected_hash, item = line.split("  ")
    body = text(services / item)
    if sha256(body).hexdigest() != expected_hash:
        raise ValueError("Unexpected service sample")
    data["services/" + item] = body
fixtures = root / "request-cases"
entries = text(fixtures / "SHA256SUMS")
wanted = {"stop.json", "accept.json", "dispute.json", "code.txt"}
if entries.decode().splitlines() != sorted(
    (sha256(text(fixtures / n)).hexdigest() + "  " + n for n in wanted),
    key=lambda row: row.split("  ")[1],
):
    raise ValueError("Unexpected desktop sample set")
data["request-cases/SHA256SUMS"] = entries
for item in wanted:
    data["request-cases/" + item] = text(fixtures / item)
sample = json.loads(data["example.json"])
data["first-receipt.json"] = (json.dumps(sample["input"]["proof"], ensure_ascii=False, separators=(",", ":")) + "\n").encode()
samples = root.parent / "pilot/reconcile/cases"
expected = {k: v for v, k in (line.split() for line in (samples / "SHA256SUMS").read_text().splitlines())}
for case in ("stop", "recover"):
    for kind in ("record", "closure"):
        key = f"{case}-{kind}.json"
        body = (samples / key).read_bytes()
        if sha256(body).hexdigest() != expected[key]:
            raise ValueError("The published test vector changed")
        data["cases/" + key] = body
data["agent-link-mcp.mjs"] = subprocess.check_output(
    ["node", "-e", """const esbuild=require('esbuild')
    if(esbuild.version!=='0.28.2')throw Error('requires esbuild 0.28.2')
    const build=esbuild.buildSync({entryPoints:['first52/agent-link-mcp.mjs'],
      bundle:true,write:false,format:'esm',target:'node22',platform:'node',
      legalComments:'inline',define:{AGENT_LINK_MCP_BUILD:'true'}})
    process.stdout.write(build.outputFiles[0].contents)"""],
    cwd=root.parent,
)
data["CONTENTS.sha256"] = manifest(data).encode()
archive = out / (name + ".zip")
with ZipFile(archive, "x") as z:
    for file, body in sorted(data.items()):
        info = ZipInfo(name + "/" + file, date_time=(2026, 12, 28, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=9)
with (out / "SHA256SUMS").open("x", encoding="utf-8", newline="\n") as out_file:
    out_file.write(manifest({archive.name: archive.read_bytes()}))
