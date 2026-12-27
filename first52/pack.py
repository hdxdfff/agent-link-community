"""Build from a checkout with Node.js 22+ and esbuild 0.28.2 available."""
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parent
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
name = "AgentLink-First-Link-1.4.0"
data = {n: (root / n).read_bytes() for n in ("README.md", "first_link.py", "example.json")}
exchange = json.loads(data["example.json"])["input"]["proof"]
data["first-receipt.example.json"] = (json.dumps(exchange, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
data["first-link.mjs"] = subprocess.check_output(
    ["node", "-e", """process.stdout.write(require('esbuild').buildSync({
     entryPoints:['first52/first-link.mjs'],bundle:true,write:false,format:'esm',target:'node22',
     platform:'node',legalComments:'inline'}).outputFiles[0].contents)"""],
    cwd=root.parent,
)
sums = lambda parts: "".join(sha256(v).hexdigest() + "  " + k + "\n" for k, v in sorted(parts.items()))
archive = out / (name + ".zip")
data["CONTENTS.sha256"] = sums(data).encode()
with ZipFile(archive, "x") as z:
    for file, body in sorted(data.items()):
        info = ZipInfo(name + "/" + file, date_time=(2026, 12, 27, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=9)
with (out / "SHA256SUMS").open("x", encoding="utf-8", newline="\n") as out_file:
    out_file.write(sums({archive.name: archive.read_bytes()}))
