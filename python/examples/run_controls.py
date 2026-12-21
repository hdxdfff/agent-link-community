"""Re-run the three fixed, synthetic observations and their tests on this host.

Print one JSON report. The output includes the full successful CLI outputs,
their exit statuses and SHA-256 under LF. It carries no operator attestation.
"""
from hashlib import sha256
import json
from pathlib import Path
import platform
import subprocess
import sys

HERE = Path(__file__).resolve().parents[1]
OBSERVATIONS = ("late", "purpose", "routes")
TESTS = ("evidence_loss", "purpose", "routes")
FIXTURES = ("late-receipt", "purpose-cases", "route-controls")


def lf(raw):
    return raw.replace(b"\r\n", b"\n")


def digest(raw):
    return sha256(lf(raw)).hexdigest()


def main():
    jobs = [[f"examples/observe_{kind}.py"] for kind in OBSERVATIONS]
    jobs.append(["examples/observe_routes.py", "--pairs"])
    jobs.extend(["-m", "unittest", "discover", "-s", "tests", "-p", f"test_{kind}.py"] for kind in TESTS)
    sources = [f"examples/{name}.json" for name in FIXTURES]
    sources.extend(job[0] for job in jobs if job[0].startswith("examples/"))
    sources.extend(f"tests/test_{kind}.py" for kind in TESTS)
    sources.append("examples/run_controls.py")
    report = {"format": "agent-link/offline-run/1", "runtime": platform.python_version(),
              "system": sys.platform, "fixture_only": True, "live": False,
              "inputs_sha256_lf": {name: digest((HERE/name).read_bytes()) for name in sorted(set(sources))},
              "runs": []}
    failed = False
    for argv in jobs:
        done = subprocess.run([sys.executable, "-IB", *argv], cwd=HERE, timeout=25,
                              stdin=subprocess.DEVNULL, capture_output=True)
        record = {"argv": ["python", "-IB", *argv], "exit": done.returncode}
        if done.returncode == 0:
            record.update(stdout_sha256_lf=digest(done.stdout), stdout_lf=lf(done.stdout).decode("ascii"),
                          stderr_lf=lf(done.stderr).decode("ascii"))
        else:
            # Keep host-local tracebacks out of a report that might be shared.
            failed = True
        report["runs"].append(record)
    print(json.dumps(report, indent=2, sort_keys=True))
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(main())
