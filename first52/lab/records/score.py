"""Score AL-R1 against frozen bytes. Standard library only. Runs no downloaded code."""
from base64 import b64decode,b64encode
from collections import Counter
from datetime import datetime
from hashlib import sha256
from io import BytesIO
from itertools import combinations, permutations
import json
from pathlib import Path
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
FIXED = {
    "CONTRACT.md": "6acce1c863b022ffb042405ba28f6e0fb355db3de2914be673cbd6c45b5b0a66",
    "sources.json": "ec79ff2e7d0c3b36eb660051af50c7e08fa62b077741d1866665a84bca27e359",
    "collect.py": "463b51d32003b9c7412bef340c28991bb5c587482d59b909b0cc0ebe3e672017",
}
MANIFESTS = {
    "ubuntu": "00411dc2fd6624ae1321f4282fc085511851b94c811ab8bef6a0116c698027bb",
    "windows": "c4892d69f944806078117fb122c599efe4ffede0fff841ff956c9d0982d6c16e",
}
FILES = {"A": "accept.json", "D": "dispute.json", "S": "stop.json", "X": "changed.json"}
OBSERVATION = {"S":"provider_saw_stop", "A":"caller_accepted", "D":"caller_disputed"}
NORMAL = "S A D SS SA SD AS AA AD DS DA DD".split()
REFUSE = "wrong-A wrong-SA X XA AX".split()
ERROR = {
    "node":"Stopped. Check the selected mode, protected folder, record and independent code. See the MCP guide.",
    "python":"No verdict. Use request_check.py ORIGINAL_CODE RECEIPT [SECOND_RECEIPT].",
    "IDX":"No index. Provide the saved code file and one or two matching original exports.",
}


def require(condition, reason="Unverified bytes or input mapping"):
    if not condition:
        raise ValueError(reason)


def unique(pairs):
    obj=dict(pairs)
    require(len(obj)==len(pairs))
    return obj


def load(b):
    return json.loads(b.decode("ascii"),object_pairs_hook=unique)


def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode("ascii")


def sha(b):
    return sha256(b).hexdigest()


def exact_file(path,hash_value,limit):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size<=limit)
    b=path.read_bytes()
    require(sha(b)==hash_value)
    return b


def pin(data,media):
    return {"bytes":len(data),"sha256":sha(data),"mediaType":media}


def checked_file(path,info,media):
    data=exact_file(path,info["sha256"],1_000_000)
    require(canonical(info)==canonical(pin(data,media)))
    return data


def decoded(field):
    raw=b64decode(field["base64"],validate=True)
    require(len(raw)<=8192)
    require(canonical(field)==canonical(dict(pin(raw,"application/octet-stream"),
                                             base64=b64encode(raw).decode("ascii"))))
    return raw


def inputs(folder):
    # Read only fixed members and validate the outer ZIP before opening it.
    manifest=load(exact_file(HERE/"sources.json",FIXED["sources.json"],10000))
    samples={}
    for label,release in manifest["releases"].items():
        data=checked_file(folder/release["filename"],
                          {k:release[k] for k in ("sha256","bytes","mediaType")},"application/zip")
        with ZipFile(BytesIO(data)) as z:
            for path,descriptor in release["members"].items():
                raw=z.read(Path(release["filename"]).stem+"/"+path)
                require(pin(raw,descriptor["mediaType"])==descriptor)
                if path.startswith("request-cases/"):
                    name=Path(path).name
                    require(samples.setdefault(name,raw)==raw)
    require(len(samples)==4)
    anchor=samples["code.txt"]
    wrong=(b"1" if anchor.startswith(b"0") else b"0")+anchor[1:]
    st=samples["stop.json"]
    token=load(st)["noticed"]["sig"].encode("ascii")
    require(st.count(token)==1)
    changed=st.replace(token,(b"B" if token.startswith(b"A") else b"A")+token[1:])
    controls={"changed.json":pin(changed,"application/json"),"wrong.txt":pin(wrong,"text/plain")}
    return {k:load(samples[v]) for k,v in FILES.items() if k!="X"},controls


def view(samples,case):
    # This computes identifiers over known, pinned fixtures. The six tested
    # programs are responsible for verifying signatures.
    statements={}
    ends={}
    call=None
    for tag in set(case):
        for role,part in samples[tag].items():
            if role=="format":
                continue
            payload=part["p"]
            identity=sha(b"AgentLink/Federation/3.7\n"+canonical(payload))
            statements[identity]=payload
            if role=="call":
                call=identity
            if role in {"confirm","noticed"}:
                ends[identity]=tag
    ids=sorted(statements)
    ref=dict(profile="agent-link.references.v1",signed_call_ref=call,signed_payload_refs=ids)
    return sha(canonical(ref)),statements,ends


