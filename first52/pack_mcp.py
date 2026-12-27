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
name = "AgentLink-First-Link-MCP-1.2.0"


def manifest(parts):
    return "".join(sha256(v).hexdigest() + "  " + k + "\n" for k, v in sorted(parts.items()))


def text(path):
    return path.read_text(encoding="utf-8").encode("utf-8")


data = {n: text(root / n) for n in ("MCP.md", "example.json", "directory-sample.json")}
for item in ("REQUEST.md", "request_check.py", "test_request_check.py"):
    data[item] = text(root / item)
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
        info = ZipInfo(name + "/" + file, date_time=(2026, 12, 27, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=9)
with (out / "SHA256SUMS").open("x", encoding="utf-8", newline="\n") as out_file:
    out_file.write(manifest({archive.name: archive.read_bytes()}))
