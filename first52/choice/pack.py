"""Build Agent Link Choice from this tag and a verified Agent Link SDK wheel.

python3 pack.py path/to/agentlink_messenger-5.30.0b1-py3-none-any.whl new-output-directory
Requires Node.js 22.12+ and esbuild 0.28.2. No upload or installation.
"""
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

NAME = "AgentLink-Choice-1.2.0"
WHEEL = "agentlink_messenger-5.30.0b1-py3-none-any.whl"
SDK_SHA = "03562587d4c4484002f86837676ede009096f485a0459f25466b4c6a0083623b"
ROOT = Path(__file__).resolve().parent


def manifest(parts):
    return "".join(sha256(v).hexdigest() + "  " + k + "\n" for k, v in sorted(parts.items()))


def pack(wheel, out):
    if not wheel.is_file() or wheel.is_symlink() or wheel.name != WHEEL or wheel.stat().st_size > 300000:
        raise ValueError("Pass the pinned Messenger SDK wheel")
    raw = wheel.read_bytes()
    if sha256(raw).hexdigest() != SDK_SHA:
        raise ValueError("Unexpected Messenger SDK digest")
    data = {WHEEL: raw}
    for path in ("PAIR.md","CONTACT.md","LOCAL.md","agent_link_pair.py","sample.mjs","receipt.json","receipt-zh.json"):
        data[path] = (ROOT/path).read_text(encoding="utf-8").encode("utf-8")
    data["agent-link-choice.mjs"] = subprocess.check_output(
        ["node", "-e", """const esbuild=require('esbuild')
        if(esbuild.version!=='0.28.2')throw Error('requires esbuild 0.28.2')
        const build=esbuild.buildSync({entryPoints:['first52/choice/agent-link-choice.mjs'],
          bundle:true,write:false,format:'esm',target:'node22',platform:'node',
          legalComments:'inline',define:{AGENT_LINK_MCP_BUILD:'true'}})
        process.stdout.write(build.outputFiles[0].contents)"""],
        cwd=ROOT.parent.parent,
    )
    data["CONTENTS.sha256"] = manifest(data).encode()
    out.mkdir(parents=True, exist_ok=False)
    archive = out/(NAME+".zip")
    with ZipFile(archive, "x") as bundle:
        for file, body in sorted(data.items()):
            info = ZipInfo(NAME + "/" + file, date_time=(2026, 12, 27, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            bundle.writestr(info, body, compress_type=ZIP_DEFLATED, compresslevel=9)
    with (out/"SHA256SUMS").open("x", encoding="utf-8", newline="\n") as f:
        f.write(manifest({archive.name: archive.read_bytes()}))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    pack(Path(sys.argv[1]),Path(sys.argv[2]).resolve())
