"""Read one LocalVisit/1 receipt offline, using the separately saved code."""
from __future__ import annotations

from pathlib import Path
import json
import stat
import sys

# Use the copy shipped in this kit, not an installed SDK or a module beside
# the evidence. Run with python -I to ignore user site and PYTHONPATH.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
try:
    from agentlink_messenger.operator_trial import verify_local_visit
    from agentlink_messenger._wire import Rejected
except ImportError:
    sys.exit("Use the complete kit with Python 3.10+ and PyNaCl 1.6.2 or later (1.x).")


def main(args):
    if len(args) != 1:
        sys.exit("python -I -B pilot/check/verify_visit.py RECEIPT.json < separate-code.txt")
    f = Path(args[0])
    try:
        s = f.lstat()
        if not stat.S_ISREG(s.st_mode) or not 0 < s.st_size <= 64_000:
            raise ValueError
        if sys.stdin.isatty():
            print("Enter the previously agreed 64-character code", file=sys.stderr)
        code = sys.stdin.readline(68).rstrip("\r\n")
        with f.open("rb") as h:
            result = verify_local_visit(h.read(64_001), expected_code=code)
    except (Rejected, ValueError, OSError, RecursionError, TypeError, KeyError, OverflowError):
        sys.exit("No joint completion verified. Check the original code and both signed closures.")
    print(json.dumps(dict(protocol=result.protocol, signatures=result.signatures,
                          closures=result.closures, route="outbound-only-visitor",
                          publicRelays=result.public_relays, jointCompletion=True,
                          activeSeconds=result.active_until-result.active_from,
                          independentOperatorConfirmed=False, workAuthorized=False,
                          modelCalls=0), sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv[1:])
