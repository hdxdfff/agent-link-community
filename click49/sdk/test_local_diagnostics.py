"""Consent boundaries and redacted local diagnostics. No real model or gateway."""
import asyncio
import contextlib
import io
import json
import sys
import time
import unittest
from unittest.mock import patch

import httpx

import agentlink52 as desktop
import agentlink_a2a as bridge
import a2a_local as triage

PRIVATE = "private-body-must-never-appear"


class Trial(unittest.TestCase):
    def setUp(self):
        self.ops = []
        self.model = []
        self.valid = True
        self.text = triage.SAMPLES[0]
        self.until = int(time.time()) + 180
        self.reply = {"response": "billing", "done": True, "model": triage.MODEL, "eval_count": 3}
        self.tag = {"name": triage.MODEL, "size": 1024, "digest": "a"*64}
        self.hook = lambda path: None

    def post(self, cfg, op, **data):
        self.ops.append(op)
        if op == "listen":
            self.until = min(self.until, int(time.time()) + data["seconds"])
            return {"listener":"2"*64, "limit":1, "until":self.until}
        if op == "next":
            return {"job":"1"*64, "until":self.until, "text":self.text}
        if op in ("start","active"):
            if not self.valid:
                raise RuntimeError(PRIVATE)
            return {"active":True, "until":self.until}
        if op == "answer":
            return {"answered":True}
        if op == "finish":
            return {"finished":True}
        raise AssertionError(op)

    def local(self, port):
        async def fixture(request):
            self.model.append(request.url.path)
            custom = self.hook(request.url.path)
            if custom is not None:
                return custom
            if request.url.path == "/api/tags":
                return httpx.Response(200, json={"models":[self.tag]})
            if request.url.path == "/api/show":
                return httpx.Response(200, json={"capabilities":["completion"]})
            return httpx.Response(200, json=self.reply)
        return httpx.AsyncClient(base_url="http://127.0.0.1:11434", transport=httpx.MockTransport(fixture),
                                 trust_env=False, follow_redirects=False)

    def launch(self, *args):
        with patch.object(desktop, "_descriptor", return_value={"grant":"0"*64,"until":self.until}), \
             patch.object(desktop, "_post", side_effect=self.post), \
             patch.object(triage, "_local", side_effect=self.local), \
             patch.object(sys, "argv", ["a2a_local.py",*args]), \
             contextlib.redirect_stderr(io.StringIO()) as err, \
             contextlib.redirect_stdout(io.StringIO()) as out:
            try:
                code = triage.main() or 0
            except (bridge.ExchangeStopped, RuntimeError):
                code = 1
        return code, out.getvalue(), err.getvalue()

    def test_one_shot_rechecks_permission_after_lookup(self):
        def during(path):
            if path == "/api/show" and "next" in self.ops:
                self.valid = False
        self.hook = during
        self.assertNotEqual(self.launch("--serve")[0], 0)
        self.assertIn("next", self.ops)
        self.assertEqual(self.model.count("/api/show"), 2)
        self.assertNotIn("/api/generate", self.model)
        self.assertNotIn("answer", self.ops)

    def record(self, *args, stopped=False):
        code, out, err = self.launch(*args, "--json")
        self.assertEqual(code, int(stopped))
        self.assertEqual(err, "")
        self.assertEqual(len(out.splitlines()), 1)
        row = json.loads(out)
        self.assertEqual(set(row), {"state","stage","reason","modelHttp","generationAttempts",
                                    "generationMs","prepared","desktopConfirmed","elapsedMs"})
        self.assertEqual(row["state"] == "stopped", stopped)
        for value in [PRIVATE, *triage.SAMPLES, *triage.LABELS, "127.0.0.1", "11434", "a"*64, "1"*64]:
            self.assertNotIn(value, out)
        for key in ("generationMs", "elapsedMs", "generationAttempts", "prepared"):
            self.assertIs(type(row[key]), int)
            self.assertGreaterEqual(row[key], 0)
        if stopped:
            self.assertIsNone(row["desktopConfirmed"])
        return row

    def test_doctor_no_claim_or_generate(self):
        row = self.record("--doctor")
        self.assertEqual(row["state"], "ready")
        self.assertEqual(self.ops, [])
        self.assertEqual(self.model, ["/api/tags","/api/show"])
        self.assertEqual((row["generationAttempts"], row["desktopConfirmed"]), (0,0))

    def test_normal_single(self):
        row = self.record("--serve")
        self.assertEqual(row["state"], "answered")
        self.assertEqual(row["desktopConfirmed"], 1)
        self.assertEqual((row["generationAttempts"],row["prepared"]), (1,1))
        self.assertEqual(self.ops.count("answer"),1)

    def test_session_limit(self):
        row = self.record("--listen","1","120")
        self.assertEqual(row["state"], "limit")
        self.assertEqual(row["desktopConfirmed"], 1)
        self.assertEqual(self.ops.count("answer"),1)
        self.assertEqual(self.ops[-1],"finish")

    def test_model_switch_during_wait(self):
        def switch(path):
            if path=="/api/tags" and "next" in self.ops:
                self.tag["digest"] = "b"*64
        self.hook=switch
        row=self.record("--listen","1","120",stopped=True)
        self.assertEqual(row["reason"], "model_changed")
        self.assertEqual(row["generationAttempts"], 0)
        self.assertNotIn("answer",self.ops)
        self.assertEqual(self.ops[-1],"finish")

    def test_session_rechecks_permission_after_lookup(self):
        def during(path):
            if path=="/api/show" and "start" in self.ops:
                self.valid=False
        self.hook=during
        row=self.record("--listen","1","120",stopped=True)
        self.assertEqual(row["reason"], "permission")
        self.assertEqual(row["generationAttempts"], 0)
        self.assertNotIn("/api/generate", self.model)
        self.assertNotIn("answer",self.ops)
        self.assertEqual(self.ops[-1],"finish")

    def test_invalid_input_no_model_request(self):
        self.text=PRIVATE
        row=self.record("--serve", stopped=True)
        self.assertEqual(row["reason"], "input_policy")
        self.assertEqual(self.model, ["/api/tags","/api/show"])
        self.assertNotIn("answer",self.ops)

    def test_incomplete_reply(self):
        self.reply["response"]=PRIVATE
        row=self.record("--serve", stopped=True)
        self.assertEqual(row["reason"], "model_result")
        self.assertEqual(row["generationAttempts"], 1)
        self.assertEqual(row["prepared"],0)
        self.assertNotIn("answer",self.ops)

    def test_http_499_has_to_be_observed(self):
        self.hook=lambda path: httpx.Response(499, text=PRIVATE) if path=="/api/generate" else None
        row=self.record("--serve",stopped=True)
        self.assertEqual(row["reason"], "model_http")
        self.assertEqual(row["modelHttp"],499)
        self.assertEqual(row["generationAttempts"],1)
        self.assertEqual(self.model.count("/api/generate"),1)
        self.assertNotIn("answer",self.ops)

    def test_connection_loss_is_not_guessed_http_status(self):
        def fail(path):
            if path=="/api/generate":
                raise httpx.ReadError(PRIVATE)
        self.hook=fail
        row=self.record("--serve",stopped=True)
        self.assertEqual(row["reason"],"model_transport")
        self.assertIsNone(row["modelHttp"])
        self.assertEqual(self.model.count("/api/generate"),1)
        self.assertNotIn("answer",self.ops)

    def test_preflight_rejections_no_grant(self):
        cases=[
            (httpx.ConnectError(PRIVATE),"model_unreachable"),
            (httpx.ReadTimeout(PRIVATE),"model_timeout"),
            (httpx.Response(200, json={"models":[]}),"model_missing"),
            (httpx.Response(200, json={"models":[self.tag,self.tag]}),"model_missing"),
            (httpx.Response(200, json={"models":[dict(self.tag,remote_host=PRIVATE)]}),"remote_model"),
            (httpx.Response(200, json={"models":[dict(self.tag,digest=PRIVATE)]}),"bad_response"),
            (httpx.Response(200, json={"models":[dict(self.tag,size=True)]}),"bad_response"),
            (httpx.Response(200, json={"error":PRIVATE}),"bad_response"),
            (httpx.Response(200, json={"x":PRIVATE*(512*1024//len(PRIVATE)+1)}),"bad_response"),
            (httpx.Response(200, headers={"Content-Type":"application/json"},content=b'{"models":[],"models":[]}'),"bad_response"),
            (httpx.Response(200, headers={"Content-Type":"application/json"},content=b'{"models":NaN}'),"bad_response"),
            (httpx.Response(302,headers={"location":"https://invalid.invalid/"+PRIVATE}),"model_http")
        ]
        for response, reason in cases:
            with self.subTest(reason=reason):
                def simulate(path):
                    if isinstance(response, Exception):
                        raise response
                    return response if path=="/api/tags" else None
                self.hook=simulate
                self.assertEqual(self.record("--serve",stopped=True)["reason"],reason)
        self.assertEqual(self.ops,[])
        self.assertNotIn("/api/generate",self.model)

    def test_non_completion_model_rejected(self):
        self.hook=lambda path: httpx.Response(200,json={"capabilities":["embedding"]}) if path=="/api/show" else None
        self.assertEqual(self.record("--serve",stopped=True)["reason"], "model_capability")
        self.assertEqual(self.ops,[])

    def test_permission_change_after_generation(self):
        def pause(path):
            if path=="/api/generate":
                self.valid=False
        self.hook=pause
        row=self.record("--serve", stopped=True)
        self.assertEqual(row["reason"], "permission")
        self.assertEqual(row["generationAttempts"],1)
        self.assertEqual(row["prepared"],0)
        self.assertNotIn("answer",self.ops)

    def test_ambiguous_delivery_is_not_another_generation(self):
        orig=self.post
        def drop(cfg,op,**kw):
            if op=="answer":
                self.ops.append(op)
                raise ConnectionResetError(PRIVATE)
            return orig(cfg,op,**kw)
        self.post=drop
        with patch.object(desktop.time, "sleep"):
            row=self.record("--serve",stopped=True)
        self.assertEqual(row["reason"],"handoff")
        self.assertEqual(row["prepared"],1)
        self.assertEqual(row["generationAttempts"],1)
        self.assertEqual(self.ops.count("answer"),2)
        self.assertEqual(self.model.count("/api/generate"),1)

    def test_unexpected_details_do_not_appear_in_human_output(self):
        def fail(path):
            raise OSError(PRIVATE)
        self.hook=fail
        code,out,err=self.launch("--doctor")
        self.assertEqual(code,1)
        self.assertEqual(out,"")
        self.assertIn("Stopped.",err)
        self.assertNotIn(PRIVATE,err)

    def test_status_does_not_authorize_or_release(self):
        with patch.object(bridge,"serve_cancellable") as server, self.assertRaises(TypeError):
            bridge.serve_executor_factory_once(lambda a:None,allow=lambda x:True,
                                               release=lambda x,y:True,status={})
        server.assert_not_called()


class Observation(unittest.IsolatedAsyncioTestCase):
    async def test_timer_before_clock_tick_still_means_deadline(self):
        from test_agentlink_a2a import Example
        agent = Example("block")
        status = bridge.ExecutionStatus()
        real = asyncio.wait_for
        async def early_tick(awaitable, timeout):
            if timeout > 3:
                awaitable.close()
                raise asyncio.TimeoutError
            return await real(awaitable,timeout)
        with patch.object(bridge.asyncio,"wait_for",early_tick), self.assertRaises(bridge.ExchangeStopped):
            await bridge._run(agent,"x",lambda:True,10,.005,status=status)
        self.assertEqual(status.stage,"deadline")
        self.assertEqual(agent.interrupted,1)
        self.assertEqual(status.prepared,0)

    async def test_permission_transport_timeout_does_not_mean_deadline(self):
        from test_agentlink_a2a import Example
        agent = Example("block")
        status = bridge.ExecutionStatus()
        def inactive():
            raise TimeoutError(PRIVATE)
        with self.assertRaises(bridge.ExchangeStopped) as result:
            await bridge._run(agent,"x",inactive,10,.005,status=status)
        self.assertNotIn(PRIVATE,str(result.exception))
        self.assertEqual(status.stage,"permission")
        self.assertEqual(agent.interrupted,1)
        self.assertEqual(status.prepared,0)

    async def test_time_limit_and_revocation_are_distinct(self):
        from test_agentlink_a2a import Example
        for expected,budget in [("deadline",.04),("permission",2)]:
            status=bridge.ExecutionStatus()
            agent=Example("block")
            with self.assertRaises(bridge.ExchangeStopped):
                await bridge._run(agent,"x",lambda:expected=="deadline",budget,.005,status=status)
            self.assertEqual(status.stage,expected)
            self.assertEqual(agent.interrupted,1)
            self.assertEqual(status.prepared,0)

    async def test_missing_callback_cannot_generate(self):
        called=[]
        async def installed(*a):
            called.append("metadata")
            return "a"*64
        with patch.object(triage,"_installed",side_effect=installed), patch.object(triage,"_read") as call:
            with self.assertRaises(ValueError):
                await bridge._run(triage.LocalTriage(11434),triage.SAMPLES[0],lambda:True,2)
        self.assertEqual(called,["metadata"])
        call.assert_not_called()


if __name__ == "__main__":
    unittest.main()
