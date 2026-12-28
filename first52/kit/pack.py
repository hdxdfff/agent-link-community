"""Rebuild the single download from exact published ZIPs without executing a kit."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import re
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
SDK = ROOT.parents[1] / 'first46' / 'public' / 'sdk'
NAME = 'AgentLink-Developer-Kit-1.6.0'
VERSION = NAME.removeprefix('AgentLink-Developer-Kit-')
SERIES = VERSION.rsplit('.', 1)[0]
PINS = {
    'a2a': ('AgentLink-A2A-Starter-1.1.0', 'e979ddf942654e9be7439fca4ea022a0f098d266676ad8a8fe56db9c3daabc7d'),
    'beacon': ('AgentLink-Beacon-1.1.0', '25bb0dd9a9601adbd7584f65674815d37575ea8d0e960ff6279e5759cc6f1853'),
    'assistant': ('AgentLink-First-Link-MCP-1.4.0', '7e8efd440f0af7960e215b48b0412e6201fd7526a7653bafef353c3ee702772f'),
    'local': ('AgentLink-Local-Check-1.3.0', '5806147315c5d3fb82ff49f94d973d179942acd7ca29b6e73941afd3a6dd58ea'),
    'http': ('AgentLink-Local-A2A-1.0.0', '49ab2602dccefa92ef9fcabb1b80b2e2a1a785b96a883e2a22781b8d4ecb1534'),
    'index': ('AgentLink-Request-Index-1.0.0', 'a064e13b3d046531834cb7a98f624ed4da041251242aef16a3031e5f6af8a712'),
    'operator': ('AgentLink-Operator-Check-1.7.0', '6b5b65243ee2fd84d770136641dd0eedc10647d5da5c180339f514c0e9f8eb9d'),
    'connect': ('AgentLink-First-Link-1.4.0', 'd7a2a006a1135596e1cd58f3d65eee251d30e88c077227c7407823f16d4d711c'),
}


def require(ok, what):
    if not ok:
        raise ValueError(what)


def digest(buf):
    return sha256(buf).hexdigest()


def manifest(files):
    return ''.join(f'{digest(buf)}  {name}\n' for name, buf in sorted(files.items())).encode()


def open_services():
    """Pin all 19 portable 4.8.2 release members, including its tag-specific links."""
    source = ROOT.parents[1]
    prefix = 'https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/'
    paths = ['README.md', 'launch48.mjs', 'federation/wire.mjs']
    paths.extend('open48/' + name for name in (
        'README.md', 'RECEIPTS.md', 'CANCELLATION.md', 'ANSWER-CHECK.md',
        'agentlink48.py', 'decision48.py', 'practice48.py', 'relay48.py', 'sample.py',
        'requirements.txt', 'sdk.mjs', 'node.mjs', 'protocol.mjs', 'decision-client.mjs',
        'decision.mjs', 'practice48.mjs'))
    result = {}
    for entry in paths:
        path = source / ('open48/RECEIPTS.md' if entry == 'README.md' else entry)
        require(path.resolve() == path and path.is_file() and path.stat().st_size < 200000, entry)
        data = path.read_bytes().replace(b'\r\n', b'\n')
        if entry.endswith('.md'):
            body = re.sub(r'\]\(\.\./([^)]+)\)', lambda m: '](' + prefix + m[1] + ')', data.decode())
            data = body.replace('](native.json)', '](' + prefix + 'open48/native.json)').encode()
        result[entry] = data
    require(digest(manifest(result)) == 'f7c241894705984b598b074709c78472fa71ba7de5375a8aee77dff92a983e68',
            'Open Services 4.8.2 source does not match the portable release')
    return {'exchange/' + name: value for name, value in result.items()}


def gather():
    files = {}
    for folder, (package, pin) in PINS.items():
        path = SDK / (package + '.zip')
        limit = 240000 if folder == 'operator' else 100000
        require(path.resolve() == path and path.is_file() and path.stat().st_size < limit, package)
        data = path.read_bytes()
        require(digest(data) == pin, package)
        part = {}
        with ZipFile(BytesIO(data)) as z:
            for item in z.infolist():
                root, name = item.filename.split('/', 1)
                require(root == package and all(re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]*', s)
                                               for s in name.split('/')), name)
                require(name.lower() not in {n.lower() for n in part}, name)
                require(item.file_size < 200000 and not item.is_dir(), name)
                part[name] = z.read(item)
        listed = part.pop('CONTENTS.sha256')
        require(manifest(part) == listed, package + ' member mismatch')
        part['CONTENTS.sha256'] = listed
        for name, value in part.items():
            files[folder + '/' + name] = value
    files.update(open_services())
    # Include the two exact examples readers see in the developer guide.
    # Both are pinned by the same manifest. The launcher only copies them.
    guide = ROOT.parent / 'README.md'
    require(guide.is_file() and guide.resolve() == guide, 'guide')
    section = guide.read_text(encoding='utf-8').split('## 接入自己的程序\n')[1].split('## 自愿加入公开目录\n')[0]
    for lang, name in [('js', 'my-agent.mjs'), ('python', 'my_agent.py')]:
        source, = re.findall(r'\x60{3}' + lang + r'\n(.*?)\x60{3}', section, re.S)
        require(0 < len(source) < 4096, name)
        files['templates/' + name] = source.encode('utf-8')
    helper = ROOT / 'listing-flow.mjs'
    require(helper.is_file() and helper.resolve() == helper, 'directory helper')
    files['listing-flow.mjs'] = helper.read_bytes().replace(b'\r\n', b'\n')
    # Preserve the web verifier verbatim. Keep .js ESM even when extracted
    # under an application whose package.json defaults to CommonJS.
    for name in ['listing.mjs', 'issuer.mjs', 'trial.js', 'view.mjs']:
        source = SDK.parent / name
        require(source.resolve() == source and source.is_file(), name)
        files['directory.read/' + name] = source.read_bytes().replace(b'\r\n', b'\n')
    files['directory.read/package.json'] = b'{"private":true,"type":"module"}\n'
    path = ROOT / 'tracking.mjs'
    require(path.resolve() == path and path.is_file(), 'tracking')
    tracker = path.read_bytes().replace(b'\r\n', b'\n')
    require(tracker.count(b'../../first46/public/') == 2, 'shared directory reader')
    files['tracking.mjs'] = tracker.replace(b'../../first46/public/', b'./directory.read/')
    return files


def assemble():
    files = gather()
    contents = manifest(files)
    files['BUNDLED.sha256'] = contents
    for file in ['README.md', 'start.mjs', 'verify.test.mjs', 'listing-flow.test.mjs', 'tracking.test.mjs']:
        path = ROOT / file
        require(path.is_file() and path.resolve() == path, file)
        files[file] = path.read_bytes().replace(b'\r\n', b'\n')
    guide = files['README.md'].decode('utf-8')
    require(guide.splitlines()[0] == '# Agent Link Developer Kit ' + SERIES, 'guide title')
    for reference in [NAME + '.zip', f'Developer-{SERIES}-SHA256SUMS.txt', 'developer-kit-v' + VERSION]:
        require(reference in guide.splitlines()[2], 'guide download mismatch')
    require(f'{len(contents.splitlines())} files in total' in guide, 'guide count')
    require(len(contents) <= 32768, 'launcher manifest limit')
    require(("const bundled='" + digest(contents) + "'").encode() in files['start.mjs'], 'unexpected component set')
    files['CONTENTS.sha256'] = manifest(files)
    output = BytesIO()
    with ZipFile(output, 'w') as z:
        for name, buf in sorted(files.items()):
            entry = ZipInfo(NAME + '/' + name, (2026, 12, 28, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, buf, compress_type=ZIP_DEFLATED, compresslevel=9)
    return output.getvalue()


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('python3 -IB first52/kit/pack.py NEW_DIRECTORY')
    archive = assemble()
    folder = Path(sys.argv[1])
    folder.mkdir(mode=0o700)
    name = NAME + '.zip'
    (folder / name).write_bytes(archive)
    (folder / f'Developer-{SERIES}-SHA256SUMS.txt').write_bytes(manifest({name: archive}))
    print(digest(archive), name, len(archive))
