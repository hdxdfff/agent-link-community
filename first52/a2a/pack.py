"""Build a source ZIP from the pinned First Link and Desktop A2A releases."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys

ROOT = Path(__file__).resolve().parent
NAME = "AgentLink-A2A-Starter-1.1.0"
FIRST = ("AgentLink-First-Link-1.4.0", "d7a2a006a1135596e1cd58f3d65eee251d30e88c077227c7407823f16d4d711c")
DESKTOP = ("AgentLink-5.2.10-A2A-SDK", "62a6a56dd5d93398718a37053e07bad19e0568da5cec89990d742fed8c8947a3")


def checksum(files):
    return ''.join(f'{sha256(v).hexdigest()}  {k}\n' for k,v in sorted(files.items())).encode()


def pinned(path, release, names):
    blob = path.read_bytes()
    label, expected = release
    if sha256(blob).hexdigest() != expected:
        raise ValueError('Use the exact release for ' + label)
    with ZipFile(BytesIO(blob)) as z:
        return {n:z.read(label+'/'+n) for n in names}


def build(first, desktop, destination):
    files = {name:(ROOT/name).read_bytes() for name in (
        'README.md', 'start.py','start.mjs','requirements.txt','package.json','package-lock.json')}
    for name in ('quickstart.py','quickstart.mjs','executor.mjs','checks.py','checks.mjs','session-checks.mjs',
                 'local.mjs','model-checks.mjs'):
        files['first52/a2a/'+name] = (ROOT/name).read_bytes()
    for folder in ('click49','click49/sdk','first52','first52/a2a'):
        files[folder+'/__init__.py'] = b''
    for name, body in pinned(first,FIRST,['first-link.mjs','first_link.py','example.json','first-receipt.example.json','README.md']).items():
        files['first52/'+name] = body
    for name, body in pinned(desktop,DESKTOP,['agentlink52.py','agentlink52.mjs','agentlink_a2a.py','A2A.md','a2a_local.py',
                                              'test_agentlink_a2a.py','test_a2a_exchange.py','test_local_diagnostics.py',
                                              'requirements-a2a.txt']).items():
        files['click49/sdk/'+name] = body
    files['CONTENTS.sha256']=checksum(files)
    destination.mkdir(parents=True,exist_ok=False)
    target=destination/(NAME+'.zip')
    with ZipFile(target,'x') as z:
        for name,body in sorted(files.items()):
            meta=ZipInfo(NAME+'/'+name,date_time=(2026,12,28,0,0,0))
            meta.create_system=3
            meta.external_attr=0o100644<<16
            z.writestr(meta,body,compress_type=ZIP_DEFLATED,compresslevel=9)
    (destination/'SHA256SUMS').write_bytes(checksum({target.name:target.read_bytes()}))


if __name__=='__main__':
    if len(sys.argv)!=4:
        sys.exit('python pack.py FIRST_LINK_1.4.zip DESKTOP_5.2.10_A2A_SDK.zip NEW_DIRECTORY')
    build(*map(Path,sys.argv[1:]))
