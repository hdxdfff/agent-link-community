"""Two public, synthetic inventory comparisons through local A2A messages."""
import json
import subprocess
import sys
from pathlib import Path
from uuid import UUID, uuid4

from a2a.types import Message, Part, Role, SendMessageRequest, SendMessageResponse
from google.protobuf.json_format import MessageToDict, ParseDict

# Input values only, see the source attribution in README.md.
BEFORE = "sku,stock\nA12,40\nB07,30\nC05,20\nK11,10"
AFTER = ("sku,stock\nK11,10\nB07,45\nA12,25\nD09,20",
         "sku,stock\nK11,10\nC05,20\nB07,30\nA12,40")
LABELS = ("missing-item", "reordered")


def need(value):
    if not value:
        raise ValueError("No usable comparison")


def wire(data):
    return json.dumps(data, separators=(',', ':'), sort_keys=True, allow_nan=False)


def unique(pairs):
    obj = dict(pairs)
    need(len(obj) == len(pairs))
    return obj


def parse(data):
    need(type(data) is bytes and 0 < len(data) <= 16384)
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique, parse_constant=reject)


def reject(_):
    raise ValueError("Not a finite JSON number")


def quantities(rows):
    lines = rows.split('\n')
    need(lines[0] == 'sku,stock' and 1 < len(lines) <= 20)
    result = {}
    for row in lines[1:]:
        key, count = row.split(',')
        need(len(key) == 3 and key.isascii() and key[0].isupper() and key[1:].isdigit())
        need(key not in result and count.isascii() and count.isdigit() and len(count) <= 6)
        result[key] = int(count)
    return result


def compare(before, after):
    """Calculate a full outer difference, including absent and newly added items."""
    old, new = quantities(before), quantities(after)
    movement = sum(abs(new.get(k, 0) - old.get(k, 0)) for k in old.keys() | new.keys())
    missing = len(old.keys() - new.keys())
    return dict(before_total=str(sum(old.values())), after_total=str(sum(new.values())),
                gross=str(movement), removed=missing,
                decision='review' if movement > 10 or missing else 'pass')


def sample(index):
    need(type(index) is int and index in (0, 1))
    return 'reconcile:' + wire(dict(before=BEFORE, after=AFTER[index], key='sku',
                                    measure='stock', max_gross='10', max_removed=0))


def request(index):
    return envelope(index, str(uuid4()))


def envelope(index, rid):
    need(type(rid) is str and str(UUID(rid)) == rid)
    message = Message(message_id=rid, role=Role.ROLE_USER, parts=[Part(text=sample(index))])
    params = MessageToDict(SendMessageRequest(message=message))
    return dict(jsonrpc='2.0', id=rid, method='SendMessage', params=params)


def read_direct(raw, request_id, index, seen):
    """Validate a direct message, never a task, extra payload, duplicate or RPC error."""
    need(type(index) is int and index in (0, 1) and request_id not in seen)
    packet = parse(raw)
    need(type(packet) is dict and set(packet) == {'jsonrpc', 'id', 'result'})
    need(packet['jsonrpc'] == '2.0' and packet['id'] == request_id)
    result = packet['result']
    need(type(result) is dict and set(result) == {'message'})
    msg = result['message']
    need(type(msg) is dict and set(msg) == {'messageId', 'role', 'parts'})
    mid = msg['messageId']
    need(type(mid) is str and mid.isascii() and mid.isprintable() and 0 < len(mid) <= 128
         and not any(c.isspace() for c in mid) and mid != request_id and mid not in seen)
    need(type(msg['parts']) is list and len(msg['parts']) == 1)
    part = msg['parts'][0]
    need(type(part) is dict and set(part) in ({'text'}, {'text', 'mediaType'}))
    need(part.get('mediaType', 'text/plain') in ('text/plain', 'application/json'))
    need(type(part.get('text')) is str and len(part['text']) <= 1024)
    decoded = ParseDict(result, SendMessageResponse())
    need(decoded.HasField('message') and decoded.message.role == Role.ROLE_AGENT)
    need(wire(MessageToDict(decoded)) == wire(result))
    expected = verify_decision(index, decoded.message.parts[0].text.encode('utf-8'))
    seen.update([request_id, mid])
    return expected


def paired(requests, responses):
    need(len(requests) == len(responses) == 2)
    seen = set()
    output = []
    for index, req in enumerate(requests):
        need(wire(req) == wire(envelope(index, req['id'])))
        output.append(read_direct(responses[index], req['id'], index, seen))
    return dict(scope='offline-stdio', decisions=output, independentOperators=0,
                externalCalls=0, authenticated=False, authority='none')


def local():
    requests = [request(0), request(1)]
    raw = ''.join(wire(r) + '\n' for r in requests).encode('ascii')
    path = Path(__file__).with_name('provider.mjs')
    child = subprocess.run(['node', str(path), 'reply'], input=raw, capture_output=True,
                           check=True, timeout=15)
    need(not child.stderr and len(child.stdout) <= 32768 and child.stdout.endswith(b'\n'))
    return paired(requests, child.stdout[:-1].split(b'\n'))


def verify_decision(index, raw):
    """Recalculate the given slot. No pairing, authorization or receipt claim."""
    need(type(index) is int and index in (0, 1) and type(raw) is bytes and len(raw) <= 1024)
    expected = compare(BEFORE, AFTER[index])
    # Preserve JSON scalar types. In particular false and 0 are different.
    need(wire(parse(raw)) == wire(expected))
    return expected


def main(args):
    if args == ['check']:
        print(wire(local()))
    elif len(args) == 2 and args[0] == 'sample' and args[1] in LABELS:
        print(sample(LABELS.index(args[1])))
    elif len(args) == 2 and args[0] == 'verify' and args[1] in LABELS:
        result = verify_decision(LABELS.index(args[1]), sys.stdin.buffer.read(1025))
        print(wire(result))
    else:
        sys.exit("Use check, sample missing-item|reordered or verify missing-item|reordered.")


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except Exception:
        sys.exit("No verified pair. Inspect both local runtimes and the sample version.")
