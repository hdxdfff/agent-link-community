"""Collect exact process outputs, without a scorer. Only three pinned public sample ZIPs."""
from base64 import b64encode
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
SOURCES = "ec79ff2e7d0c3b36eb660051af50c7e08fa62b077741d1866665a84bca27e359"
FILES = dict(S="stop.json", A="accept.json", D="dispute.json", X="changed.json")
CASES = ("S", "A", "D", "SS", "SA", "SD", "AS", "AA", "AD", "DS", "DA", "DD",
         "wrong-A", "wrong-SA", "X", "XA", "AX")


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def sha(b):
    return sha256(b).hexdigest()


def pin(b, media):
    return dict(sha256=sha(b), bytes=len(b), mediaType=media)


def stream(data, media):
    return dict(**pin(data, media), base64=b64encode(data).decode("ascii"))


def check(condition):
    if not condition:
        raise ValueError("Unexpected source or unrecordable run")


def data_json(obj):
    return (json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=True, allow_nan=False)+"\n").encode("ascii")


def sources():
    raw = (ROOT/"sources.json").read_bytes()
    check(sha(raw)==SOURCES)
    return json.loads(raw)["releases"]


def stage(path, description, where):
    with path.open("rb") as f:
        archive = f.read(description["bytes"] + 1)
    check(len(archive)==description["bytes"] and sha(archive)==description["sha256"])
    with ZipFile(BytesIO(archive)) as z:
        for name,identity in description["members"].items():
            raw = z.read(path.stem+"/"+name)
            check(pin(raw,identity["mediaType"])==identity)
            p = where/Path(name).name
            check(not p.exists())
            p.write_bytes(raw)

    anchor = (where/"code.txt").read_bytes()
    check(re.fullmatch(rb"[0-9a-f]{64}\n",anchor))
    wrong = (b"1" if anchor[:1]==b"0" else b"0")+anchor[1:]
    (where/"wrong.txt").write_bytes(wrong)
    original = (where/"stop.json").read_bytes()
    sig = json.loads(original)["noticed"]["sig"].encode("ascii")
    check(original.count(sig)==1)
    altered = original.replace(sig,(b"B" if sig[:1]==b"A" else b"A")+sig[1:])
    (where/"changed.json").write_bytes(altered)
    controls = {"wrong.txt":pin(wrong,"text/plain"),"changed.json":pin(altered,"application/json")}
    return controls


def commands(label):
    if label=="IDX":
        return {"node":["node","receipt_index.mjs"], "python":["python","-IB","receipt_index.py"]}
    return {"node":["node","agent-link-mcp.mjs","check","request"],
            "python":["python","-IB","request_check.py"]}


def logical_argv(release, lang, case):
    wrong = case.startswith("wrong-")
    code_file = "wrong.txt" if wrong else "code.txt"
    anchor = code_file if release=="IDX" else "@line1:"+code_file
    files = [FILES[k] for k in case.removeprefix("wrong-")]
    return commands(release)[lang]+[anchor]+files


def snapshot(folder, dest):
    import cryptography
    check(not dest.exists())
    inputs=sources()
    bin_paths={"node":shutil.which("node"),"python":sys.executable}
    check(all(bin_paths.values()))
    env={k:os.environ[k] for k in ("PATH","SYSTEMROOT","WINDIR","TEMP","TMP","TMPDIR") if k in os.environ}
    node=subprocess.check_output([bin_paths["node"],"--version"],env=env,timeout=10,
                                 stdin=subprocess.DEVNULL).decode("ascii").strip()
    environment=dict(os=platform.system(),arch=platform.machine(),node=node,
                     python=platform.python_version(),cryptography=cryptography.__version__)
    provenance=dict(schema="AgentLink/lab-run/1", started=now(), environment=environment,
                    sources=pin((ROOT/"sources.json").read_bytes(),"application/json"),
                    contract=pin((ROOT/"CONTRACT.md").read_bytes(),"text/markdown"),
                    command=pin(Path(__file__).read_bytes(),"text/x-python"),
                    derivedInputs={},execution="offline",priorOutcomesKnown=True,sharedOperator=True)
    with TemporaryDirectory(prefix="request-lab-") as temp:
        home=Path(temp)
        # Finish verifying and preparing all inputs before the first observation.
        for label,item in inputs.items():
            d=home/label
            d.mkdir()
            provenance["derivedInputs"][label]=stage(folder/item["filename"],item,d)
        dest.mkdir()
        raw=dest/"processes.ndjson"
        with raw.open("xb") as fp:
            for label in inputs:
                d=home/label
                lines={key:(d/key).read_bytes().decode("ascii").strip() for key in ("code.txt","wrong.txt")}
                for case in CASES:
                    for lang in ("node","python"):
                        argv=logical_argv(label,lang,case)
                        actual=[bin_paths[lang]]+[lines[a[7:]] if a.startswith("@line1:") else a for a in argv[1:]]
                        result=dict(release=label,reader=lang,case=case,argv=argv,started=now())
                        try:
                            p=subprocess.run(actual,env=env,cwd=d,timeout=20,stdin=subprocess.DEVNULL,
                                             capture_output=True)
                            status,code,out,err="recorded",p.returncode,p.stdout,p.stderr
                        except subprocess.TimeoutExpired as exc:
                            status,code,out,err="timeout",None,exc.stdout or b"",exc.stderr or b""
                        except OSError:
                            status,code,out,err="spawn_failed",None,b"",b""
                        result.update(ended=now(),status=status,exit=code,
                                      stdout=stream(out,"application/octet-stream"),
                                      stderr=stream(err,"application/octet-stream"))
                        fp.write(json.dumps(result,separators=(",",":"),ensure_ascii=True).encode("ascii")+b"\n")
                        fp.flush()
    provenance["ended"]=now()
    (dest/"provenance.json").write_bytes(data_json(provenance))
    manifest={n:pin((dest/n).read_bytes(),m) for n,m in (("processes.ndjson","application/x-ndjson"),
                                                        ("provenance.json","application/json"))}
    (dest/"manifest.json").write_bytes(data_json(manifest))
    # No answer comparison at acquisition time.
    print(json.dumps(dict(captured=len(raw.read_bytes().splitlines()),manifest=sha((dest/"manifest.json").read_bytes()))))


if __name__=="__main__":
    if len(sys.argv)!=3:
        sys.exit("Use python -IB collect.py ARCHIVE_FOLDER NEW_RAW_FOLDER")
    snapshot(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve())
