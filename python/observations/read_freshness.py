"""Check recorded timing observations offline. Uses only the Python standard library."""
import json
import re
import sys
from hashlib import sha256
from itertools import combinations, permutations
from pathlib import Path


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def unique(items):
    values = dict(items)
    require(len(values) == len(items), 'duplicate field')
    return values


def load(file):
    return json.loads(file.read_bytes(), object_pairs_hook=unique)


def check(file, seen_tickets, seen_handles):
    data = load(file)
    require(data['format'] == 'AgentLink/ExportTiming/1' and data['synthetic'] is True
            and data['offline'] is True, 'not the offline timing fixture')
    folder = Path(__file__).resolve().parent
    for name in ['reference.cjs', 'reference-browser.json', 'check-reference.cjs']:
        require(sha256((folder / name).read_bytes()).hexdigest() == data['pinned'][name], 'input ' + name)
    old = load(folder / 'reference-browser.json')['log']
    pairs = [[i+1, j+1] for i, j in combinations(range(len(old)), 2) if old[i]['to'] == old[j]['to']]
    require(len(pairs) == 15 and sorted(data['pairs']) == pairs, 'earlier visit pairs')
    for i, j in pairs:
        for key in ('rows', 'download'):
            require(old[i-1][key] == old[j-1][key], 'earlier observations changed')
    require(sorted(run['order'] for run in data['runs']) ==
            [''.join(order) for order in permutations('ABC')], 'orders')
    counts = dict(downloads=0, zero_files=0, matched=0, other_zero=0, missing_unknown=0)
    for run in data['runs']:
        require(len(run['clicks']) == len(run['downloads']) == len(run['results']) == 3, 'counts')
        by_handle = {}
        for name, expected in zip('ABC', run['clicks']):
            require(expected['name'] == name, 'capture order')
            old_visit = old[1 if name == 'B' else 0]
            body = json.dumps(old_visit['download'], indent=2).encode('utf-8')
            require(json.dumps(expected['reference']) == ('null' if name == 'B' else '0'), 'reference')
            require(expected['rows'] == old_visit['rows'] and expected['length'] == len(body)
                    and expected['bytes'] == sha256(body).hexdigest(), 'snapshot')
            for key, seen, length in [('ticket', seen_tickets, 32), ('handle', seen_handles, 64)]:
                label = expected[key]
                require(re.fullmatch('[0-9a-f]+', label) and len(label) == length
                        and label not in seen, 'missing or repeated ' + key)
                seen.add(label)
            by_handle[expected['handle']] = expected
        last = run['clicks'][-1]
        arrivals = ''
        for artifact, decision in zip(run['downloads'], run['results']):
            origin = by_handle[artifact['handle']]
            require(artifact['filename'] == 'comparison.json'
                    and artifact['bytes'] == origin['bytes']
                    and artifact['length'] == origin['length'], 'file metadata')
            arrivals += origin['name']
            matches = origin['ticket'] == last['ticket']
            same = artifact['bytes'] == last['bytes']
            require(decision['from'] == origin['name'] and decision['valueMatches'] is same
                    and decision['binding'] == ('matched' if matches else 'other_click')
                    and decision['withoutPair'] == 'unknown'
                    and decision['satisfies'] is (matches and same), 'reported decision')
            counts['downloads'] += 1
            counts['zero_files'] += int(same)
            counts['matched'] += int(matches)
            counts['other_zero'] += int(same and not matches)
            counts['missing_unknown'] += int(decision['withoutPair'] == 'unknown')
        require(arrivals == run['order'], 'delivery sequence')
    return counts


def main():
    sources = [Path(p) for p in sys.argv[1:]] or [Path(__file__).with_name('freshness-browser.json')]
    tickets, handles = set(), set()
    for file in sources:
        print(json.dumps(check(file, tickets, handles), sort_keys=True))


if __name__ == '__main__':
    main()
