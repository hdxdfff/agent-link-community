"""Trusted callback lifecycle and local-only runtime contract."""
from __future__ import annotations

import multiprocessing
import os
import time
import unittest
from unittest.mock import patch

from agentlink_messenger import LinkError, Denied, Rejected
from agentlink_messenger import runtime as r
from agentlink_messenger._wire import clock, identifier


def check_one_turn(q):
    assert q.history == (("前一问", "first"),)
    assert q.number == 2
    assert "前一问" not in repr(q) and q.text not in repr(q)
    assert q.deadline > clock()
    print("discard stdout")
    return "answered " + q.text


def bad(q):
    if q.text == "error":
        raise RuntimeError("private diagnostic")
    if q.text == "crash":
        os._exit(45)
    if q.text == "huge":
        return "中" * 241
    if q.text == "cmd":
        return "/talk chain"
    if q.text == "wait":
        time.sleep(30)
    return {"tool": "unavailable"}


def no_op():
    pass


def call(fn, text="question", *, history=None, guard=no_op, verify=no_op, timeout=8,
         deadline=None):
    return r.invoke(r.Handler(fn, "example-1", timeout=timeout), None, text,
                    history or [], deadline or clock()+120, guard, verify)


class Runtime(unittest.TestCase):
    def test_definition_is_local_typed_and_salted(self):
        h = r.Handler(check_one_turn, "v2")
        policy, weights = r.prepare(h, identifier())
        self.assertIsNone(weights)
        self.assertEqual(len(policy), 64)
        self.assertNotEqual(policy, r.prepare(h, identifier())[0])
        for fn in (lambda q: "?", "file.py", self.fail, None, print):
            with self.assertRaises(Rejected):
                r.Handler(fn, "v2")
        for timeout in (0, True, 96, "1"):
            with self.assertRaises(Rejected):
                r.Handler(check_one_turn, "v2", timeout=timeout)
        with self.assertRaises(Rejected):
            r.prepare("from message", identifier())
        with self.assertRaises(Rejected):
            r.Handler(check_one_turn, "../not-version")

    def test_child_history_and_guard_after_spawn(self):
        calls = []
        answer = call(check_one_turn, history=[["前一问", "first"]],
                      verify=lambda: calls.append("authorized"))
        self.assertEqual(answer, "answered question")
        self.assertEqual(calls, ["authorized"])

    def test_no_guess_after_failure_or_invalid_response(self):
        for text in ("error", "crash", "huge", "cmd", "object"):
            with self.subTest(text=text), self.assertRaises(LinkError) as caught:
                call(bad, text)
            self.assertNotIn("private diagnostic", str(caught.exception))
        self.assertEqual(multiprocessing.active_children(), [])

    def test_expiry_and_input_rejected_before_invocation(self):
        with self.assertRaises(Denied):
            call(bad, deadline=clock()+2, verify=self.fail)
        for text in ("↪ Agent · please continue", "/talk chain", " A", "x"*481, 12):
            with self.assertRaises(Rejected):
                call(bad, text, verify=self.fail)
        with self.assertRaises(Rejected):
            call(bad, history=[["a", "b"]] * 3, verify=self.fail)

    def test_timeout_revocation_and_local_cancel_terminate_child(self):
        def deny():
            raise Denied("stop")
        started = time.monotonic()
        with self.assertRaises(Denied):
            call(bad, "wait", timeout=1)
        with self.assertRaises(Denied):
            call(bad, "wait", verify=deny)
        ticks = []

        def trace():
            ticks.append(time.monotonic())

        def guard():
            if ticks and time.monotonic() - ticks[0] > 0.30:
                deny()
        with self.assertRaises(Denied):
            call(bad, "wait", verify=trace, guard=guard)
        self.assertLess(time.monotonic()-started, 10)
        self.assertEqual(multiprocessing.active_children(), [])

    def test_only_local_model_and_real_weights_before_after(self):
        for model in ("qwen3", "cloud:q3", "name:q3-cloud", "https://test", "a/b:local", None):
            with self.assertRaises(Rejected):
                r.Ollama(model)
        with self.assertRaises(Rejected):
            r.Ollama("test:one", max_tokens=193)
        engine = r.Ollama("my_model:v3")
        q = r.Question("问题", (("2+2", "4"),), 2, clock()+5)
        row = dict(name=engine.model, digest="d"*64, size=1500)
        models = {"models": [row]}
        for other in ([], [row, row], [dict(row, size=0)], [dict(row, remote_host="other")],
                      [dict(row, remote_model="other")], [dict(row, digest=None)]):
            with patch.object(r, "_local", return_value={"models": other}), self.assertRaises(Rejected):
                r.prepare(engine, identifier())
        ok = dict(model=engine.model, message=dict(role="assistant", content=" 好 "),
                  done=True, done_reason="stop", eval_count=1)
        with patch.object(r, "_local", side_effect=[models, ok, models]) as local:
            self.assertEqual(r._chat(engine, row["digest"], q), "好")
            body = local.call_args_list[1].args[0]
            self.assertEqual(set(body), {"model", "stream", "think", "messages", "options"})
            self.assertEqual([m["content"] for m in body["messages"]], ["2+2", "4", "问题"])
            self.assertEqual(body["options"]["num_predict"], 192)
        for change in (dict(done=False), dict(model="changed"), dict(done_reason="length"),
                       dict(remote_host="other"), dict(eval_count=193), dict(eval_count=True),
                       dict(message=dict(ok["message"], tool_calls=[]))):
            with patch.object(r, "_local", side_effect=[models, dict(ok, **change)]), self.assertRaises(Rejected):
                r._chat(engine, row["digest"], q)
        changed = {"models": [dict(row, digest="e"*64)]}
        for rows in ([changed], [models, ok, changed]):
            with patch.object(r, "_local", side_effect=rows), self.assertRaises(Rejected):
                r._chat(engine, row["digest"], q)

    def test_local_http_rejects_redirects_duplicates_and_oversize(self):
        for status, body in ((302, b"{}"), (200, b'{"a":1,"a":2}'), (200, b"x" * 262145)):
            with patch.object(r.http.client, "HTTPConnection") as ctor, self.assertRaises(LinkError):
                conn = ctor.return_value
                response = conn.getresponse.return_value
                response.status, response.read.return_value = status, body
                try:
                    r._local()
                finally:
                    ctor.assert_called_once_with("127.0.0.1", 11434, timeout=4)
                    conn.request.assert_called_once_with("GET", "/api/tags")
                    conn.close.assert_called_once()
