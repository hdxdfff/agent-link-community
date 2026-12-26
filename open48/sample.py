"""An outbound-only example provider and client. No listener, shell or model."""
import argparse
import json
import re
import time
from pathlib import Path
from agentlink48 import Agent, audit, require


def total(text, job=None):
    terms = text.split()
    require(terms and all(re.fullmatch("[0-9]{1,7}", x) for x in terms))
    return str(sum(map(int, terms)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("identity", type=Path)
    subs = parser.add_subparsers(dest="op", required=True)
    subs.add_parser("identity")
    pub = subs.add_parser("publish")
    pub.add_argument("caller")
    pub.add_argument("--listed", action="store_true")
    for name in ("serve", "once", "ask"):
        cmd = subs.add_parser(name)
        cmd.add_argument("service")
        cmd.add_argument("peer")
        if name == "ask":
            cmd.add_argument("text")
            cmd.add_argument("receipt", type=Path)
    subs.add_parser("withdraw").add_argument("service")
    subs.add_parser("cancel").add_argument("job")
    args = parser.parse_args()
    if args.op != "identity":
        require(args.identity.exists())
    me = Agent(args.identity)
    if args.op == "identity":
        return me.key
    if args.op == "publish":
        return me.publish("sum-v1", args.caller, ttl=900, limit=1, listed=args.listed)
    if args.op == "serve":
        return me.serve(args.service, args.peer, total)
    if args.op == "once":
        return me.serve_once(args.service, args.peer, total)
    if args.op == "withdraw":
        return me.withdraw(args.service)
    if args.op == "cancel":
        return me.cancel(args.job)
    require(not args.receipt.exists())
    expected = total(args.text)
    job = me.call(args.service, args.peer, args.text)
    print("Queued", job, flush=True)
    for _ in range(30):
        r = me.finish(args.service, args.peer, job, lambda out, _: "accept" if out == expected else "dispute")
        if r:
            with args.receipt.open("x", encoding="utf-8") as f:
                json.dump(r, f, ensure_ascii=False)
            return audit(r, args.service, args.peer, me.key)
        time.sleep(4)
    raise TimeoutError("Still pending. Use finish with the same job ID before expiry. Do not resubmit.")


if __name__ == "__main__":
    print(main())
