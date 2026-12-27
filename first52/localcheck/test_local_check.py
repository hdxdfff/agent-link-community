"""Receipt readback boundary. Fixtures are local and require no account or live model."""
from copy import deepcopy
from http.client import HTTPConnection
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock

import local_check as app


MODEL = "qwen3:8b"
PROOF = dict(scope="paired", signatures=10, authorization="none", exchange="c3033fc5" * 8)
CLEAN = dict(type="function", name=app.CHECK, description="Read the check.",
             parameters={"type": "object", "properties": {}})
PROMPT, _ = app.question(PROOF)


def request(namespace=app.GROUP, second=False):
    items = [
        {"type": "message", "role": "developer", "content": [{"type": "input_text", "text": "other"}]},
        {"type": "message", "role": "user", "content": [{"type": "input_text", "text": PROMPT}]}
    ]
    if second:
        items.extend([
            dict(type="function_call", name=app.CHECK, namespace=namespace, arguments="{}", call_id="c"),
            dict(type="function_call_output", call_id="c", output="Tool result\n" + app.dump(PROOF))
        ])
    return dict(tools=[dict(type="function", name="unrelated"), dict(type="namespace", name=namespace,
                tools=[deepcopy(CLEAN)])], input=items, model=MODEL, stream=True, client_metadata={"x": True})


def event(rows):
    return b"".join(("data: " + app.dump(x) + "\n\n").encode() for x in rows)


def records():
    f = dict(id="i", call_id="c", type="function_call", name=app.CHECK, arguments="{}", status="completed")
    fields = dict(output_index=0, item_id="i")
    return [
        dict(type="response.created", response={"output": []}),
        dict(type="response.output_item.added", output_index=0, item=dict(f, arguments="", status="in_progress")),
        dict(type="response.function_call_arguments.delta", **fields, delta="{}"),
        dict(type="response.function_call_arguments.done", **fields, arguments="{}"),
        dict(type="response.output_item.done", output_index=0, item=deepcopy(f)),
        dict(type="response.completed", response={"output": [f], "status": "completed"})
    ]


class Handoff(unittest.TestCase):
    def test_unseen_prompts(self):
        p, answer = app.question(PROOF)
        self.assertNotIn(PROOF["exchange"][:8], p)
        self.assertEqual(answer, "CHECK paired 10 none c3033fc5")
        p, answer = app.question(dict(scope="directory-snapshot", authorization="none", signatures=1,
                                      observedAt=1798373306))
        self.assertNotIn("1798373306", p)
        self.assertEqual(answer, "CHECK directory-snapshot 1 none 1798373306")

    def test_two_captured_namespaces_one_verbatim_tool(self):
        for group in app.GROUPS:
            ns, req = app.prepare(request(group), MODEL, PROOF)
            self.assertEqual(ns, group)
            self.assertEqual(req["tools"], [CLEAN])
            self.assertNotIn("other", app.dump(req))
            self.assertNotIn("c3033fc5", app.dump(req))
            self.assertNotIn("client_metadata", req)
            output, call = app.translated(event(records()), ns, True)
            frames = list(app.frames(output))
            self.assertEqual(call, dict(namespace=ns, id="c"))
            for f in [frames[1]["item"], frames[4]["item"], frames[5]["response"]["output"][0]]:
                self.assertEqual(f["namespace"], ns)
                self.assertEqual((f["name"], f["call_id"]), (app.CHECK, "c"))
            same, again = app.prepare(request(group, True), MODEL, PROOF, call)
            self.assertEqual(same, ns)
            self.assertNotIn("tools", again)
            self.assertEqual(again["input"][-1]["output"], app.dump(PROOF))

    def test_edited_or_duplicate_schema(self):
        for change in (
            lambda x: x.append(x[-1]),
            lambda x: x.append(CLEAN),
            lambda x: x[-1].update(name="other"),
            lambda x: x[-1]["tools"].append(CLEAN),
            lambda x: x[-1]["tools"][0].update(name="unrelated"),
            lambda x: x[-1]["tools"][0]["parameters"].update(properties=dict(path={})),
            lambda x: x[-1]["tools"][0]["parameters"].update(required=["path"]),
        ):
            req = request()
            change(req["tools"])
            with self.assertRaises(app.Rejected):
                app.prepare(req, MODEL, PROOF)

    def test_no_fabricated_result(self):
        call = dict(id="c", namespace=app.GROUP)
        for change in (
            lambda x: x[1]["content"][0].update(text="other"),
            lambda x: x[2].update(namespace=app.GROUPS[1]),
            lambda x: x[2].update(name="unrelated"),
            lambda x: x[2].update(arguments='{"x":1}'),
            lambda x: x[3].update(output=app.dump(dict(PROOF, signatures=11))),
            lambda x: x[3].update(call_id="different"),
            lambda x: x.append(x[-1]),
            lambda x: x.pop(2),
            lambda x: x.pop(3),
        ):
            req = request(second=True)
            change(req["input"])
            with self.assertRaises(app.Rejected):
                app.prepare(req, MODEL, PROOF, call)

    def test_no_future_call_in_first_turn(self):
        with self.assertRaises(app.Rejected):
            app.prepare(request(second=True), MODEL, PROOF)

    def test_limits_before_forward(self):
        for arg in (dict(model="else"), dict(stream=False)):
            with self.assertRaises(app.Rejected):
                app.prepare(dict(request(), **arg), MODEL, PROOF)

    def test_ambiguous_input(self):
        for msg in ('{"a":1,"a":1}', '{"x":NaN}', '{"a":{"b":1,"b":2}}'):
            with self.assertRaises(app.Rejected):
                app.parse(msg)


