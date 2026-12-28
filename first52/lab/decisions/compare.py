"""Cross-read the three public synthetic fixtures. No network and no third-party program."""
from collections import Counter
from hashlib import sha256
from io import BytesIO
from itertools import combinations
import json
from pathlib import Path
import platform
import subprocess as sp
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
PY = [sys.executable, "-IB"]
LABELS = {"S": "stop", "A": "accept", "D": "dispute"}
OBSERVED = {"S": "provider_saw_stop", "A": "caller_accepted", "D": "caller_disputed"}
ARCHIVES = {"1.3.0": "b4bf5dd32da914ccc5ed2dded42aac41ae01b868414f7762a8eadadb502604a8",
            "1.4.0": "7e8efd440f0af7960e215b48b0412e6201fd7526a7653bafef353c3ee702772f"}
REFERENCES = {"service", "job", "claim", "answer", "stop"}


def check(x, label="unexpected comparison"):
    if not x:
        raise ValueError(label)


def sha(b):
    return sha256(b).hexdigest()


def encode(obj):
    return json.dumps(obj, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode("ascii")


def arrangements():
    yield from LABELS
    for a in LABELS:
        for b in LABELS:
            yield a+b


def stage(d):
    # Test data only. Its dispatcher pins every file, including the comparison code.
    source = ROOT / "request-cases"
    if not source.is_dir():
        source = ROOT.parents[1] / "request-cases"
    inputs = {"code.txt", "accept.json", "dispute.json", "stop.json"}
    manifest = (source / "SHA256SUMS").read_bytes().replace(b"\r\n", b"\n")
    check(sha(manifest) == "52740ec5cd3d5e905b7962b143a37346d00799cdf401916b6329dfd6f39e0779")
    files = {name: (source / name).read_bytes().replace(b"\r\n", b"\n") for name in inputs}
    check("".join(sha(files[k]) + "  " + k + "\n" for k in sorted(inputs)).encode() == manifest)
    for name, data in files.items():
        (d/name).write_bytes(data)
    stop = json.loads(files["stop.json"])
    sig = stop["noticed"]["sig"]
    stop["noticed"]["sig"] = ("A" if sig[0] != "A" else "B") + sig[1:]
    (d/"changed.json").write_bytes(encode(stop))
    code = files["code.txt"].decode("ascii").strip()
    wrong = ("1" if code[0] == "0" else "0") + code[1:]
    (d/"wrong.txt").write_bytes((wrong+"\n").encode())
    return code, wrong


def reference_case(d, key):
    # Independent interpretation of just the public fixture. Both readers must
    # have verified the original signatures before we score this data.
    payloads = {}
    signed_call = None
    terminals = {}
    for tag in key:
        doc = json.loads((d/(LABELS[tag]+".json")).read_bytes())
        for role, msg in doc.items():
            if role == "format":
                continue
            p = msg["p"]
            ref = sha(b"AgentLink/Federation/3.7\n" + encode(p))
            payloads[ref] = p
            if role == "call":
                signed_call = ref
            if role in ("noticed", "confirm"):
                terminals[ref] = tag
    check(len({p["at"] for p in payloads.values()}) == 1)
    refs = sorted(payloads)
    index = {"profile": "agent-link.references.v1", "signed_call_ref": signed_call, "signed_payload_refs": refs}
    return sha(encode(index)), payloads, terminals


def orders(payloads, terminals):
    # Edges are actual signed references, never the order in which files arrive.
    deps = {r: {p[k] for k in REFERENCES & p.keys() if p[k] in payloads}
            for r,p in payloads.items()}
    counts = Counter()

    def visit(seen, first):
        if len(seen) == len(deps):
            counts[first] += 1
            return
        for ref in set(deps)-seen:
            if deps[ref] <= seen:
                visit(seen | {ref}, first or terminals.get(ref))

    visit(set(), None)
    return dict(sorted(counts.items()))


def expected(d, key):
    digest, payloads, terminals = reference_case(d, key)
    unique = set(key)
    both = len(unique) == 2
    report = dict(scope="desktop-request", state="review_required" if both else "verified", verified=not both,
                  signaturesVerified=True, signatures=len(payloads), codeMatched=True,
                  distinctRecords=len(unique), outcome="conflict" if both else OBSERVED[key[0]],
                  historyOnly=True, authorization="none", inferenceChecked=False,
                  executionStopped=None, costStopped=None)
    side = {k:v for k,v in report.items() if k != "scope"}
    side.update(profile="agent-link.references.v1", referenceViewSha256=digest,
                signedCallIncluded=bool(unique-{"S"}), observations=sorted(OBSERVED[t] for t in unique),
                terminalOrder=None, independentOperators=None)
    return report, side


def bundled(path, d):
    with path.open("rb") as f:
        content = f.read(100001)
    ver, = [v for v,h in ARCHIVES.items() if sha(content) == h]
    target = d/ver
    target.mkdir()
    with ZipFile(BytesIO(content)) as z:
        for name in ["request_check.py", "agent-link-mcp.mjs"]:
            (target/name).write_bytes(z.read(f"AgentLink-First-Link-MCP-{ver}/{name}"))
    return ver, ([*PY,str(target/"request_check.py")],["node",str(target/"agent-link-mcp.mjs"),"check","request"])


def run(d, cmd, args, verdict):
    p = sp.run(cmd+args, cwd=d, stdin=sp.DEVNULL, timeout=15, capture_output=True)
    if verdict is None:
        check(p.returncode==1 and not p.stdout and p.stderr, "invalid record produced an index")
        return None
    check(p.returncode==0 and not p.stderr, "reader did not verify")
    check(encode(json.loads(p.stdout)) == encode(verdict), "wrong decision, order, or digest")
    return p.stdout


def compare_readers(d, cmds, legacy):
    code, wrong = stage(d)
    reports = {}
    for cmd in cmds:
        outputs = {}
        for k in arrangements():
            args = [code if legacy else "code.txt"]+[LABELS[t]+".json" for t in k]
            old, side = expected(d,k)
            outputs[k] = run(d,cmd,args,old if legacy else side)
            reports[k] = side["referenceViewSha256"]
        for mismatch,files in [(True, ["accept"]), (True, ["stop", "accept"]), (False, ["changed"]),
                               (False, ["changed", "accept"]), (False, ["accept", "changed"])]:
            anchor = (wrong if mismatch else code) if legacy else ("wrong.txt" if mismatch else "code.txt")
            run(d,cmd,[anchor]+[n+".json" for n in files],None)
        equal = {(a,b) for a,b in combinations(outputs,2) if outputs[a]==outputs[b]}
        preserve = {(a,b) for a,b in combinations(outputs,2) if set(a)==set(b)}
        merged = {(a,b) for a,b in combinations(outputs,2) if {frozenset(a),frozenset(b)}==
                  {frozenset("AS"),frozenset("DS")}}
        check(len(preserve)==6 and len(merged)==4 and equal==(preserve | merged if legacy else preserve))
    return reports


def exercise(d, archives):
    cmds = ([*PY,str(ROOT/"receipt_index.py")],["node",str(ROOT/"receipt_index.mjs")])
    hashes = compare_readers(d,cmds,False)
    versions = {}
    for path in archives:
        version, originals = bundled(path, d)
        check(compare_readers(d,originals,True)==hashes)
        versions[version] = dict(checks=34, equivalentPairsKept=6, distinctPairsCombined=4)
    possibilities = {key:orders(*reference_case(d,key)[1:]) for key in ("SA","SD","AD")}
    check(possibilities == {"SA":{"S":5,"A":4}, "SD":{"S":5,"D":4}, "AD":{"A":1,"D":1}})
    check(len(set(hashes.values())) == 6)
    return dict(os=platform.system(), python=platform.python_version(),
                node=sp.check_output(["node","--version"],text=True).strip(),
                checks=34, equivalentPairsKept=6, distinctPairsCombined=0,
                pairsPerReader=66, legacy=versions, firstTerminalByDependencyOrder=possibilities,
                terminalOrder=None, referenceViews=hashes, authorization="none")


if __name__ == "__main__":
    try:
        with TemporaryDirectory(prefix="request-comparison-") as directory:
            result=exercise(Path(directory),[Path(a) for a in sys.argv[1:]])
            print(json.dumps(result,sort_keys=True,indent=2))
    except Exception:
        sys.exit("No comparison. Check the test folder, dependencies and original optional MCP archives.")
