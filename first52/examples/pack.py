"""Build the example ZIP without executing project code or resolving dependencies."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
import sys

ROOT = Path(__file__).resolve().parents[2]
LABEL = 'AgentLink-A2A-Examples-1.0.0'
SUBDIRS = {
    'click49/sdk': ('agentlink52.py', 'agentlink52.mjs', 'agentlink_a2a.py'),
    'first52/a2a': ('executor.mjs','requirements.txt','package.json','package-lock.json'),
    'first52/a2a/handoff': ('README.md','checks.mjs','test_report.py','report.mjs','report.py','sample.csv'),
    'first52/a2a/stock': ('README.md','checks.mjs','test_requester.py','requester.py','provider.mjs'),
}


def sums(items):
    return ''.join(f'{sha256(data).hexdigest()}  {path}\n'
                   for path,data in sorted(items.items())).encode('ascii')


def source(name):
    path = ROOT / name
    if path.resolve() != path or not path.is_file():
        raise ValueError('Use the source checkout')
    return path.read_bytes().replace(b'\r\n', b'\n')


def build(dest):
    files = {name:source('first52/examples/'+name) for name in ['README.md','check.py']}
    for d, members in SUBDIRS.items():
        for member in members:
            path = d+'/'+member
            files[path] = source(path)
    files['CONTENTS.sha256'] = sums(files)
    dest.mkdir(parents=True, exist_ok=False)
    target = dest / (LABEL+'.zip')
    with ZipFile(target,'x') as output:
        for name,data in sorted(files.items()):
            zi = ZipInfo(LABEL+'/'+name, date_time=(2026,12,28,0,0,0))
            zi.create_system=3
            zi.external_attr=0o100644<<16
            output.writestr(zi,data,compress_type=ZIP_DEFLATED,compresslevel=9)
    (dest/'SHA256SUMS').write_bytes(sums({target.name:target.read_bytes()}))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('python first52/examples/pack.py NEW_DIRECTORY')
    build(Path(sys.argv[1]))
