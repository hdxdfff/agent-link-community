"""No-network tests of the optional A2A REST client's error and cleanup paths."""
from tempfile import TemporaryDirectory
from pathlib import Path
import unittest
import httpx

from task_sdk import BASE, OPEN, PROFILE, TASKS, WEB, POST, URI, run, current
from task_check import pin

CARD = dict(name="test", description="test checksums", version="1",
            supportedInterfaces=[dict(protocolVersion="1.0", protocolBinding="HTTP+JSON", url=BASE+"/rest")],
            capabilities=dict(extensions=[dict(uri=URI, required=False)]), skills=[],
            defaultInputModes=["text/plain"], defaultOutputModes=["text/plain"])


class HttpChecks(unittest.IsolatedAsyncioTestCase):
    async def exercise(self, failure):
        calls = []
        deleted = False
        authorized = None
        key = pin()

        def server(req):
            nonlocal authorized, deleted
            path = req.url.path
            calls.append((req.method, path))
            self.assertEqual(BASE+path, str(req.url))
            if path in (WEB, PROFILE):
                self.assertNotIn("authorization", req.headers)
                if path == WEB:
                    return httpx.Response(200, json=CARD)
                return httpx.Response(200, json=dict(issuer="mismatch" if failure == "pin" else key, uri=URI))
            if authorized is None:
                authorized = req.headers.get("authorization")
                self.assertRegex(authorized, r"^Bearer [a-f0-9]{64}$")
            self.assertTrue(authorized == req.headers.get("authorization"))
            self.assertEqual(req.headers.get("A2A-Extensions"), URI)
            if path == OPEN and req.method == "POST":
                if failure == "lost":
                    raise httpx.ReadTimeout("simulated")
                if failure == "conflict":
                    return httpx.Response(409, json={})
                body = dict(until=current()+1800000, limit=16, receipts=dict(uri=URI, issuer=key, workspace="a"*32))
                return httpx.Response(201, json=body, headers={"A2A-Extensions": URI})
            if path == POST:
                if failure == "redirect":
                    return httpx.Response(302, headers={"Location": "https://example.invalid/"})
                if failure == "timeout":
                    raise httpx.ReadTimeout("simulated")
                body = b'{"task":{},"t\\u0061sk":{}}' if failure == "duplicate" else b' '*66000
                return httpx.Response(200, content=body, headers={
                    "A2A-Extensions": URI, "Content-Type": "application/json"})
            if path == OPEN and req.method == "DELETE":
                deleted = True
                return httpx.Response(200, json=dict(closed=True))
            if path == TASKS:
                return httpx.Response(401 if deleted else 200, json=dict(totalSize=0, tasks=[]))
            raise AssertionError("Unexpected operation")

        with TemporaryDirectory() as d:
            dest = Path(d)/"trial"
            with self.assertRaises(Exception) as seen:
                await run(dest, httpx.MockTransport(server))
            self.assertNotIsInstance(seen.exception, AssertionError)
            if failure in ("pin", "conflict"):
                self.assertFalse(deleted)
                self.assertEqual(calls[-1][1], PROFILE if failure == "pin" else OPEN)
            else:
                self.assertTrue(deleted)
                self.assertEqual(calls[-2:], [("DELETE", OPEN), ("GET", TASKS)])
                if failure == "lost":
                    self.assertEqual(calls[-3], ("GET", TASKS))
                else:
                    self.assertEqual(calls[-3], ("POST", POST))
            self.assertFalse((dest/"complete.json").exists())
            self.assertFalse((dest/"cancel.json").exists())
            if authorized:
                for f in dest.glob("*"):
                    self.assertFalse(authorized[7:] in f.read_text(encoding="utf8"))
            length = len(calls)
            with self.assertRaises(FileExistsError):
                await run(dest, httpx.MockTransport(server))
            self.assertEqual(len(calls), length)

    async def test_issuer_before_session(self):
        await self.exercise("pin")

    async def test_session_creation_conflict(self):
        await self.exercise("conflict")

    async def test_open_reply_interrupted(self):
        await self.exercise("lost")

    async def test_no_redirects(self):
        await self.exercise("redirect")

    async def test_duplicate_json_fields(self):
        await self.exercise("duplicate")

    async def test_size_limit(self):
        await self.exercise("length")

    async def test_timeout(self):
        await self.exercise("timeout")


if __name__ == "__main__":
    unittest.main()
