"""Offline tests for the small Developer Kit distribution. No customer files."""
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import py_compile
import runpy
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
PACK = runpy.run_path(str(HERE / "pack.py"))
DRIVER = """
import runpy,sys
from pathlib import Path
def block(action,args):
    if action in {"socket.connect","socket.getaddrinfo","socket.sendto"}:
        Path("network-attempt").touch()
        raise RuntimeError("PRIVATE")
sys.addaudithook(block)
script = sys.argv.pop(1)
sys.argv[0] = script
runpy.run_path(script, run_name="__main__")
"""


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pin(proof, draft=None):
    values = ["AgentLink/ConnectFiles/1", sha(proof), sha(draft) if draft else None]
    return sha(json.dumps(values, separators=(",", ":")).encode()).encode()


class ReopenTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.files = PACK["collect"]()
        cls.zip = PACK["package"](cls.files)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="Agent Link 复核 ")
        self.addCleanup(tmp.cleanup)
        with ZipFile(BytesIO(self.zip)) as z:
            z.extractall(tmp.name)
        self.base = Path(tmp.name) / PACK["NAME"]
        for f in ("my-python", "my-node"):
            (self.base / f).mkdir()
            (self.base / f / "proof.json").write_bytes(self.files["example.json"])
        self.pin = pin(self.files["example.json"])

    def cli(self, args, data=b"", code=0, entry="reopen.py"):
        p = subprocess.run([sys.executable, "-IB", "-c", DRIVER, entry] + args,
                           cwd=self.base, input=data, timeout=12, capture_output=True)
        self.assertEqual(p.returncode, code, p.stderr[:180])
        self.assertFalse((self.base / "network-attempt").exists())
        self.assertNotIn(b"PRIVATE", p.stderr)
        self.assertNotIn(self.pin, p.stderr + p.stdout)
        if code:
            self.assertFalse(p.stdout)
        return p.stdout

    def test_reproducible_from_public_archive(self):
        self.assertEqual(self.zip, PACK["package"](PACK["collect"]()))
        self.assertLessEqual(len(self.zip), 32768)
        with ZipFile(PACK["ARCHIVE"]) as z:
            for n in PACK["SOURCES"]:
                self.assertEqual(z.read(PACK["KIT"] + "/" + n), self.files[n.split("/")[-1]])
        changed = self.base / "changed.zip"
        changed.write_bytes(PACK["ARCHIVE"].read_bytes()[:-1])
        with self.assertRaises(ValueError):
            PACK["collect"](changed)
        with self.assertRaises(FileExistsError):
            PACK["write"](self.base)

    def test_default_is_offline(self):
        v = json.loads(self.cli([], entry="my_agent.py"))
        self.assertEqual((v["source"], v["calls"], v["signatures"]), ("offline-example", 1, 10))

    def test_offline_read_does_not_import_handlers_or_cached_code(self):
        handler = self.base / "my_agent.py"
        handler.write_text("raise RuntimeError('PRIVATE')", encoding="utf-8")
        py_compile.compile(str(handler), cfile=str(self.base / "first_link.pyc"), doraise=True)
        for f in ("my-python", "my-node"):
            for suffix in (b"", b"\n", b"\r\n"):
                value = json.loads(self.cli([f], self.pin + suffix))
                self.assertEqual(value, dict(source="saved", verified=True, signatures=10, localDraft=False,
                                             posting="not-requested", submitted=False, registered=False,
                                             authorization="none", handlerCalls=0, publicConnections=0))
            self.assertEqual((self.base / f / "proof.json").read_bytes(), self.files["example.json"])

    def test_wrong_pin_or_wrong_arguments(self):
        self.assertIn(b"recordsSha256", self.cli(["--help"]))
        for arg in ([], ["../my-node"], ["--live"], ["my-python", "bad_login"], ["my-python", ""]):
            self.cli(arg, code=2)
        for value in (b"", b"x" * 800, self.pin + b"\r", b"f" * 64, self.pin.upper()):
            self.cli(["my-node"], value, 1)
        with (self.base / "my-node" / "proof.json").open("ab") as f:
            f.write(b"\n")
        self.cli(["my-node"], self.pin, 1)

    def test_corrupt_proof_with_recomputed_digest(self):
        original = self.files["example.json"]
        data = json.loads(original)
        sig = data["input"]["proof"]["q"]["sig"]
        data["input"]["proof"]["q"]["sig"] = ("A" if sig[0] != "A" else "B") + sig[1:]
        for fragment in (json.dumps(data).encode(), b'{"input":null,' + original.strip()[1:],
                         b"\xef\xbb\xbf" + original, b"\xff", original.ljust(16385)):
            (self.base / "my-node" / "proof.json").write_bytes(fragment)
            self.cli(["my-node"], pin(fragment), 1)

    def test_modified_sdk_hardlink_and_unexpected_file(self):
        path = self.base / "first_link.py"
        path.write_text("raise RuntimeError('PRIVATE')", encoding="utf-8")
        self.cli(["my-node"], self.pin, 1)
        path.write_bytes(self.files["first_link.py"])
        os.link(self.base / "my-node" / "proof.json", self.base / "alias")
        self.cli(["my-node"], self.pin, 1)
        self.cli(["my-python", "demo"], self.pin, 1)
        draft = b'{"claim":{"p":{"login":"demo"}}}'
        (self.base / "my-python" / "listing.json").write_bytes(draft)
        self.cli(["my-python"], self.pin, 1)
        self.cli(["my-python", "demo"], pin(self.files["example.json"], draft), 1)

    def test_read_after_interactive_prompt(self):
        # On POSIX, reproduce a terminal where the user pastes a line *after*
        # the prompt. Pipes alone did not expose a nonblocking read failure.
        for cmd in (["node", "reopen.mjs"], [sys.executable, "-IB", "reopen.py"]):
            if os.name == "nt":
                p = subprocess.Popen(cmd + ["my-node"], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, cwd=self.base)
                try:
                    import time
                    time.sleep(0.3)
                    output, _ = p.communicate(self.pin + b"\r\n", timeout=8)
                finally:
                    if p.poll() is None:
                        p.kill()
                        p.wait()
            else:
                import pty
                import select
                master, slave = pty.openpty()
                try:
                    p = subprocess.Popen(cmd + ["my-node"], stdin=slave, stdout=subprocess.PIPE,
                                         stderr=subprocess.PIPE, cwd=self.base)
                    try:
                        self.assertTrue(select.select([p.stderr], [], [], 6)[0])
                        self.assertIn(b"recordsSha256", os.read(p.stderr.fileno(), 512))
                        self.assertFalse(select.select([p.stdout], [], [], 0.2)[0])
                        os.write(master, self.pin + b"\r")
                        output, _ = p.communicate(timeout=8)
                    finally:
                        if p.poll() is None:
                            p.kill()
                            p.wait()
                finally:
                    os.close(slave)
                    os.close(master)
            self.assertEqual(p.returncode, 0)
            self.assertEqual(json.loads(output)["handlerCalls"], 0)


if __name__ == "__main__":
    unittest.main()
