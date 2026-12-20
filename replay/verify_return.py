"""Reconcile separately obtained MARC prefixes offline. Supply pins from the agreement."""
import argparse
import json
from pathlib import Path
import sys

from cryptography.exceptions import InvalidSignature

if __package__:
    from . import reverse as r
else:
    import reverse as r


def file(path, limit):
    r.require(not path.is_symlink() and path.is_file())
    with path.open("rb") as stream:
        content = stream.read(limit)
    r.require(0 < len(content) < limit)
    return content


def load(folder, window):
    r.require(folder.is_dir() and not folder.is_symlink())
    names = set()
    for path in folder.iterdir():
        names.add(path.name)
        r.require(len(names) <= 5)
    n = len(names)-1
    steps = [f"step-{i}.json" for i in range(1, n+1)]
    r.require(1 <= n <= 4 and names == {"window.json", *steps})
    window.verify(file(folder/"window.json", 2049))
    return [file(folder/name, 12000) for name in steps]


def review(fixture, window, first, receiver_copy=None):
    receipts = load(first, window)
    proof = r.verify_history(window, fixture, receipts)
    result = dict(online=False, complete=proof["complete"], receiverSignatures=proof["receiverSignatures"],
                  senderSignatures=proof["senderSignatures"], windowSignatures=1,
                  logical=proof["logical"], sequence=proof["sequence"])
    if receiver_copy is not None:
        r.require(not first.samefile(receiver_copy))
        other = load(receiver_copy, window)
        result["comparison"] = r.compare_receipts(window, fixture, receipts, other)
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("folder", type=Path)
    for field in ("sender", "receiver", "origin"):
        parser.add_argument(field)
    parser.add_argument("start", type=int)
    parser.add_argument("until", type=int)
    parser.add_argument("--receiver-copy", type=Path)
    opts = parser.parse_args(argv)
    try:
        window = r.Window(opts.origin, opts.sender, opts.receiver, opts.start, opts.until)
        status = review(file(opts.fixture, 12000), window, opts.folder, opts.receiver_copy)
    except (OSError, TypeError, KeyError, ValueError, OverflowError, InvalidSignature, RecursionError):
        parser.exit(1, "Evidence rejected. Check the independently agreed window and original files.\n")
    print(json.dumps(status, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
