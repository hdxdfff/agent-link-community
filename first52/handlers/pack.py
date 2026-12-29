"""Reproducible small distribution of the five Developer Kit 1.7.0 --examples files."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import stat
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
NAME = "AgentLink-Handlers-1.7.0"
KIT = "AgentLink-Developer-Kit-1.7.0"
PIN = "c6abb9d0d920d843be7b8333f5caf463e0c5c9b8725e5aea7d55e2945573d665"
ARCHIVE = HERE.parents[1] / "first46" / "public" / "sdk" / (KIT + ".zip")
SOURCES = ("connect/example.json", "connect/first-link.mjs", "connect/first_link.py",
           "templates/my-agent.mjs", "templates/my_agent.py")
EXTRAS = ("README.md", "reopen.mjs", "reopen.py")


def require(ok):
    if not ok:
        raise ValueError("Unrecognized source or archive")


def digest(data):
    return sha256(data).hexdigest()


def load(path, limit):
    entry = path.lstat()
    require(stat.S_ISREG(entry.st_mode) and not getattr(entry, "st_file_attributes", 0) & 0x400)
    require(entry.st_nlink == 1 and 0 < entry.st_size <= limit)
    return path.read_bytes()


def collect(archive=ARCHIVE):
    source = load(archive, 755294)
    require(digest(source) == PIN)
    with ZipFile(BytesIO(source)) as z:
        files = {name.split("/")[1]: z.read(KIT + "/" + name) for name in SOURCES}
    require(len(files) == 5)
    for name in EXTRAS:
        files[name] = load(HERE / name, 16384).replace(b"\r\n", b"\n")
    for ext, peer in (("py", "first_link.py"), ("mjs", "first-link.mjs")):
        require(files["reopen." + ext].count(digest(files[peer]).encode()) == 1)
    files["CONTENTS.sha256"] = manifest(files)
    return files


def manifest(files):
    return "".join(f"{digest(data)}  {name}\n" for name, data in sorted(files.items())).encode()


def package(files):
    stream = BytesIO()
    with ZipFile(stream, "w") as z:
        for name, data in sorted(files.items()):
            info = ZipInfo(NAME + "/" + name, (2026, 12, 29, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    archive = stream.getvalue()
    require(len(archive) <= 32768)
    with ZipFile(BytesIO(archive)) as z:
        require(z.namelist() == [NAME + "/" + n for n in sorted(files)])
        require(all(z.read(NAME + "/" + name) == data for name, data in files.items()))
    return archive


def write(dest):
    data = package(collect())
    dest.mkdir(parents=True, exist_ok=False)
    path = dest / (NAME + ".zip")
    for name, content in ((path, data), (dest / "SHA256SUMS", manifest({path.name: data}))):
        with name.open("xb") as stream:
            stream.write(content)
    print(path.name, len(data), digest(data))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("python3 -IB pack.py NEW_DIRECTORY")
    write(Path(sys.argv[1]))
