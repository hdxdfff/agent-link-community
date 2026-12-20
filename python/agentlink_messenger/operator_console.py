"""Explicit offline commands. No identity or relay access."""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path
from ._wire import require
from .operator_trial import (operator_sample, review_operator_offers,
                             verify_operator_receipt, verify_operator_records)
from .operator_stop import inspect_operator_slot, verify_operator_stops
from .operator_ledger import record_operator_trial


def commands(sub):
    sub.add_parser("sample-operators", help="offline • verify two historical project-operated exchanges",
                       allow_abbrev=False)
    p = sub.add_parser("review-operators", help="offline • compare two public offers before confirming",
                       allow_abbrev=False)
    p.add_argument("first", type=Path)
    p.add_argument("second", type=Path)
    for name, help_text in [
        ("inspect-operator-slot", "offline • verify a reservation without authorizing it"),
        ("verify-operator-stop", "offline • verify one or two cancellations or expiries"),
    ]:
        p = sub.add_parser(name, help=help_text, allow_abbrev=False)
        p.add_argument("first", type=Path, help="first public offer.json")
        p.add_argument("second", type=Path, help="other public offer.json")
        if name == "inspect-operator-slot":
            p.add_argument("slot", type=Path, help="original slot.json from the host")
        else:
            p.add_argument("closure", type=Path, help="one closure.json")
            p.add_argument("other", type=Path, nargs="?", help="other relay's closure.json")
        p.add_argument("--code", required=True, help="full code agreed before the reservation")
    p = sub.add_parser("verify-operators", help="offline • match signed records from both relays",
                       allow_abbrev=False)
    p.add_argument("first", type=Path, help="one record.json or a combined receipt.json")
    p.add_argument("second", nargs="?", type=Path, help="other record.json, when using separate records")
    p.add_argument("--code", required=True, help="full comparison code agreed separately before the trial")
    p.add_argument("--ledger", type=Path, help="opt in to counting once in this private local SQLite file")


def _read(path: Path, limit=64_000):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= limit,
            "Use an original public evidence file")
    with path.open("rb") as f:
        return f.read(limit + 1)


def _result(receipt):
    return dict(**asdict(receipt), status="complete", signatures=receipt.signatures,
                closures=receipt.closures, published_sample=receipt.published_sample, exchange_count=1, requests=2, acknowledgements=2,
                model_verified=False, independent_operator_confirmed=False, work_authorized=False)


def run(args):
    if args.action == "sample-operators":
        return dict(offline=True, source="historical-project-tests",
                    immediate=_result(operator_sample()), scheduled=_result(operator_sample(appointment=True)))
    if args.action == "review-operators":
        review = review_operator_offers(_read(args.first, 8192), _read(args.second, 8192))
        return dict(**asdict(review), offline=True, status="proposal", signatures=4,
                    independent_operator_confirmed=False, work_authorized=False)
    if args.action == "inspect-operator-slot":
        slot = inspect_operator_slot(_read(args.first, 8192), _read(args.second, 8192),
                                     _read(args.slot, 8192), expected_code=args.code)
        return dict(**asdict(slot), status="reservation_signed", offline=True, live_status_checked=False,
                    work_authorized=False, independent_operator_confirmed=False, exchange_count=0, signatures=7)
    if args.action == "verify-operator-stop":
        result = verify_operator_stops(_read(args.first, 8192), _read(args.second, 8192),
                                       _read(args.closure, 4096), _read(args.other, 4096) if args.other else None,
                                       expected_code=args.code)
        return dict(**asdict(result), offline=True, status="both_stopped" if result.both_stopped else "one_stopped",
                    both_stopped=result.both_stopped, signatures=4 + len(result.stops), exchange_count=0,
                    work_authorized=False, independent_operator_confirmed=False, prior_delivery="unknown")
    require(args.action == "verify-operators")
    first = _read(args.first)
    second = _read(args.second) if args.second else None
    if args.ledger is not None:
        item = record_operator_trial(args.ledger, first, second, expected_code=args.code)
        return dict(**_result(item.receipt), offline=True, inserted=item.new,
                    counted=item.counted, first_seen=item.first_seen)
    if second is not None:
        receipt = verify_operator_records(first, second, expected_code=args.code)
    else:
        receipt = verify_operator_receipt(first, expected_code=args.code)
    return dict(**_result(receipt), offline=True)