class Frames(unittest.TestCase):
    def test_no_actions_after_check(self):
        with self.assertRaises(app.Rejected):
            app.translated(event(records()), app.GROUP, False)

    def test_changed_function_or_identity(self):
        for change in (dict(name="other"), dict(namespace="other"), dict(type="custom_tool_call"),
                       dict(type="local_shell_call"), dict(call_id=""), dict(id="replacement")):
            for i in (1, 4, 5):
                rows = records()
                (rows[i]["item"] if i < 5 else rows[i]["response"]["output"][0]).update(change)
                with self.assertRaises(app.Rejected, msg=(change, i)):
                    app.translated(event(rows), app.GROUP, True)

    def test_each_arguments_path(self):
        for i in (1, 2, 3, 4, 5):
            rows = records()
            field = rows[i]["item"] if i in (1, 4) else rows[i] if i < 5 else rows[5]["response"]["output"][0]
            field["delta" if i == 2 else "arguments"] = '{"unexpected": true}'
            with self.assertRaises(app.Rejected):
                app.translated(event(rows), app.GROUP, True)

    def test_damaged_stream(self):
        r = records()
        for q in (r[:-1], r[1:], r + [r[-1]], r[:1]+r[2:], r[:3]+r[4:], r[:4]+r[5:],
                  r[:2]+r[1:], r[:5]+r[4:], r[:1] + [dict(type="response.failed")] + r[1:],
                  r[:2]+[dict(r[2], item_id="changed")]+r[3:]):
            with self.assertRaises(app.Rejected):
                app.translated(event(q), app.GROUP, True)

    def test_text_is_not_a_tool_invocation(self):
        done = [records()[0], dict(type="response.completed", response={"output": [], "status": "completed"})]
        with self.assertRaisesRegex(app.Rejected, "skipped"):
            app.translated(event(done), app.GROUP, True)

    def test_inconsistent_event_labels(self):
        for data in (b"event: response.completed\n" + event(records()), event(records())+b"data: [DONE]\n\nx"):
            with self.assertRaises(app.Rejected):
                app.translated(data, app.GROUP, True)