def order_counts(samples):
    answer={}
    for pair in ("SA","SD","AD"):
        _,statements,ends=view(samples,pair)
        require(len({s["at"] for s in statements.values()})==1)
        references={"service","job","claim","answer","stop"}
        edges={(p[k],r) for r,p in statements.items() for k in references.intersection(p)
               if p[k] in statements}
        counts=Counter()
        for seq in permutations(statements):
            if all(seq.index(a)<seq.index(b) for a,b in edges):
                counts[next(ends[k] for k in seq if k in ends)]+=1
        answer[pair]=dict(counts)
    require(answer=={"SA":{"S":5,"A":4},"SD":{"S":5,"D":4},"AD":{"A":1,"D":1}})
    return answer


def outcome(case):
    return "conflict" if len(set(case))==2 else OBSERVATION[case[0]]


def expect(samples,case,index):
    digest,claims,_=view(samples,case)
    n=len(set(case))
    signatures=(3 if case[0]=="S" else 5) if n==1 else (7 if "S" in case else 6)
    require(len(claims)==signatures)
    answer=dict(state="review_required" if n==2 else "verified",verified=n==1,
                signaturesVerified=True,signatures=signatures,codeMatched=True,distinctRecords=n,
                outcome=outcome(case),historyOnly=True,authorization="none",inferenceChecked=False,
                executionStopped=None,costStopped=None)
    if index:
        answer.update(profile="agent-link.references.v1",referenceViewSha256=digest,
                      observations=sorted({OBSERVATION[t] for t in case}),
                      signedCallIncluded=set(case)!={"S"},terminalOrder=None,independentOperators=None)
    else:
        answer["scope"]="desktop-request"
    return answer


def argv(label,reader,case):
    index=label=="IDX"
    if reader=="node":
        a=["node","receipt_index.mjs"] if index else ["node","agent-link-mcp.mjs","check","request"]
    else:
        a=["python","-IB","receipt_index.py" if index else "request_check.py"]
    pin="wrong.txt" if case.startswith("wrong-") else "code.txt"
    return a+[pin if index else "@line1:"+pin]+[FILES[k] for k in case.removeprefix("wrong-")]


def decision(row,stdout,stderr,host,samples):
    key=row["case"]
    lang=row["reader"]
    index=row["release"]=="IDX"
    if row["status"]!="recorded" or type(row["exit"]) is not int:
        return "missing"
    end=b"\r\n" if host=="windows" and lang=="python" else b"\n"
    if key in REFUSE:
        refusal=ERROR["IDX" if index else lang].encode("ascii")+end
        return "pass" if row["exit"]==1 and stdout==b"" and stderr==refusal else "failed"
    if row["exit"]!=0 or stderr or not stdout.endswith(end) or len(stdout.splitlines())!=1:
        return "failed"
    try:
        return "pass" if canonical(load(stdout))==canonical(expect(samples,key,index)) else "failed"
    except (ValueError,TypeError,RecursionError):
        return "failed"


def compare_pairs(cases):
    counts=Counter()
    combined=[]
    for a,b in combinations(NORMAL,2):
        if a not in cases or b not in cases:
            counts["unscored"]+=1
            continue
        same=set(a)==set(b)
        if cases[a]==cases[b]:
            counts["equivalentTogether" if same else "distinctTogether"]+=1
            if not same:
                combined.append([a,b])
        else:
            counts["equivalentSplit" if same else "distinctSplit"]+=1
    require(sum(counts.values())==66)
    keys="equivalentTogether equivalentSplit distinctTogether distinctSplit unscored".split()
    return {**{k:counts[k] for k in keys},"combined":combined}


