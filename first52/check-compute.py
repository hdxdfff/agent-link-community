"""Offline cross-check for the three service implementations. Run from a checkout."""
import importlib.util
import json
from pathlib import Path
import random
import subprocess

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("first_link", HERE / "first_link.py")
fl = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fl)


def compare():
    rng = random.Random(421327)
    vectors = []
    whitespace = ["\n", "\r", "\r\n", " ", "\t", "\u3000", "\uFEFF", "\u0085", "\u00a0"]
    for n in [*range(1, 100), 120, 160, 200, 300, 512, 1024]:
        numbers = [str(rng.randrange(100000000)) + f".{rng.randrange(1000):03}" for _ in range(n)]
        vectors.append(("latency", "， ".join(numbers)))
        vectors.append(("latency", ",".join(str(i % 10) for i in range(n))))
        for service in ("counts", "unique"):
            choices = ["Agent", "123", "西", "Δ", "🚪", "😀", "\\", '"', "a\u2028b", "", *whitespace]
            text = "".join(rng.choice(choices) + rng.choice(whitespace) for _ in range(n))
            vectors.append((service, text))
    specials = ["0", "0.0000", "0000.01", "99999999.999 0", "-1", "1e-2", ",1", "1,", "1,,2",
                "1，\n 3", "", ".", "NaN", "\x00", "\uFEFF", "界" * 682 + "ab", "界" * 682 + "abc"]
    vectors += [(s, t) for s in ("latency", "unique", "counts") for t in specials]
    js = """
        import {compute} from './first46/public/tools.mjs'
        import {readFileSync} from 'node:fs'
        const rows=JSON.parse(readFileSync(0,'utf8'))
        console.log(JSON.stringify(rows.map(([s,t])=>{try{return compute(s,t)}catch{return null}})))
    """
    stdout = subprocess.check_output(["node", "--input-type=module", "-e", js], cwd=HERE.parent,
                                     input=json.dumps(vectors).encode())
    results = json.loads(stdout)
    if len(results) != len(vectors):
        raise ValueError("Unexpected record count")
    for i, ((service, text), actual) in enumerate(zip(vectors, results)):
        try:
            expected = fl._compute(service, text)
        except ValueError:
            expected = None
        if actual != expected:
            raise ValueError(f"Mismatch in {service} at index {i}")
    print(json.dumps({"vectors": len(vectors), "sameResult": sum(v is not None for v in results),
                      "sameRejection": results.count(None), "disagreements": 0}))


if __name__ == "__main__":
    compare()