class Boundaries(unittest.TestCase):
    def test_capability_path_host_and_origin(self):
        with patch.object(app, "upstream") as upstream, app.relay(PROOF, MODEL, 11629) as s:
            for path, headers in (
                ("/v1/responses", {}), (s.prefix+"/responses?x", {}),
                (s.prefix + "/responses", {"Origin": "null"}),
                (s.prefix + "/responses", {"Host": "localhost"}),
                (s.prefix + "/responses", {"Content-Type": "text/plain"}),
                (s.prefix + "/responses", {"Content-Encoding": "gzip"}),
            ):
                conn = HTTPConnection(app.HOST, s.server_port, timeout=3)
                try:
                    base = {"Content-Type": "application/json"}
                    conn.request("POST", path, app.dump(request()), {**base, **headers})
                    reply = conn.getresponse()
                    self.assertEqual(reply.status, 400)
                    self.assertEqual(reply.getheader("Connection"), "close")
                    self.assertEqual(reply.getheader("Cache-Control"), "no-store")
                    self.assertEqual(reply.read(), b"")
                finally:
                    conn.close()
            upstream.assert_not_called()
            self.assertEqual(s.requests, 0)

    def test_header_rejection_does_not_wait_for_a_body_or_occupy_the_next_turn(self):
        with patch.object(app, "upstream") as upstream, app.relay(PROOF, MODEL, 11629) as s:
            # Leave the first request short. The serial server must still
            # reject it immediately and serve the next local client.
            first = HTTPConnection(app.HOST, s.server_port, timeout=2)
            second = HTTPConnection(app.HOST, s.server_port, timeout=2)
            try:
                first.putrequest("POST", "/wrong")
                first.putheader("Content-Type", "application/json")
                first.putheader("Content-Length", str(app.LIMIT))
                first.endheaders()
                reply = first.getresponse()
                self.assertEqual(reply.status, 400)
                second.request("POST", "/wrong", b"{}", {"Content-Type": "application/json"})
                again = second.getresponse()
                self.assertEqual((again.status, again.read()), (400, b""))
                self.assertEqual(reply.read(), b"")
            finally:
                first.close()
                second.close()
            upstream.assert_not_called()
            self.assertEqual(s.requests, 0)
            self.assertIsNone(s.error)

    def test_only_after_runtime_checks_and_max_two_requests(self):
        with patch.object(app, "upstream") as upstream, app.Gateway(PROOF, MODEL, 11629) as s:
            with self.assertRaises(app.Rejected):
                s.exchange(request())
            s.ready = True
            s.requests = 2
            with self.assertRaises(app.Rejected):
                s.exchange(request())
            upstream.assert_not_called()

    def test_no_unapproved_provider(self):
        with patch.object(app, "upstream") as upstream:
            for model in ("example", "remote:1", "alt:cloud", "a:b\n", "a@b:1", "a/b:1", "a:1\na=b"):
                with self.assertRaises(app.Rejected):
                    app.model_check(11629, model)
            upstream.assert_not_called()

    def test_local_metadata_required(self):
        t = {"name": MODEL, "size": 34567}
        cases = [([], {}), ([t, t], {}), ([t], {}), ([t], {"capabilities": ["completion"]}),
                 ([t], {"remote_host": "else", "capabilities": ["tools"]}),
                 ([dict(t, remote_model="else")], {"capabilities": ["tools"]})]
        for tags, info in cases:
            with patch.object(app, "upstream", side_effect=[{"models": tags}, info]), self.assertRaises(app.Rejected):
                app.model_check(11629, MODEL)

    def test_policy_is_rechecked(self):
        path = Path.cwd()
        ok = dict(model=MODEL, cwd=str(path), modelProvider="local-reader", sandbox=dict(
                  type="readOnly", networkAccess=False), approvalPolicy="on-request", thread=dict(ephemeral=True))
        app.enforce_policy(ok, path, MODEL)
        for changes in (dict(cwd=str(path.parent)), dict(model="other"), dict(modelProvider="else"),
                        dict(approvalPolicy="never"), dict(thread={}), dict(thread=dict(ephemeral=False)),
                        dict(sandbox={}), dict(sandbox=dict(type="workspaceWrite", networkAccess=False)),
                        dict(sandbox=dict(type="readOnly", networkAccess=True))):
            with self.assertRaises(app.Rejected):
                app.enforce_policy(dict(ok, **changes), path, MODEL)

    def test_no_inherited_credentials(self):
        with patch.dict(os.environ, {"SAMPLE_CREDENTIAL": "sample", "NODE_OPTIONS": "ignored"}):
            env = app.isolation(Path.cwd())
            self.assertNotIn("SAMPLE_CREDENTIAL", env)
            self.assertNotIn("NODE_OPTIONS", env)
            self.assertEqual(env["HOME"], str(Path.cwd()))

    def test_approval_fails_closed(self):
        client = app.Codex.__new__(app.Codex)
        client.put, client.q = Mock(), Mock()
        client.q.get.return_value = dict(id=7, method="item/commandExecution/requestApproval")
        with self.assertRaisesRegex(app.Rejected, "approval_refused"):
            client.receive(app.monotonic()+1)
        self.assertEqual(client.put.call_args.args[0]["error"]["code"], -32601)

    def test_file_bounds(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a"
            path.write_bytes(b"123")
            self.assertEqual(app.regular(path, 3), b"123")
            with self.assertRaises(app.Rejected):
                app.regular(path, 2)
            with self.assertRaises(app.Rejected):
                app.regular(Path(tmp), 32768)

    def test_link_metadata_rejected_before_open(self):
        path = Mock()
        path.lstat.return_value.st_mode = 0o120777
        with patch.object(app.os, "open") as opener, self.assertRaises(app.Rejected):
            app.regular(path, 3)
        opener.assert_not_called()

    def test_no_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "a"
            path.write_bytes(b"123")
            link = path.with_name("link")
            try:
                link.symlink_to(path)
            except OSError as err:
                if getattr(err, "winerror", None) == 1314:
                    self.skipTest("Cannot create a real symbolic link with the current Windows privileges.")
                raise
            with self.assertRaises(app.Rejected):
                app.regular(link, 3)

    def test_changed_bundle(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(app, "ROOT", Path(tmp)):
            (Path(tmp)/app.MCP_FILE).write_bytes(b"sample")
            with self.assertRaisesRegex(app.Rejected, "bundle_changed"):
                app.files(Mock(mode="browser"), Path(tmp))


if __name__ == "__main__":
    unittest.main()
