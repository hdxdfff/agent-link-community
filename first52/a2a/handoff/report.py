"""A local A2A reporting example restricted to a single public four-row fixture."""
import asyncio
import json
import sys
from hashlib import sha256
from pathlib import Path

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor

from click49.sdk.agentlink_a2a import _run, serve_executor_once

SAMPLE = Path(__file__).with_name('sample.csv').read_text('ascii').removesuffix('\n')
if sha256(SAMPLE.encode('ascii')).hexdigest() != '8119bcb0d3ea273089024674b5401dc656970036b8c83ab0eebde77dc98d22d4':
    raise ValueError("Unexpected reporting fixture")
TOTALS = {"quality": {"duplicates_removed": 1}, "sku_units": {"SKU-A": 4, "SKU-B": 5},
          "unique_transactions": 3, "units_total": 9}


def approved(text):
    if type(text) is not str or len(text) > 256:
        return False
    return text in (SAMPLE, SAMPLE+'\n', SAMPLE.replace('\n', '\r\n'), (SAMPLE+'\n').replace('\n', '\r\n'))


def require(ok):
    if not ok:
        raise ValueError("No approved handoff")


def calculate(lines):
    """Use complete rows for identity. A changed quantity needs a human rule."""
    rows = list(lines)
    unique = set(rows)
    require(len(unique) == len({key for key, _, _ in unique}))
    quantities = {}
    for _, sku, quantity in unique:
        require(type(quantity) is int and 0 < quantity <= 1_000_000)
        quantities[sku] = quantities.get(sku, 0) + quantity
    return {"units_total": sum(quantities.values()), "unique_transactions": len(unique),
            "quality": {"duplicates_removed": len(rows)-len(unique)}, "sku_units": quantities}


def wire(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'))


def compute(text):
    require(approved(text))
    rows = [line.split(',') for line in text.splitlines()[1:]]
    return wire(calculate((key, sku, int(n)) for key, sku, n in rows))


def releasable(text, answer):
    # Compare complete canonical output. No extensions, duplicate JSON keys or raw records.
    return approved(text) and type(answer) is str and answer == wire(TOTALS)


class Report(AgentExecutor):
    async def execute(self, context, event_queue):
        answer = compute(context.get_user_input())
        await event_queue.enqueue_event(new_text_message(answer, task_id=context.task_id,
                                                         context_id=context.context_id))

    async def cancel(self, context, event_queue):
        pass


def local():
    answer = asyncio.run(_run(Report(), SAMPLE, lambda: True, 5))
    require(releasable(SAMPLE, answer))
    return answer


def verify(blob):
    require(type(blob) is bytes and len(blob) <= 400)
    answer = wire(TOTALS).encode('ascii')
    require(blob in (answer, answer+b'\n', answer+b'\r\n'))
    require(local().encode('ascii') == answer)


def main(args):
    if args == ['check']:
        print(local())
    elif args == ['verify']:
        verify(sys.stdin.buffer.read(401))
        print("Matched locally. No identity or delivery claim.")
    elif args == ['serve']:
        serve_executor_once(Report(), allow=approved, release=releasable, timeout=120, budget=5)
        print("The desktop accepted the aggregate. Check the caller's separate decision.")
    else:
        raise ValueError("Expected one command")


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except Exception:
        sys.exit("No approved handoff. Use check, verify, or serve with the documented sample.")
