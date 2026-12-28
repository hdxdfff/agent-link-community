"""Run both comparisons from the release directory. No network client or credentials."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

BASE = Path(__file__).resolve().parent
NODE = ['node', 'first52/a2a/handoff/report.mjs']
PYTHON = [sys.executable, '-B', '-m', 'first52.a2a.handoff.report']


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def inventory():
    manifest = BASE / 'CONTENTS.sha256'
    names = set()
    for line in manifest.read_text('ascii').splitlines():
        digest, name = line.split('  ', 1)
        path = BASE / name
        require(re.fullmatch(r'[\w./-]+', name, re.ASCII) and name not in names and
                path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(BASE) and
                sha256(path.read_bytes()).hexdigest() == digest, 'Package changed. Extract a fresh copy.')
        names.add(name)
    require({'first52/a2a/stock/provider.mjs', 'first52/a2a/stock/requester.py', 'check.py',
             'first52/a2a/handoff/report.py', 'first52/a2a/handoff/report.mjs'} <= names,
            'Incomplete package.')
    return len(names)


def run(argv, data=b''):
    result = subprocess.run(argv, input=data, cwd=BASE, capture_output=True, timeout=25)
    require(result.returncode == 0 and len(result.stdout) <= 4096, 'One of the two readers stopped.')
    return result.stdout


def compare():
    count = inventory()
    require(sys.version_info >= (3, 10), 'Python 3.10 or later is required.')
    version = run(['node', '-p', 'process.versions.node']).decode('ascii').strip()
    require(tuple(map(int, version.split('.')[:2])) >= (22, 23), 'Use Node.js 22.23 or later.')
    for lang, command in [('Python', [sys.executable, '-B', '-c', 'import a2a']),
                          ('Node.js', ['node', '--input-type=module', '-e', "import './first52/a2a/executor.mjs'"])]:
        result = subprocess.run(command, cwd=BASE, stdin=subprocess.DEVNULL, capture_output=True, timeout=15)
        require(result.returncode == 0, 'Install the ' + lang + ' dependencies in README.md.')
    sales = None
    for a,b in [(PYTHON,NODE),(NODE,PYTHON)]:
        body = run(a + ['check'])
        run(b + ['verify'], body)
        row = json.loads(body)
        require(sales is None or sales == row, 'Sales results disagree.')
        sales = row
    require(sales == {'quality': {'duplicates_removed': 1}, 'sku_units': {'SKU-A': 4, 'SKU-B': 5},
                      'unique_transactions': 3, 'units_total': 9}, 'Check the transaction totals.')
    stock = json.loads(run([sys.executable, '-B', '-m', 'first52.a2a.stock.requester', 'check']))
    require(stock['scope'] == 'offline-stdio' and stock['externalCalls'] == 0 and
            stock['authenticated'] is False and stock['authority'] == 'none' and
            stock['decisions'] == [
                dict(before_total='100', after_total='100', gross='70', removed=1, decision='review'),
                dict(before_total='100', after_total='100', gross='0', removed=0, decision='pass')
            ], 'Stock comparison failed.')
    print('Offline checks complete. Local exercises only. Files verified:', count)
    print('Sales: 3 transactions, 9 units (A 4, B 5). Both directions agreed.')
    print('Stock: 100 to 100 in both cases. Missing item: review (movement 70). Reordered: pass (0).')
    print(json.dumps({'sales':sales, 'stock':stock}, separators=(',',':'), sort_keys=True))


if __name__ == '__main__':
    try:
        require(len(sys.argv) == 1, 'Run check.py without arguments.')
        compare()
    except FileNotFoundError:
        sys.exit('Check Node.js on PATH and extract the whole archive before running check.py.')
    except (TimeoutError, subprocess.TimeoutExpired):
        sys.exit('A local check timed out. No further check was launched.')
    except Exception as exc:
        sys.exit(str(exc) if type(exc) is ValueError else 'Check the extracted files and dependencies.')
