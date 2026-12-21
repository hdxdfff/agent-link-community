"""Offline evidence-withholding example for the pinned 19-event trace.

The projection receives only visible events. The complete fixture is used to
check the input digest and construct test cases, never to fill a gap.
No SDK, network access, third-party software or credentials required.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path

DIGEST = "c8d3a752f3862ccf623965742f5a17923768b46f3aee92a8c564dbdc788a7076"
TRACE = Path(__file__).with_name("late-receipt.json")
VIEWS = ((), (10,), (15,), (5, 10))


def read_fixture():
    raw = TRACE.read_bytes().replace(b"\r\n", b"\n")
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Expected the original example with 19 events")
    return json.loads(raw)["events"]


def observations(visible):
    """Return positive observations with source event numbers.

    Input is a chronological subset of the exact published fixture. A claim
    missing from the output is unobserved. No negative inference is made.
    """
    fields = {}
    fence = withdrawal = new_grant = 0
    for e in visible:
        i, event = e["seq"], e["event"]
        tasks = e.get("tasks", e.get("task", ""))
        if event == "message_grants":
            fields["transport.original"] = [i]
        elif event == "local_approval":
            fields["counter.approval"] = [i]
        elif event == "dispatch":
            for t in tasks:
                fields[t+".dispatch"] = [i]
        elif event == "first_read_records_buffered":
            for t in tasks:
                fields[t+".read_buffered"] = [i]
        elif event == "delivered_to_application":
            for t in tasks:
                fields[t+".delivered"] = [i]
        elif event == "counter_increment":
            fields[tasks+".increment"] = [i]
        elif event == "local_fence_closed":
            fence = i
            fields["counter.fence"] = [i]
        elif event == "sender_revocation_observed":
            withdrawal = i
            fields["transport.revoked"] = [i]
        elif event == "late_evidence_verified":
            for t in tasks:
                fields[t+".read_checked"] = [i]
        elif event == "released_value_still_in_memory":
            fields[tasks+".in_memory"] = [i]
            if withdrawal:
                fields[tasks+".in_memory_after_revocation"] = [withdrawal, i]
        elif event == "commit_refused":
            fields.setdefault(tasks+".writes_refused", []).append(i)
        elif event == "lease_closed_locally":
            fields[tasks+".lease_closed"] = [i]
        elif event == "release_refused":
            fields.setdefault(tasks+".delivery_refused", []).append(i)
            if e["phase"] == "regranted" and new_grant:
                fields[tasks+".refused_after_new_grant"] = [new_grant, i]
        elif event == "distinct_message_grant":
            new_grant = i
            fields["transport.new_grant"] = [i]
        elif event == "closed":
            # Preserve the summary as a report. Do not invent a missing
            # independent commit, its time, a refusal or a zero from silence.
            if e["effects"] == ["A"]:
                fields["counter.report_only_A"] = [i]
            if e["after_fence"] == 0:
                fields["counter.report_zero_later"] = [i]
            if fence and e["after_fence"] == 0:
                fields["counter.closure_and_report"] = [fence, i]
        else:
            raise ValueError("Unexpected event")
    return fields


def view(events, hidden):
    if any(type(i) is not int or not 1 <= i <= 19 for i in hidden) or len(set(hidden)) != len(hidden):
        raise ValueError("Withhold distinct event numbers 1 to 19")
    visible = [e for e in events if e["seq"] not in hidden]
    fields = observations(visible)
    return {"withheld": sorted(hidden), "visible_count": len(visible),
            "observed_with_sources": fields,
            "unobserved": ["B.erasure", "B.reuse", "C.erasure", "C.reuse"]}


def main():
    p = ArgumentParser(description=__doc__)
    p.add_argument("--hide", nargs="+", type=int, metavar="N",
                   help="Withhold observations in memory. Default shows all four views.")
    args = p.parse_args()
    events = read_fixture()
    views = VIEWS if args.hide is None else (args.hide,)
    try:
        rows = [view(events, hidden) for hidden in views]
    except ValueError as exc:
        p.error(str(exc))
    print(json.dumps({"input_sha256_lf": DIGEST,
                      "missing_fields": "unobserved", "views": rows}, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
