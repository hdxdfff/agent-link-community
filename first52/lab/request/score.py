"""Compare an untrusted capture with the fixed request-lab/1 expectations."""
from hashlib import sha256
import json
from pathlib import Path
import sys

ARCHIVE = "b4bf5dd32da914ccc5ed2dded42aac41ae01b868414f7762a8eadadb502604a8"
INPUTS = "9e4bbb19151a67d854d7be476db04ace305db5f7db624f5ae4f41e2fdcd54189"
CAPTURE = "a6dc8e04e44a329969378edab361751575119141a7145673bf5c1e376342aa22"

# The rows are written out on purpose. Neither implementation supplies the oracle.
EXPECTED = {
    "accept": ("caller_accepted", 5),
    "dispute": ("caller_disputed", 5),
    "stop": ("provider_saw_stop", 3),
    "accept+accept": ("caller_accepted", 5),
    "dispute+dispute": ("caller_disputed", 5),
    "stop+stop": ("provider_saw_stop", 3),
    "accept+dispute": ("conflict", 6),
    "dispute+accept": ("conflict", 6),
    "accept+stop": ("conflict", 7),
    "stop+accept": ("conflict", 7),
    "dispute+stop": ("conflict", 7),
    "stop+dispute": ("conflict", 7),
    "wrong-anchor": None,
    "wrong-pair-anchor": None,
    "changed": None,
    "changed+accept": None,
    "accept+changed": None,
}
ERRORS = {
    "node": "Stopped. Check the selected mode, protected folder, record and independent code. See the MCP guide.",
    "python": "No verdict. Use request_check.py ORIGINAL_CODE RECEIPT [SECOND_RECEIPT].",
}


def require(ok):
    if not ok:
        raise ValueError("unexpected capture")


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def parse(text):
    return json.loads(text, object_pairs_hook=unique)


def canonical(data):
    return json.dumps(data, allow_nan=False, sort_keys=True, separators=(",", ":"))


def check(name, reader, row, windows):
    require(type(row) is dict and row.keys() == {"exit", "stdout", "stderr"})
    require(type(row["exit"]) is int)
    end = "\r\n" if reader == "python" and windows else "\n"
    answer = EXPECTED[name]
    if answer is None:
        require(row == dict(exit=1, stdout="", stderr=ERRORS[reader] + end))
        return
    require(row["exit"] == 0 and row["stderr"] == "")
    line = row["stdout"]
    require(type(line) is str and line.endswith(end) and len(line.splitlines()) == 1)
    outcome, count = answer
    single = outcome != "conflict"
    wanted = dict(scope="desktop-request", state="verified" if single else "review_required",
                  verified=single, signaturesVerified=True, signatures=count, codeMatched=True,
                  distinctRecords=1 if single else 2, outcome=outcome, historyOnly=True,
                  authorization="none", inferenceChecked=False, executionStopped=None,
                  costStopped=None)
    # JSON comparison distinguishes a boolean from 0 or 1.
    require(canonical(parse(line)) == canonical(wanted))


def assess(data):
    require(type(data) is dict and data.keys() == {
        "format", "zip", "inputs", "capture", "environment", "results"})
    require(data["format"] == "AgentLink/request-lab/1" and data["zip"] == ARCHIVE)
    require(canonical(data["capture"]) == canonical(dict(bytes=4636, sha256=CAPTURE)))
    inputs = Path(__file__).with_name("inputs.json").read_bytes()
    require(sha256(inputs).hexdigest() == INPUTS)
    require(canonical(data["inputs"]) == canonical(parse(inputs.decode("utf-8"))))
    env = data["environment"]
    require(type(env) is dict and env.keys() == {"os", "arch", "python", "node", "cryptography"})
    require(all(type(x) is str and 0 < len(x) < 128 for x in env.values()))
    results = data["results"]
    require(type(results) is dict and results.keys() == EXPECTED.keys())
    failures = []
    for name in EXPECTED:
        rows = results[name]
        require(type(rows) is dict and rows.keys() == ERRORS.keys())
        for reader in ERRORS:
            try:
                check(name, reader, rows[reader], env["os"] == "Windows")
            except (TypeError, ValueError, RecursionError):
                failures.append(name + "/" + reader)
    return failures


def main(args):
    if len(args) != 1:
        raise SystemExit("Usage: score.py REPORT.json")
    try:
        with Path(args[0]).open("rb") as f:
            raw = f.read(131073)
        require(len(raw) <= 131072)
        failures = assess(parse(raw.decode("utf-8")))
    except (OSError, TypeError, RecursionError, ValueError):
        print("No score. Check the capture and input manifest.", file=sys.stderr)
        return 2
    total = len(EXPECTED) * len(ERRORS)
    print(canonical(dict(claim="fixture-verdicts-only", report=sha256(raw).hexdigest(),
                         checks=total, passed=total - len(failures), failures=failures)))
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
