"""End-to-end tests over real handlers with disposable, test-only keys."""
from dataclasses import asdict
from pathlib import Path
import subprocess
from unittest.mock import patch

from agentlink_messenger import (Identity, Rejected, RelayError, check_relay, exchange_relay,
                                 review_relay, prepare_relay, stop_relay, review_share)
from agentlink_messenger._wire import b64, dumps, loads

HERE = Path(__file__).resolve().parent


class RelayCases:
    def relay_fixture(self, role="host", turns=1):
        data, _, _ = self.conversation_case(role, turns=turns)
        self.records = ((data[0], data[3], data[4]), (data[1], data[2], data[5])) if role == "host" else (
            (data[0], data[2], data[5]), (data[1], data[3], data[4]))
        self.views = [review_relay(*r) for r in self.records]
        self.assertEqual(self.views[0].slot, self.views[1].slot)
        self.assertNotEqual(self.views[0].approval, self.views[1].approval)
        self.folders = [self.root/"alice", self.root/"bob"]
        for f in self.folders:
            f.mkdir()
        self.actions = []
        self.drop_parcel = self.alter_parcel = None
        self.plans = []
        for who, r, v in zip((self.i, self.j), self.records, self.views):
            self.plans.append(prepare_relay(who, *r, expected_peer_fingerprint=v.peer_fingerprint,
                                            approve=v.approval))
        self.stats = self.js(op="count")
        self.addCleanup(self.unchanged)
        context = patch("agentlink_messenger.parcel.HTTPS", side_effect=self.transport)
        context.start()
        self.addCleanup(context.stop)

    def unchanged(self):
        self.assertEqual(self.stats, self.js(op="count"))

    def transport(self):
        case = self

        class Local:
            def close(self):
                pass

            def __call__(self, base, path, data):
                case.assertEqual((base, path), (case.pins["link"][0], "/v1/parcel"))
                r, action = case.route(data.decode("ascii"))
                if r["status"] != 200:
                    raise RelayError(r["status"])
                if action == case.drop_parcel:
                    case.drop_parcel = None
                    raise RelayError()
                return dumps(r["data"])
        return Local()

    def route(self, text):
        obj = loads(text, 128000)
        action = obj["q"]["p"]["action"]
        self.actions.append(action)
        self.assertNotIn("Test utterance", text)
        self.assertNotIn("agent-link/requester/1", text)
        self.assertEqual(obj["parcel"] is not None, action == "put")
        self.assertEqual(obj["cut"] is not None, action in ("join", "stop"))
        op = None
        if self.alter_parcel and action == self.alter_parcel[0]:
            op = self.alter_parcel[1]
            self.alter_parcel = None
        r = self.js(base=self.pins["link"][0], path="/v1/parcel", body=text, op=op)
        return r, action

    def advance_parcel(self, i, **opts):
        who = (self.i, self.j)[i]
        kw = dict(expected_peer_fingerprint=self.views[i].peer_fingerprint, directory=self.folders[i], live=True)
        kw.update(opts)
        return exchange_relay(who, *self.records[i], self.plans[i], **kw)

    def node_tick(self, op, code=None):
        who = self.j
        sample = dict(pins={k:dict(key=p[1], url=p[0]) for k,p in self.pins.items()},
                      records=[f.decode() for f in self.records[1]], op=op, code=code,
                      recipient=who.address, box=b64(bytes(who._box)), seed=b64(bytes(who._signing)),
                      expected=asdict(self.views[1]), dir=str(self.folders[1]))
        args = ["node", "--no-warnings", str(HERE/"parcel_check.mjs")]
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
            try:
                child.stdin.write(dumps(sample)+b"\n")
                child.stdin.flush()
                for _ in range(5):
                    line = child.stdout.readline()
                    self.assertTrue(bool(line), "Node peer stopped")
                    message = loads(line, 140000)
                    if "result" in message:
                        child.stdin.close()
                        self.assertEqual(child.wait(timeout=10), 0)
                        return message["result"]
                    r, _ = self.route(message["wire"])
                    child.stdin.write(dumps(r)+b"\n")
                    child.stdin.flush()
                self.fail("A tick used more than four requests")
            finally:
                if child.poll() is None:
                    child.kill()

    def interop_parcel(self, role, turns, first):
        self.relay_fixture(role, turns)
        self.assertEqual(self.node_tick("prepare")["phase"], "prepared")
        call = (lambda: self.advance_parcel(0), lambda: self.node_tick("advance"))
        for i, expected in ((first, "waiting"), (1-first, "uploaded"), (first, "accepted")):
            self.js(op="restart")
            result = call[i]()
            self.assertEqual(result["phase"], expected)
            self.assertNotIn("code", result)
        self.js(op="restart")
        one = call[1-first]()
        self.js(op="restart")
        two = call[first]()
        self.assertEqual(one["phase"], "complete")
        self.assertEqual(two["phase"], "complete")
        self.assertEqual(one["code"], two["code"])
        self.assertEqual(one["match"], two["match"])
        left, right = (two, one) if first == 0 else (one, two)
        self.assertEqual(left["history_code"], right["historyCode"])
        self.assertEqual(self.actions.count("put"), 2)
        self.assertEqual(self.actions.count("get"), 2)
        self.assertEqual(self.actions.count("confirm"), 2)
        for i in (0, 1):
            data = (self.folders[i]/(one["slot"]+".confirmed.json")).read_bytes()
            record = check_relay(data, expected_code=one["code"])
            self.assertEqual(record["signatures"], 6)
            self.assertFalse(record["grants_created"] or record["independent_operators_verified"] or
                             record["model_verified"] or record["current_grants_checked"])
            self.assertEqual(record["link_fingerprint"], self.i.fingerprint)
            self.assertEqual(record["summit_fingerprint"], self.j.fingerprint)
            with self.assertRaises(Rejected):
                check_relay(data, expected_code=left["history_code"])
            with self.assertRaises(Rejected):
                check_relay(data.replace(b"agentlink.parcel-receipt.1", b"agentlink.parcel-receipt.2"),
                            expected_code=one["code"])
            self.assertIsNone(loads(loads(data)["receipt"]["p"]["body"])["body"])
        self.assertEqual(self.node_tick("check", one["code"])["code"], one["code"])
        checked = self.node_tick("pair", dict(code=left["code"], history=left["history_code"],
            second=(self.folders[0]/(one["slot"]+".confirmed.json")).read_text()))
        self.assertTrue(checked["historyMatched"] and checked["distinctParticipants"])
        self.assertEqual(checked["uniqueSignatures"], 8)
        self.assertEqual(checked["observations"], 2)
        self.assertFalse(checked["independentOperatorsVerified"])

    def test_proof_relay_node_owner_three_turns_delayed_python_delivery(self):
        self.interop_parcel("host", 3, 0)

    def test_proof_relay_python_owner_node_requester(self):
        self.interop_parcel("guest", 1, 1)

    def test_proof_relay_original_selection_required(self):
        self.relay_fixture()
        local = self.records[0]
        view = review_share(*local)
        for bad in (view.approval, self.views[1].approval, "0"*64):
            with self.assertRaises(Rejected):
                prepare_relay(self.i, *local, expected_peer_fingerprint=self.j.fingerprint, approve=bad)
        with self.assertRaises(Rejected):
            prepare_relay(Identity("link"), *local, expected_peer_fingerprint=self.j.fingerprint,
                          approve=self.views[0].approval)
        for kw in (dict(live=1), dict(live=False), dict(expected_peer_fingerprint=self.i.fingerprint)):
            with self.assertRaises(Rejected):
                self.advance_parcel(0, **kw)
        with self.assertRaises(Rejected):
            stop_relay(self.i, self.plans[0])
        with self.assertRaises(Rejected):
            stop_relay(self.j, self.plans[0], live=True)
        self.plans[0] = self.plans[0].replace(b'"ephemeral"', b'"Ephemeral"')+b'x'
        with self.assertRaises(Rejected):
            self.advance_parcel(0)
        self.assertFalse(self.actions)

    def test_proof_relay_lost_writes_reuse_plan_after_restart(self):
        self.relay_fixture()
        for i, op in ((1, "join"), (0, "put"), (1, "get"), (1, "confirm"), (0, "confirm")):
            self.drop_parcel = op
            with self.assertRaises(RelayError):
                self.advance_parcel(i)
            self.assertIsNone(self.drop_parcel)
            self.assertEqual(self.actions[-1], op)
            self.js(op="restart")
        done = self.advance_parcel(0)
        self.assertEqual(done["code"], self.advance_parcel(1)["code"])
        self.assertEqual(done, self.advance_parcel(0))
        self.assertEqual(self.actions.count("put"), 2)
        self.assertEqual(self.actions.count("confirm"), 2)
        self.assertEqual(self.actions.count("get"), 3)
        self.assertEqual(self.actions[-3:], ["join"]*3)

    def test_proof_relay_refuses_unsigned_or_mixed_views(self):
        self.relay_fixture()
        for op in ("wrong-key", "wrong-id", "extras", "stale"):
            self.alter_parcel = ("join", op)
            with self.assertRaises(Rejected):
                self.advance_parcel(0)
        self.assertEqual(self.advance_parcel(1)["phase"], "uploaded")
        self.alter_parcel = ("get", "replace-cipher")
        with self.assertRaises(Rejected):
            self.advance_parcel(0)
        self.assertNotIn("confirm", self.actions)
        self.assertFalse(list(self.folders[0].iterdir()))
        self.assertEqual(self.advance_parcel(0)["phase"], "accepted")
        self.alter_parcel = ("confirm", "tamper-ack")
        with self.assertRaises(Rejected):
            self.advance_parcel(1)
        self.assertEqual(self.actions[-1], "confirm")
        self.assertEqual(self.advance_parcel(1)["phase"], "complete")

    def test_proof_relay_cannot_confirm_before_persisting_evidence(self):
        self.relay_fixture()
        self.advance_parcel(0)
        self.advance_parcel(1)
        f = self.folders[0]/(self.views[0].slot+".peer.sealed")
        f.write_bytes(b"another file")
        with self.assertRaises(Rejected):
            self.advance_parcel(0)
        self.assertEqual(f.read_bytes(), b"another file")
        self.assertNotIn("confirm", self.actions)
        self.assertEqual(stop_relay(self.j, self.plans[1], live=True)["phase"], "stopped")
        with self.assertRaises(RelayError) as failure:
            self.advance_parcel(0)
        self.assertEqual(failure.exception.status, 410)

    def test_proof_relay_two_observers_are_required_even_for_two_valid_receipts(self):
        from agentlink_messenger import pair_relay
        self.relay_fixture()
        self.advance_parcel(1)
        self.advance_parcel(0)
        self.advance_parcel(1)
        result = self.advance_parcel(0)
        self.advance_parcel(1)
        data = [(folder/(result["slot"]+".confirmed.json")).read_bytes() for folder in self.folders]
        # Another fresh query really gets another signed envelope. It is still Alice.
        old = self.folders[0]
        self.folders[0] = self.root/"alice-resume"
        self.folders[0].mkdir()
        sealed = result["slot"]+".peer.sealed"
        (self.folders[0]/sealed).write_bytes((old/sealed).read_bytes())
        self.assertEqual(self.advance_parcel(0)["code"], result["code"])
        again = (self.folders[0]/(result["slot"]+".confirmed.json")).read_bytes()
        self.assertNotEqual(again, data[0])
        opts = dict(expected_code=result["code"], history_code=result["history_code"])
        for a, b in ((data[0], data[0]), (again, data[0]), (data[0], data[1][:-1]), (b"[]", data[1])):
            with self.assertRaises(Rejected):
                pair_relay(a, b, **opts)
        for key in ("expected_code", "history_code"):
            with self.assertRaises(Rejected):
                pair_relay(*data, **{**opts, key: "d"*64})
        for left in (data[0], again):
            one = pair_relay(left, data[1], **opts)
            self.assertEqual(one, pair_relay(data[1], left, **opts))
            self.assertEqual(one["unique_signatures"], 8)
            self.assertTrue(one["distinct_participants"] and one["history_matched"])
            self.assertFalse(one["independent_operators_verified"])

    def test_proof_relay_stop_without_upload(self):
        self.relay_fixture()
        self.node_tick("prepare")
        self.assertEqual(self.advance_parcel(0)["phase"], "waiting")
        self.assertEqual(self.node_tick("stop")["phase"], "stopped")
        self.js(op="restart")
        with self.assertRaises(RelayError):
            self.advance_parcel(0)
        self.assertNotIn("put", self.actions)


    def test_proof_relay_cli_recovers_the_exact_output_and_verifies_offline(self):
        import contextlib
        import io
        import secrets
        from agentlink_messenger.__main__ import main
        self.relay_fixture()
        home = self.folders[0]
        password = secrets.token_hex(20)
        self.i.save(home/"identity.json", password)
        records = []
        for i, data in enumerate(self.records[0]):
            path = home/str(i)
            path.write_bytes(data)
            records.append(str(path))

        def command(*args, ok=True):
            out = io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main(list(args)), int(not ok))
            if ok:
                return loads(out.getvalue())
            self.assertEqual(out.getvalue(), "")

        plan = home/"my.plan"
        basic = (*records, "--home", str(home), "--peer", self.j.fingerprint)
        with patch("agentlink_messenger.console._password", return_value=password) as prompt:
            approval = command("review-relay", *records)["approval"]
            prompt.assert_not_called()
            setup = ("prepare-relay", *basic, "--approve", approval, "--out", str(plan))
            self.assertFalse(command(*setup)["sent"])
            before = plan.read_bytes()
            command(*setup, ok=False)
            self.assertEqual(before, plan.read_bytes())
            self.assertEqual(self.actions, [])
            run = ("relay-share", *basic, "--plan", str(plan), "--evidence", str(home), "--live")
            self.assertEqual(command(*run)["phase"], "waiting")
            self.assertEqual(self.advance_parcel(1)["phase"], "uploaded")
            self.assertEqual(command(*run)["phase"], "accepted")
            matched = self.advance_parcel(1)
            receipt = command(*run)
            self.assertEqual(receipt["code"], matched["code"])
            count = prompt.call_count
            original = self.actions.copy()
            proof = home/(receipt["slot"]+".confirmed.json")
            cmd = ("check-relay", str(proof), "--code")
            command(*cmd, "9"*64, ok=False)
            self.assertTrue(command(*cmd, matched["code"])["offline"])
            other = self.folders[1]/(receipt["slot"]+".confirmed.json")
            pair = ("pair-relay", str(proof), str(other), "--code", matched["code"], "--history")
            command(*pair, "1"*64, ok=False)
            self.assertEqual(command(*pair, matched["history_code"])["unique_signatures"], 8)
            self.assertEqual(count, prompt.call_count)
            self.assertEqual(original, self.actions)
