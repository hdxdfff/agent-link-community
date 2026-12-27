"""Read the frozen data, vary one field at a time and compare both readers."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("local_cases", root / "test_records.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
reader = module.reader
cases = list(module.vectors())
node = """
import {classify} from './read.mjs'
let source=''
for await(const chunk of process.stdin)source+=chunk.toString('ascii')
const verdicts=JSON.parse(source).map(args=>{
 try{return classify(...args)}catch{return null}
})
console.log(JSON.stringify(verdicts))
"""
rows = subprocess.run(["node", "--input-type=module", "-e", node], cwd=root, timeout=60,
                      input=reader.compact([a for a, _ in cases]), capture_output=True,
                      encoding="ascii", check=True)
js = json.loads(rows.stdout)
reader.need(len(js) == len(cases))
answers = []
for i, (args, status) in enumerate(cases):
    try:
        value = reader.classify(*args)
    except (module.InvalidSignature, ValueError, TypeError, KeyError):
        value = None
    if (value and value["status"]) != status or reader.compact(value, True) != reader.compact(js[i], True):
        raise ValueError(f"Disagreement at case {i}")
    answers.append(value)

print(reader.compact(dict(cases=len(cases), valid=sum(v is not None for v in answers),
                          refused=answers.count(None), mismatched=0,
                          digest=hashlib.sha256(reader.compact(answers, True).encode("ascii")).hexdigest())))
