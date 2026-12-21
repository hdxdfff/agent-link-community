"""Project a visible subset of a fixed, fictional policy exercise.

Standard library only. No network requests, SDK import, processing of real
records, permission grants or live side effects. This is not a policy engine.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path

CASES = Path(__file__).with_name("purpose-cases.json")
DIGEST = "2311941f890dc78340dee8d321de9b590a9770747dcb853e05cdf9a56b962998"


def load():
    raw = CASES.read_bytes().replace(b"\r\n", b"\n")
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Expected the published fictional cases")
    cases = json.loads(raw)
    prior = CASES.with_name("late-receipt.json").read_bytes().replace(b"\r\n", b"\n")
    if sha256(prior).hexdigest() != cases["source_sha256"]:
        raise ValueError("Original example differs")
    original = json.loads(prior)["events"]
    if (original[7] != dict(seq=8, event="sender_revocation_observed", revision=2) or
            original[9] != dict(seq=10, event="released_value_still_in_memory", task="B")):
        raise ValueError("Missing original observations")
    events = {row["id"]: row for row in cases["events"]}
    return {name: [events[key].copy() for key in keys] for name, keys in cases["scenarios"].items()}


def covers(order, use, source):
    """This exact operation, actor, input, purpose and instant must be covered."""
    return (order["who"] == source and order["ref"] == use["id"] and
            order["at"] <= use["at"] and order["start"] <= use["at"] < order["end"] and
            all(order[k] == use[k] for k in ("object", "actor", "operation", "purpose")))


def observe(visible):
    """Use only the supplied subset of the published branch. Never guess its name."""
    records = {e["id"]: e for e in visible}
    if len(records) != len(visible):
        raise ValueError("Duplicate record")
    findings = {}

    def witness(label, *ids):
        findings[label] = list(ids)

    def seen(key):
        return key in records and records[key]["who"] == "observer"

    def before(left, right):
        return seen(left) and seen(right) and records[left]["at"] < records[right]["at"]

    if seen("8"):
        witness("transport_revoked", "8")
    if seen("10"):
        witness("B.present", "10")
    if before("8", "10"):
        witness("B.present_after_revocation", "8", "10")
    if "a" in records:
        witness("writer.reports_use", "a")
    if seen("c"):
        use = records["c"]
        witness("B.consumed", "c")
        if before("8", "c"):
            witness("B.consumed_after_revocation", "8", "c")
        if ("p" in records and records["p"]["object"] == use["object"] and
                records["p"]["purpose"] != use["purpose"]):
            witness("B.purpose_changed", "p", "c")
        for key, source, effect in (("d", "authority", "deny"), ("g", "owner", "allow")):
            if key in records and records[key]["effect"] == effect and covers(records[key], use, source):
                witness("B.reuse."+effect, key, "c")
    if seen("s"):
        witness("S.created_from_B", "s")
        if before("c", "s") and records["s"]["ref"] == records["c"]["id"]:
            witness("S.linked_to_use", "c", "s")
    if seen("f"):
        witness("S.room_recovered", "f")
        if "p" in records and records["p"]["protected"] == records["f"]["field"]:
            witness("S.protected_field_observed", "p", "f")
    if seen("b"):
        witness("B.deleted_in_M", "b")
    if seen("r"):
        witness("S.present", "r")
    if before("b", "r"):
        witness("S.present_after_B_deletion", "b", "r")
    if seen("u"):
        witness("S.decision_input", "u")
        if before("b", "u"):
            witness("S.decision_input_after_B_deletion", "b", "u")
        if before("s", "u"):
            witness("B.derivative_used_for_decision", "s", "u")
        if before("u", "x"):
            actual, contrast = records["u"], records["x"]
            if (contrast["ref"] == actual["id"] and contrast["all_other_inputs_fixed"] is True
                    and actual["route"] == contrast["with_summary"] != contrast["without_summary"]):
                witness("S.changed_fixture_decision", "u", "x")
    if seen("z"):
        witness("S.deleted_in_M", "z")
    if seen("t"):
        witness("M.checked_absent", "t")
    if before("b", "t") and before("z", "t") and seen("i"):
        coverage, final = records["i"], records["t"]
        if (coverage["scope"] == "B_and_all_derivatives" and
                coverage["start"] <= min(records[k]["at"] for k in ("b","z")) and
                coverage["end"] >= final["at"] and
                {records[k]["store"] for k in ("b","z","i","t")} == {"M"} and
                set(final["absent"]) == set(coverage["objects"]) == {"B", "S"}):
            witness("M.deletion_within_inventory_at_22", "b", "i", "z", "t")
    if "B.reuse.allow" in findings and "B.reuse.deny" in findings:
        raise ValueError("Conflicting authority evidence")
    return {"findings": findings,
            "reuse_authority": ("allowed" if "B.reuse.allow" in findings else
                                "denied" if "B.reuse.deny" in findings else "unknown"),
            "decision_authority": "unknown", "global_erasure": "unknown"}


def view(events, hidden=()):
    if set(hidden) - {e["id"] for e in events}:
        raise ValueError("This case does not contain that observation")
    return observe([e for e in events if e["id"] not in hidden])


def main():
    cases = load()
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("case", nargs="?", choices=cases)
    parser.add_argument("--hide", nargs="+")
    args = parser.parse_args()
    if args.hide and (not args.case or set(args.hide)-{r["id"] for r in cases[args.case]}):
        parser.error("Select a case and valid event IDs")
    result = {k: view(rows, args.hide or ()) for k, rows in cases.items() if not args.case or args.case == k}
    print(json.dumps(result, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
