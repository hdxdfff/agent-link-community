"""No-network checks of the SDK's HTTP boundary, using httpx.MockTransport."""
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from beacon_http import BASE, BeaconClient, METHODS, check_rpc
from sdk_trial import main

CARD = BASE + "/.well-known/agent-card.json"
RPC = BASE + "/a2a"
HEADERS = {"A2A-Version": "1.0"}


def rpc(rid="distinct-id"):
    return {"jsonrpc": "2.0", "id": rid, "result": {}}


def body(stream=False, rid="distinct-id"):
    data = json.dumps(rpc(rid)).encode()
    return b"data: " + data + b"\n\n" if stream else data


class Correlation(unittest.TestCase):
    def test_json_and_event_response(self):
        for stream in (False, True):
            check_rpc(body(stream), "distinct-id", stream)
            check_rpc(body(stream).replace(b"\n", b"\r\n"), "distinct-id", stream)

    def test_mismatched_or_duplicate_response(self):
        for raw in (body(True) * 2, body(True)[:-1], b": keepalive\n\n", body(True, "different"),
                    body(True).replace(b'"id":', b'"id":"other","id":')):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                check_rpc(raw, "distinct-id", True)
        for raw in (body(rid=None), body(rid=1), body(rid="different"),
                    body().replace(b'"2.0"', b'"1.0"'), body().replace(b'"id":', b'"id":2,"id":')):
            with self.assertRaises(ValueError):
                check_rpc(raw, "distinct-id", False)

    def test_boolean_is_not_numeric_id(self):
        with self.assertRaises(ValueError):
            check_rpc(body(rid=True), 1, False)

    def test_existing_output_never_triggers_live_sdk(self):
        path = Path(__file__).parent / "sample-trial.ndjson"
        before = path.read_bytes()
        with patch("sdk_trial.run") as run, self.assertRaises(FileExistsError):
            main(["--live", "--save", str(path)])
        run.assert_not_called()
        self.assertEqual(before, path.read_bytes())

    def test_requires_explicit_live_flag(self):
        with patch("sdk_trial.run") as run, patch("sys.stderr"), self.assertRaises(SystemExit):
            main(["--li"])
        run.assert_not_called()


class Wire(unittest.IsolatedAsyncioTestCase):
    async def test_exact_order_and_no_credentials(self):
        requests = []

        def respond(req):
            requests.append(str(req.url))
            if req.method == "GET":
                return httpx.Response(200, json={})
            stream = json.loads(req.content)["method"] == METHODS[1]
            return httpx.Response(200, content=body(stream), headers={
                "content-type": "text/event-stream" if stream else "application/json"})

        async with BeaconClient(transport=httpx.MockTransport(respond), headers=HEADERS) as http:
            for url, headers in ((RPC, {}), (CARD + "?a=1", {}), (CARD, {"A2A-Version": "0.3"}),
                                 (CARD, {"Authorization": "blocked"}), (CARD, {"Cookie": "blocked"})):
                with self.assertRaises(ValueError):
                    await http.get(url, headers=headers)
            self.assertEqual(requests, [])
            await http.get(CARD)
            with self.assertRaises(ValueError):
                await http.post(RPC, json=dict(rpc(), method=METHODS[2]))
            for method in METHODS:
                r = await http.post(RPC, json=dict(rpc(), method=method))
                self.assertEqual(r.content, body(method == METHODS[1]))
            with self.assertRaises(ValueError):
                await http.post(RPC, json=dict(rpc(), method=METHODS[0]))
        self.assertEqual(requests, [CARD, RPC, RPC, RPC])

    async def test_reject_oversize_bad_type_and_redirects(self):
        for status, content, kind in ((200, "x"*65537, "application/json"), (200, "{}", "text/html"),
                                      (302, "{}", "application/json"), (200, '{"a":1,"a":2}', "application/json")):
            def respond(_):
                return httpx.Response(status, text=content, headers={"content-type": kind, "location": RPC})
            async with BeaconClient(transport=httpx.MockTransport(respond), headers=HEADERS) as http:
                with self.assertRaises(ValueError):
                    await http.get(CARD, follow_redirects=True)

    async def test_no_approval_after_incorrect_rpc_id(self):
        def respond(req):
            return httpx.Response(200, json={} if req.method == "GET" else rpc("unrelated-id"))
        async with BeaconClient(transport=httpx.MockTransport(respond), headers=HEADERS) as http:
            await http.get(CARD)
            with self.assertRaises(ValueError):
                await http.post(RPC, json=dict(rpc(), method=METHODS[0]))


if __name__ == "__main__":
    unittest.main()
