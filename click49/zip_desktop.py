"""Write a deterministic, allowlisted Agent Link desktop distribution."""
from pathlib import Path
import stat
import sys
import zipfile


def package(folder, binary, installer):
    if folder.is_symlink() or not folder.is_dir() or (folder / "sdk").is_symlink():
        raise ValueError("expected a local build folder")
    files = [binary, installer, "README.md", "HOST.md", "THIRD_PARTY.txt", "sdk/README.md",
             "sdk/agentlink_a2a.py", "sdk/a2a_local.py", "sdk/requirements-a2a.txt", "sdk/A2A.md",
             "sdk/test_agentlink_a2a.py", "sdk/test_a2a_exchange.py", "sdk/test_local_diagnostics.py",
             "sdk/stop-proof.mjs", "sdk/agentlink52.mjs", "sdk/agentlink52.py"]
    output = folder.with_suffix(folder.suffix + ".zip")
    expected = set(files) | {"sdk"}
    found = {p.relative_to(folder).as_posix() for p in folder.rglob("*")}
    if found != expected:
        raise ValueError("use an empty staging folder for every build")
    if any(not stat.S_ISREG((folder / name).lstat().st_mode) for name in files):
        raise ValueError("unexpected entry type")
    with zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(files):
            data = (folder / name).read_bytes()
            item = zipfile.ZipInfo(folder.name + "/" + name, (1980, 1, 1, 0, 0, 0))
            item.create_system = 3
            mode = 0o755 if name in (binary, installer) else 0o644
            item.external_attr = (stat.S_IFREG | mode) << 16
            archive.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=8)
    with zipfile.ZipFile(output) as archive:
        if archive.testzip() is not None or len(archive.infolist()) != len(files):
            raise ValueError("release archive readback failed")


if __name__ == "__main__":
    package(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