def score_host(host,samples,controls):
    root=HERE/"raw"/host
    manifest=load(exact_file(root/"manifest.json",MANIFESTS[host],4096))
    require(set(manifest)=={"processes.ndjson","provenance.json"})
    p=load(checked_file(root/"provenance.json",manifest["provenance.json"],"application/json"))
    raw=checked_file(root/"processes.ndjson",manifest["processes.ndjson"],"application/x-ndjson")
    require(p["schema"]=="AgentLink/lab-run/1" and p["priorOutcomesKnown"] is True and
            p["sharedOperator"] is True and p["execution"]=="offline")
    require(p["environment"]["os"]=={"windows":"Windows","ubuntu":"Linux"}[host])
    require(canonical(p["derivedInputs"])==canonical({k:controls for k in ("IDX","M13","M14")}))
    for k,name,mime in [("command","collect.py","text/x-python"),("sources","sources.json","application/json"),
                        ("contract","CONTRACT.md","text/markdown")]:
        b=exact_file(HERE/name,FIXED[name],20000)
        require(canonical(p[k])==canonical(pin(b,mime)))
    t0,t1=map(datetime.fromisoformat,(p["started"],p["ended"]))
    expected={(l,r,k) for l in ("IDX","M13","M14") for r in ("python","node") for k in NORMAL+REFUSE}
    rows={}
    for blob in raw.splitlines():
        row=load(blob)
        require(set(row)==set("case release reader argv started ended status exit stdout stderr".split()))
        key=(row["release"],row["reader"],row["case"])
        require(key in expected and key not in rows and row["argv"]==argv(*key))
        require(t0<=datetime.fromisoformat(row["started"])<=datetime.fromisoformat(row["ended"])<=t1)
        out,err=decoded(row["stdout"]),decoded(row["stderr"])
        rows[key]=(decision(row,out,err,host,samples),out)
    counts=Counter()
    details={}
    for l,r in sorted({k[:2] for k in expected}):
        outcomes={}
        valid={}
        for k in NORMAL+REFUSE:
            status,out=rows.get((l,r,k),("missing",None))
            outcomes[k]=status
            counts[status]+=1
            if status=="pass":
                if k in NORMAL:
                    valid[k]=out
                    counts["valid"]+=1
                else:
                    counts["refused"]+=1
        details[l+"-"+r]=dict(results=outcomes,rawPairs=compare_pairs(valid))
    totals={k:counts[k] for k in ("pass","failed","missing","valid","refused")}
    return dict(environment=p["environment"],captured=len(rows),scheduled=len(expected),counts=totals,
                reports=details,manifestSha256=MANIFESTS[host])


def score(folder):
    samples,controls=inputs(folder)
    runs={k:score_host(k,samples,controls) for k in MANIFESTS}
    test_counts={key:sum(r["counts"][key] for r in runs.values()) for key in
                 ("pass","valid","refused","missing","failed")}
    totals={}
    for label in ("M13","M14","IDX"):
        checks=[r["rawPairs"] for host in runs.values() for name,r in host["reports"].items()
                if name.startswith(label+"-")]
        totals[label]={k:sum(c[k] for c in checks) for k in
                       ("equivalentTogether","equivalentSplit","distinctTogether","distinctSplit","unscored")}
        require(len(checks)==4 and sum(totals[label].values())==264)
    baselines={
        "constantConflictMisses":[k for k in NORMAL if outcome(k)!="conflict"],
        "firstOnlyMisses":[k for k in NORMAL if outcome(k)!=outcome(k[0])],
        "alwaysAllowMisses":REFUSE,
    }
    return dict(contract="AL-R1",claim="behavior-on-public-fixtures",priorOutcomesKnown=True,
                rawRevision="9dab9e71b9f9d0d00eae00cf529b39ec935b4091",
                operatorCount=1,hosts=runs,scheduled=204,counts=test_counts,bytePairs=totals,
                negativeBaselines=baselines,ordersByFirstTerminal=order_counts(samples),
                eventOrder=None,independentCustody=None,externalAdmission=None,liveEffects=None)


def supports(report):
    if report["counts"]!=dict(valid=144,refused=60,**{"pass":204},missing=0,failed=0):
        return False
    for label,r in report["bytePairs"].items():
        merged=0 if label=="IDX" else 16
        if r!=dict(equivalentTogether=24,equivalentSplit=0,distinctTogether=merged,
                   distinctSplit=240-merged,unscored=0):
            return False
    for host in report["hosts"].values():
        for name,reader in host["reports"].items():
            indexes=name.startswith("IDX-")
            merged={frozenset(pair) for pair in reader["rawPairs"]["combined"]}
            expected=set() if indexes else {frozenset((a,b)) for a in ("SA","AS") for b in ("SD","DS")}
            if merged!=expected:
                return False
    return True


if __name__=="__main__":
    if len(sys.argv)!=2:
        sys.exit("Use python -IB score.py ARCHIVE_FOLDER")
    try:
        report=score(Path(sys.argv[1]))
    except Exception:
        sys.exit("No score. Check pinned archive, contract, collection and process bytes.")
    print(json.dumps(report,sort_keys=True,indent=2))
    sys.exit(0 if supports(report) else 1)
