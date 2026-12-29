"""Check the editable example under Python 3.10+ with cryptography>=41, no live requests."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import py_compile
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent
# Guard both the SDK transport and accidental connections from the example.
DRIVER = r"""
import http.client
import runpy
import sys
from pathlib import Path

def block(*args, **kwargs):
    with Path("attempts").open("ab") as stream:
        stream.write(b"x")
    raise RuntimeError("PRIVATE")

def event(action, args):
    if action in {"socket.connect", "socket.getaddrinfo", "socket.sendto"}:
        block()

sys.addaudithook(event)
http.client.HTTPSConnection = block
program = sys.argv.pop(1)
sys.argv[0] = program
if sys.argv[1:] == ["import"]:
    module = runpy.run_path(program)
    print(callable(module["answer"]))
else:
    runpy.run_path(program, run_name="__main__")
"""


class HandlerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if (ROOT / "BUNDLED.sha256").exists():
            cls.files = {name: (ROOT / name).read_bytes() for name in
                         ("templates/my_agent.py", "connect/first_link.py", "connect/example.json")}
        else:
            spec = importlib.util.spec_from_file_location("pack", ROOT / "pack.py")
            pack = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(pack)
            cls.files = pack.gather()

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name) / "本地 handler"
        self.folder.mkdir()
        self.program = self.folder / "my_agent.py"
        self.dest = self.folder / "my-python"
        for name in ("templates/my_agent.py", "connect/first_link.py", "connect/example.json"):
            (self.folder / Path(name).name).write_bytes(self.files[name])

    def cli(self, *args, code=0, attempts=0, outside=False):
        cwd = self.folder.parent if outside else self.folder
        log = cwd / "attempts"
        r = subprocess.run([sys.executable, "-IB", "-c", DRIVER, str(self.program), *args],
                           cwd=cwd, capture_output=True, text=True, timeout=15)
        self.assertEqual(r.returncode, code)
        self.assertEqual(log.read_bytes() if log.exists() else b"", b"x" * attempts)
        log.unlink(missing_ok=True)
        if code:
            self.assertEqual(r.stdout, "")
            self.assertNotRegex(r.stderr, r"PRIVATE|Traceback|[0-9a-f]{64}|RuntimeError")
        else:
            self.assertEqual(r.stderr, "")
        return r.stdout.strip()

    def snapshot(self):
        return {p.name: hashlib.sha256(p.read_bytes()).digest() for p in self.folder.iterdir()}

    def test_import_is_quiet(self):
        before = self.snapshot()
        self.assertEqual(self.cli("import"), "True")
        self.assertEqual(self.snapshot(), before)

    def test_default_is_an_offline_rehearsal(self):
        before = self.snapshot()
        self.assertIn("--draft", self.cli("--help"))
        self.assertEqual(json.loads(self.cli()), dict(source="offline-example", localDraft=False, submitted=False,
                         registered=False, authorization="none", calls=1, verified=True, signatures=10))
        self.assertEqual(self.snapshot(), before)

    def test_flags_do_not_expand_authority(self):
        for args in [("--draft", "Project", "research"), ("--live", "--draft", "Project", "owner"),
                     ("--live", "--draft", "No--Name", "development"), ("--live", "--live"),
                     ("--live", "--draft", "User", "research", "--submit"), ("--live", "--help")]:
            with self.subTest(args=args):
                self.cli(*args, code=2)
        self.assertFalse(self.dest.exists())

    def test_failed_live_call_is_not_repeated(self):
        self.cli("--live", code=1, attempts=1)
        self.assertEqual(list(self.dest.iterdir()), [])
        self.cli("--live", code=1)
        self.assertEqual(json.loads(self.cli())["source"], "offline-example")

    def test_draft_is_same_single_attempt(self):
        args = ["--live", "--draft", "Project", "development"]
        self.cli(*args, code=1, attempts=1)
        self.assertEqual(list(self.dest.iterdir()), [])
        self.cli(*args, code=1)

    def test_unexpected_working_directory(self):
        self.cli("--live", code=1, outside=True)
        self.assertFalse(self.dest.exists())
        self.assertFalse((self.folder.parent / self.dest.name).exists())

    def test_existing_output_is_preserved(self):
        self.dest.mkdir()
        marker = self.dest / "proof.json"
        marker.write_bytes(b"PRIVATE")
        self.cli("--live", code=1)
        self.assertEqual(marker.read_bytes(), b"PRIVATE")

    def test_modified_input_refused_before_any_run(self):
        for name in ("first_link.py", "example.json"):
            path = self.folder / name
            path.write_bytes(b'print("PRIVATE")')
            self.cli(code=1)
            self.cli("--live", code=1)
            self.assertFalse(self.dest.exists())
            path.write_bytes(self.files["connect/" + name])

    def test_incorrect_callback_does_not_expose_error_text(self):
        text = self.program.read_text(encoding="utf-8")
        for bad in ('raise RuntimeError("PRIVATE")', 'return "wrong"'):
            self.program.write_text(text.replace('return hashlib.sha256(challenge.encode("utf-8")).hexdigest()',
                                                 bad), encoding="utf-8")
            self.cli(code=1)

    def test_cached_code_cannot_replace_the_checked_sdk(self):
        client = self.folder / "first_link.py"
        client.write_bytes(b'raise RuntimeError("PRIVATE")')
        py_compile.compile(str(client), doraise=True, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)
        client.write_bytes(self.files["connect/first_link.py"])
        self.assertEqual(json.loads(self.cli())["source"], "offline-example")

    def test_aliased_sample_is_refused(self):
        os.link(self.folder / "example.json", self.folder / "alias.json")
        self.cli("--live", code=1)
        self.assertFalse(self.dest.exists())


if __name__ == "__main__":
    unittest.main()
