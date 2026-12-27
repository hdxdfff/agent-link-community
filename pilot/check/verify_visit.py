"""Read one LocalVisit/1 receipt offline, using the separately saved code."""
from __future__ import annotations

from pathlib import Path
from hashlib import sha256
import json
import stat
import sys

# Use the copy shipped in this kit, not an installed SDK or a module beside
# the evidence. Run with python -I to ignore user site and PYTHONPATH.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
try:
    from agentlink_messenger.operator_trial import verify_local_visit, review_local_visit
    from agentlink_messenger._wire import Rejected, load_exact_bytes, dumps, require
except ImportError:
    sys.exit("Use the complete kit with Python 3.10+ and PyNaCl 1.6.2 or later (1.x).")


def main(args):
    project = bool(args and args[0] == "--project")
    if project:
        args = args[1:]
    if len(args) != 1:
        sys.exit("python -I -B pilot/check/verify_visit.py [--project] RECEIPT.json < separate-code.txt")
    f = Path(args[0])
    try:
        s = f.lstat()
        if not stat.S_ISREG(s.st_mode) or not 0 < s.st_size <= 64_000:
            raise ValueError
        if sys.stdin.isatty():
            print("Enter the previously agreed 64-character code", file=sys.stderr)
        code = sys.stdin.readline(68).rstrip("\r\n")
        with f.open("rb") as h:
            blob = h.read(64_001)
        result = verify_local_visit(blob, expected_code=code)
        if project:
            pin = load_exact_bytes((Path(__file__).resolve().parents[1] / "hosted/project.json").read_bytes(), 512)
            require(sha256(dumps(pin)).hexdigest() == "28316b5f4e6c96648522d7a26ab95a6dada2f056b57cc6c1cb552ca38699b6af")
            offers = load_exact_bytes(blob, 64_000)["bundle"]["offers"]
            review = review_local_visit(*(dumps(o) for o in offers))
            host, guest = review.nodes
            require(review.code == code and review.host == 0 and host.name == "desk" and guest.name == "visitor")
            require((host.origin, host.relay_key, host.operator_key) == (pin["url"], pin["key"], pin["owner"]))
            require(host.wait_seconds == 3600 and result.active_until - result.active_from <= 180)
    except (Rejected, ValueError, OSError, RecursionError, TypeError, KeyError, OverflowError):
        sys.exit("No joint completion verified. Check the original code and both signed closures.")
    print(json.dumps(dict(protocol=result.protocol, signatures=result.signatures,
                          closures=result.closures, route="outbound-only-visitor",
                          publicRelays=result.public_relays, jointCompletion=True,
                          activeSeconds=result.active_until-result.active_from,
                          independentOperatorConfirmed=False, workAuthorized=False,
                          modelCalls=0, **({"projectService": True} if project else {})),
                     sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv[1:])
