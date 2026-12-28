"""Build the two small offline readers. Node 22+ and esbuild 0.28.2."""
from hashlib import sha256
from pathlib import Path
import subprocess as sp
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
FIRST = HERE.parents[1]
NAME = "AgentLink-Request-Index-1.0.0"


def read(path):
    return path.read_text("utf-8").encode("utf-8")


def build(dest):
    files = {n:read(HERE/n) for n in ("README.md","receipt_index.py","receipt_index.test.mjs",
                                      "compare.py","test_comparison.py")}
    files["request_check.py"] = read(FIRST/"request_check.py")
    base=FIRST/"request-cases"
    for name in ("code.txt","accept.json","dispute.json","stop.json","SHA256SUMS"):
        files["request-cases/"+name]=read(base/name)
    files["receipt_index.mjs"]=sp.check_output(["node","-e","""
const tool=require('esbuild')
if(tool.version!=='0.28.2')throw Error('Expected esbuild 0.28.2')
const build=tool.buildSync({entryPoints:['first52/lab/decisions/receipt_index.mjs'],
 bundle:true,write:false,platform:'node',target:'node22',format:'esm',legalComments:'inline',
 define:{AGENT_LINK_MCP_BUILD:'true'}})
process.stdout.write(build.outputFiles[0].contents)
"""],cwd=FIRST.parent)
    files["CONTENTS.sha256"]="".join(f"{sha256(v).hexdigest()}  {k}\n"
                                      for k,v in sorted(files.items())).encode()
    dest.mkdir(parents=True,exist_ok=True)
    archive = dest/(NAME+".zip")
    if (dest/"SHA256SUMS").exists() or archive.exists():
        raise FileExistsError("Choose a fresh destination.")
    with ZipFile(archive,"x") as z:
        for name,data in sorted(files.items()):
            meta=ZipInfo(f"{NAME}/{name}", date_time=(2026,12,28,0,0,0))
            meta.create_system=3
            meta.external_attr=0o100644<<16
            z.writestr(meta,data,compress_type=ZIP_DEFLATED,compresslevel=9)
    with (dest/"SHA256SUMS").open("xb") as f:
        f.write(f"{sha256(archive.read_bytes()).hexdigest()}  {archive.name}\n".encode())


if __name__=="__main__":
    if len(sys.argv)!=2:
        sys.exit("Use python pack.py NEW_FOLDER")
    build(Path(sys.argv[1]))
