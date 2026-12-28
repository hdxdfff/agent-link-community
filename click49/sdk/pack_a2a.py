"""Build a reproducible, source-only desktop A2A preview in a new output folder."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
import sys

ROOT = Path(__file__).resolve().parent
KIT = 'AgentLink-5.2.10-A2A-SDK'
SDK = 'a9844a33dcb05afcc1c4719f88356e4deb5cd77e8ca043d29b8b537218542284'
NAMES = ['README.md', 'agentlink52.mjs', 'A2A.md', 'agentlink52.py', 'agentlink_a2a.py', 'a2a_local.py',
         'test_agentlink_a2a.py', 'test_a2a_exchange.py', 'test_local_diagnostics.py', 'requirements-a2a.txt']


def manifest(items):
    return ''.join(f'{sha256(data).hexdigest()}  {name}\n' for name, data in sorted(items.items())).encode()


def build(out):
    parts = {name: (ROOT / name).read_bytes() for name in NAMES}
    if sha256(parts['agentlink52.py']).hexdigest() != SDK:
        raise ValueError('Unexpected change to the pinned Python desktop transport')
    parts['CONTENTS.sha256'] = manifest(parts)
    out.mkdir(parents=True, exist_ok=False)
    archive = out / (KIT + '.zip')
    with ZipFile(archive, 'x') as outzip:
        for name, data in sorted(parts.items()):
            entry = ZipInfo(f'{KIT}/{name}', date_time=(2026, 12, 27, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            outzip.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    (out/'SHA256SUMS').write_bytes(manifest({archive.name: archive.read_bytes()}))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit("python pack_a2a.py NEW_OUTPUT_DIRECTORY")
    build(Path(sys.argv[1]))
