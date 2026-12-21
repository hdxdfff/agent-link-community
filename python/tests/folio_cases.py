"""Local-only controls for receipt exchanges. Runs two actual SQLite relays."""
from pathlib import Path
from unittest.mock import patch

from agentlink_messenger import Denied, RelayError, Rejected
from agentlink_messenger._wire import clock, dumps, loads
from agentlink_messenger.folio import review_folio, verify_folio_pair, match_folio_pairs
from agentlink_messenger.folio_session import FolioSession


class FolioCases:
    def folio_fixture(self, *, prepare=True, turns=3, collect=False):
        for n in ("folio", "folio_session", "folio_collect", "receipt", "acceptance"):
            mock = patch("agentlink_messenger." + n + ".PINS", self.pins)
            mock.start()
            self.addCleanup(mock.stop)
        self.assertTrue(self.js(op="independent-clock"))
        a, b = self.finish()
        self.allow_delivery = True
        self.records = [[a.receipt.to_bytes()], [b.receipt.to_bytes()]]
        left = self.one.contacts.open("away")
        right = self.two.contacts.open("base")
        self.contacts = left, right
        old = left.allow(seconds=600)
        left.revoke(revision=old.rev)
        grants = [x.allow(seconds=600) for x in self.contacts]
        self.assertNotEqual(grants[0].rev, grants[1].rev)
        boxes = [x.mailbox(expected_grant=g) for x, g in zip(self.contacts, grants)]
        for step in range(turns):
            i = step % 2
            j = 1-i
            text = "Test utterance #"+str(step)
            mid = self.contacts[i].send(text, key="msg-"+str(step), expected_grant=grants[i]).id
            boxes[j].sync(store_and_ack=True)
            delivery = boxes[j].take(mid)
            self.assertEqual(delivery.message.value, text)
            delivery.finish()
            self.records[j].append(boxes[j].acceptance(mid).to_bytes())
            self.records[i].append(self.contacts[i].status(mid).to_bytes())
        if collect:
            self.collect_controls(grants)
        for i in range(2):
            self.records[i].append(self.contacts[i].revoke_with_receipt(expected_grant=grants[i]).to_bytes())
        self.views = [review_folio(r) for r in self.records]
        self.assertEqual(self.views[0].slot, self.views[1].slot)
        self.assertNotEqual(self.views[0].approval, self.views[1].approval)
        self.actions = []
        self.drop_parcel = self.alter_parcel = None
        self.one._request = self.two._request = self.folio_transport
        now = len(self.calls)
        if prepare:
            self.x, self.y = self.folio_prepare(0), self.folio_prepare(1)
        self.assertEqual((len(self.calls), self.actions), (now, []))

    def folio_transport(self, base, path, data):
        if path == "/v1/parcel":
            return self.transport()(base, path, data)
        return self.request(base, path, data)

    def folio_prepare(self, i, **overrides):
        v = self.views[i]
        kwargs = dict(expected_peer_fingerprint=v.peer_fingerprint, approve=v.approval)
        kwargs.update(overrides)
        return FolioSession.prepare((self.one, self.two)[i], ("away", "base")[i], self.records[i], **kwargs)

    def folio_reopen(self):
        self.one.close()
        self.one = self.client(self.i, "one")
        self.one._request = self.folio_transport
        self.x = FolioSession(self.one, self.views[0].slot)

    def folio_ready(self):
        self.assertEqual(self.x.advance(live=True)["phase"], "waiting")
        self.assertEqual(self.y.advance(live=True)["phase"], "uploaded")

    def folio_finish(self):
        self.assertEqual(self.x.advance(live=True)["phase"], "accepted")
        with self.assertRaises(Rejected):
            self.x.export()
        self.assertEqual(self.y.advance(live=True)["phase"], "complete")
        self.assertEqual(self.x.advance(live=True)["phase"], "complete")
        a, b = self.x.export(), self.y.export()
        self.assertNotEqual(a, b)
        code = self.y.status()["code"]
        self.assertEqual(self.x.status()["code"], code)
        return a, b, code

    def test_folio_pair_restart_after_lost_confirmation(self):
        self.folio_fixture()
        self.stats = self.js(op="count")
        self.folio_ready()
        self.drop_parcel = "confirm"
        with self.assertRaises(RelayError):
            self.x.advance(live=True)
        self.assertEqual(self.x.status()["phase"], "checked")
        self.assertTrue(self.js(op="restart"))
        self.folio_reopen()
        a, b, code = self.folio_finish()
        before = len(self.actions)
        self.assertEqual(self.x.advance(live=True)["phase"], "complete")
        self.assertEqual(before, len(self.actions))
        self.assertEqual([self.actions.count(k) for k in ("put", "get", "confirm")], [2, 2, 2])
        for raw, home in ((a, "link"), (b, "summit")):
            result = verify_folio_pair(raw, expected_code=code)
            self.assertEqual((result["observer"], result["signatures"]), (home, 45))
        result = match_folio_pairs(b, a, expected_code=code)
        self.assertEqual((result["entries"], result["matched"], result["observers"]), (10, 3, 2))
        self.assertFalse(any(result[k] for k in ("liveGrantChecked", "executionConfirmed", "operatorsVerified")))
        for x, y, c in ((a, a, code), (b, b, code), (a, b, "0"*64)):
            with self.assertRaises(Rejected):
                match_folio_pairs(x, y, expected_code=c)
        self.x.clear(confirm_slot=self.x.slot)
        with self.assertRaises(Rejected):
            self.x.status()
        self.assertEqual(self.y.export(), b)
        self.unchanged()

    def test_folio_preview_rejects_malformed_mixed_or_repeated_inputs(self):
        self.folio_fixture(prepare=False)
        r, z = self.records
        bad = loads(r[1])
        bad["receipt"]["sig"] = loads(z[1])["receipt"]["sig"]
        for rows in ([], [None]*4, [b"{}"]*4, [b"[]"]*4, [b"null"]*4, r[:-1], r[1:],
                     r+[r[1]], r[:1]+[z[1]]+r[2:], r[:1]+[dumps(bad)]+r[2:],
                     r[:1]+[b" "+r[1]]+r[2:], r+[b"x"*12_289], r*3,
                     [r[0], r[1], r[3], r[-1]], [*r[:-1], z[-1]]):
            with self.assertRaises(Rejected):
                review_folio(rows)
        self.assertEqual(review_folio(r[::-1]), self.views[0])
        for args in (dict(approve=self.views[1].approval), dict(approve=None),
                     dict(expected_peer_fingerprint=self.i.fingerprint)):
            with self.assertRaises(Rejected):
                self.folio_prepare(0, **args)
        with self.assertRaises(Rejected):
            FolioSession.prepare(self.two, "base", r, approve=self.views[0].approval,
                                 expected_peer_fingerprint=self.views[0].peer_fingerprint)
        self.assertEqual(self.actions, [])

    def test_folio_expiry_and_explicit_live(self):
        self.folio_fixture()
        x = self.x
        for f in (x.stop, x.advance, x.reconcile):
            for consent in (1, False, "true"):
                with self.assertRaises(Rejected):
                    f(live=consent)
        with self.assertRaises(Rejected):
            self.folio_prepare(0)
        with self.assertRaises(Rejected):
            x.clear(confirm_slot=x.slot)
        with self.assertRaises(Rejected):
            x.export()
        with patch("agentlink_messenger.folio_session.clock", return_value=x.status()["until"]):
            self.assertEqual(x.advance(live=True)["phase"], "expired")
            self.assertEqual(x.stop(live=True)["phase"], "expired")
            with self.assertRaises(Rejected):
                x.clear(confirm_slot="bad")
            x.clear(confirm_slot=x.slot)
        self.assertEqual(self.actions, [])

    def test_folio_recheck_before_upload_and_after_revoke(self):
        self.folio_fixture()
        self.x.advance(live=True)
        contact = self.contacts[1]
        def trip(*args):
            result = self.folio_transport(*args)
            if args[1] == "/v1/parcel":
                self.new_grant = contact.allow(seconds=900)
            return result
        self.two._request = trip
        with self.assertRaises(Denied):
            self.y.advance(live=True)
        self.two._request = self.folio_transport
        self.assertEqual(contact.grant(), self.new_grant)
        contact.revoke(revision=self.new_grant.rev)
        with self.assertRaises(Denied):
            self.y.advance(live=True)
        self.assertEqual(self.actions, ["join", "join"])
        self.assertEqual(self.y.stop(live=True)["phase"], "stopped")
        with self.assertRaises(RelayError):
            self.x.advance(live=True)
        self.assertNotIn("put", self.actions)

    def test_folio_removed_pin_and_reopened_link(self):
        self.folio_fixture()
        self.folio_ready()
        self.one.contacts.forget("away", expected_fingerprint=self.j.fingerprint)
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        self.contacts[0].allow(seconds=600)
        with self.assertRaises(RelayError) as ex:
            self.y.advance(live=True)
        self.assertEqual(ex.exception.status, 403)
        self.assertEqual(self.x.stop(live=True)["phase"], "stopped")
        self.assertEqual(self.actions.count("put"), 1)
        self.assertNotIn("get", self.actions)

    def test_folio_missing_get_response_and_tampered_relay(self):
        self.folio_fixture()
        self.folio_ready()
        self.drop_parcel = "get"
        with self.assertRaises(RelayError):
            self.x.advance(live=True)
        for what in (("join", "wrong-key"), ("get", "replace-cipher")):
            self.alter_parcel = what
            with self.assertRaises(Rejected):
                self.x.advance(live=True)
            self.assertNotIn("confirm", self.actions)
        self.folio_reopen()
        self.alter_parcel = ("confirm", "tamper-ack")
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        self.assertEqual(self.x.status()["phase"], "checked")
        self.folio_finish()
        self.assertEqual(self.actions.count("put"), 2)
        self.assertEqual(self.actions.count("confirm"), 2)

    def test_folio_stopped_race_and_no_duplicate(self):
        self.folio_fixture()
        self.folio_ready()
        self.assertEqual(self.x.advance(live=True)["phase"], "accepted")
        self.assertEqual(self.y.advance(live=True)["phase"], "complete")
        with self.assertRaises(RelayError) as ex:
            self.x.stop(live=True)
        self.assertEqual(ex.exception.status, 409)
        self.folio_reopen()
        self.assertEqual(self.x.status()["phase"], "stopping")
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        self.assertEqual(self.x.reconcile(live=True)["phase"], "complete")
        self.assertEqual(self.actions[-2:], ["stop", "join"])
        self.assertEqual([self.actions.count(k) for k in ("put", "get", "confirm")], [2]*3)

    def test_folio_lost_stop_reply_cannot_resume(self):
        self.folio_fixture()
        self.folio_ready()
        self.drop_parcel = "stop"
        with self.assertRaises(RelayError):
            self.x.stop(live=True)
        self.folio_reopen()
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        with self.assertRaises(RelayError):
            self.y.advance(live=True)
        self.assertEqual(self.x.status()["phase"], "stopping")
        self.assertEqual(self.actions.count("put"), 1)
        self.assertNotIn("get", self.actions)

    def test_folio_busy_and_concurrent_stop(self):
        self.folio_fixture()
        other = self.client(self.i, "one")
        other._request = self.folio_transport
        copy = FolioSession(other, self.x.slot)
        self.folio_ready()
        def race(base, path, data):
            if path == "/v1/parcel":
                self.assertTrue(copy.status()["busy"])
                with self.assertRaises(Rejected):
                    copy.advance(live=True)
                result = self.folio_transport(base, path, data)
                self.assertEqual(copy.stop(live=True)["phase"], "stopped")
                return result
            return self.folio_transport(base, path, data)
        self.one._request = race
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        self.assertEqual(self.x.status()["phase"], "stopped")
        self.assertEqual(self.actions.count("put"), 1)
        self.assertNotIn("get", self.actions)

    def test_folio_journal_sealed_and_wrong_vault(self):
        self.folio_fixture()
        db = self.one._db.db
        row = db.execute("SELECT sealed FROM folio_exchanges").fetchone()[0]
        for field in (self.i.address, self.j.address, self.views[0].approval, self.views[0].slot, "agentlink.meet.1"):
            self.assertNotIn(field.encode(), row)
        stranger = self.client(self.j, "new")
        with self.assertRaises(Rejected):
            FolioSession(stranger, self.x.slot).status()
        db.execute("UPDATE folio_exchanges SET sealed=?", (row[:-1]+bytes([row[-1]^1]),))
        with self.assertRaises(Rejected):
            self.x.advance(live=True)
        self.assertFalse(self.actions)

    def collect_controls(self, grants):
        from agentlink_messenger import collect_folio
        count = len(self.calls)
        owner, peer = self.records
        ids = [loads(v)["query"]["p"]["target"] for v in owner[1:]]
        def run(raw, **kwargs):
            return collect_folio(self.one, "away", raw, revision=grants[0].rev, live=True, **kwargs)
        for bad in ([], [ids[0]], [ids[0], ids[0]], ids[:1]+["0"*32], [ids[0], ids[2]]):
            with self.assertRaises(Rejected):
                run(owner[0], message_ids=bad)
        with self.assertRaises(Rejected):
            run(peer[0], all_messages=True)
        with self.assertRaises(Rejected):
            collect_folio(self.one, "away", owner[0], revision=grants[0].rev, all_messages=True)
        self.assertEqual(count, len(self.calls))
        left = run(owner[0], message_ids=ids)
        right = collect_folio(self.two, "base", peer[0], revision=grants[1].rev, all_messages=True, live=True)
        self.assertEqual(len(left), len(right))
        # Run the shipping parser and file writer against the actual fixture relays.
        from agentlink_messenger.__main__ import main
        from contextlib import redirect_stdout, redirect_stderr, nullcontext
        import io
        folder = self.root/"collection"
        cli_home = self.root/"cli-home"
        cli_home.mkdir()
        (cli_home/"journal.sqlite").touch()
        meeting = self.root/"operator.meet.json"
        meeting.write_bytes(owner[0])
        command = ["folio", "collect", "--with", "away", "--home", str(cli_home), "--meeting", str(meeting),
                   "--revision", str(grants[0].rev), "--out", str(folder), "--all", "--live"]
        with patch("agentlink_messenger.console._password", return_value=""), \
                patch("agentlink_messenger.folio_console.Identity.load", return_value=self.i), \
                patch("agentlink_messenger.folio_console.Messenger", return_value=nullcontext(self.one)), \
                redirect_stdout(io.StringIO()) as stdout, redirect_stderr(io.StringIO()):
            self.assertEqual(main(command), 0)
            self.assertEqual(loads(stdout.getvalue())["saved"], len(left))
            self.assertEqual(main(command), 1)
        self.assertEqual({p.name for p in folder.iterdir()}, set(left))
        self.assertTrue(all(b"Test utterance" not in f.read_bytes() for f in folder.iterdir()))
        left = {p.name: p.read_bytes() for p in folder.iterdir()}
        self.assertTrue(all(v["p"]["kind"] in ("status", "contact.readback", "grant")
                            for v in self.calls[count:]))
        self.records = [list(d.values()) for d in (left, right)]

    def test_folio_collect_same_grant_before_both_withdrawals(self):
        self.folio_fixture(collect=True)
        self.folio_ready()
        self.folio_finish()

    def check_folio_node(self, a, b, code):
        import json
        import subprocess
        payload = dumps(dict(pins={h: dict(key=value[1]) for h, value in self.pins.items()},
                             first=a.decode(), second=b.decode(), code=code))
        script = Path(__file__).with_name("folio_check.mjs")
        data = json.loads(subprocess.check_output(["node", "--no-warnings", str(script)], input=payload, timeout=30))
        self.assertEqual(data["result"], match_folio_pairs(a, b, expected_code=code))
        for v, js in zip(self.views, data["reviews"]):
            self.assertEqual(js, dict(approval=v.approval, slot=v.slot, selected=v.selected_digest,
                                      entries=len(v.messages)+2))
        return data["result"]

    def test_folio_two_clients_same_approvals_and_maximum_window(self):
        self.folio_fixture(turns=8, collect=True)
        self.folio_ready()
        a, b, code = self.folio_finish()
        result = self.check_folio_node(a, b, code)
        self.assertEqual((result["checksPerFile"], result["matched"]), (85, 8))
        d = loads(a, 150000)
        d["link"][0] += "\n"
        e = loads(a, 150000)
        e["receipt"] = loads(b, 150000)["receipt"]
        f = loads(a, 150000)
        f["link"][2] = f["link"][1]
        g = loads(a, 150000)
        g["link"], g["summit"] = g["summit"], g["link"]
        for raw in (b"[]", b"null", b"{", b"{}", a+b" ", a+a, a[:300], a.replace(b'"link":', b'"link":[],"link":', 1),
                    dumps(d), dumps(e), dumps(f), dumps(g), 1, None, b"x"*150001):
            with self.assertRaises(Rejected):
                verify_folio_pair(raw)

    def test_folio_cli_offline_preview_advance_restart_and_save(self):
        from contextlib import nullcontext, redirect_stdout, redirect_stderr
        import io
        import json
        from agentlink_messenger.__main__ import main
        self.folio_fixture(turns=2, prepare=False)
        vault = self.root/"vault"
        vault.mkdir()
        (vault/"journal.sqlite").touch()
        files = self.root/"selected"
        files.mkdir()
        for n, item in enumerate(self.records[0]):
            (files/f"{n}.json").write_bytes(item)
        def cli(cmd, *args, rc=0):
            stdout, stderr = io.StringIO(), io.StringIO()
            with redirect_stdout(stdout), redirect_stderr(stderr):
                actual = main(["folio", cmd, *map(str, args)])
            self.assertEqual(actual, rc, stderr.getvalue())
            self.assertNotIn(self.i.address, stdout.getvalue()+stderr.getvalue())
            self.assertNotIn(self.j.address, stdout.getvalue()+stderr.getvalue())
            if rc == 0:
                return json.loads(stdout.getvalue())
            self.assertEqual(stdout.getvalue(), "")
        local = ["--home", vault]
        view = cli("review", files)
        self.assertEqual(view["slot"], self.views[0].slot)
        self.assertEqual(view["approval"], self.views[0].approval)
        saved = self.root/"joint.folio-pair.json"
        args = [*local, "--slot", view["slot"]]
        with patch("agentlink_messenger.console._password", return_value=""), \
                patch("agentlink_messenger.folio_console.Identity.load", return_value=self.i), \
                patch("agentlink_messenger.folio_console.Messenger", side_effect=lambda *a, **kw: nullcontext(self.one)):
            start = [files, *local, "--with", "away", "--peer", self.j.fingerprint, "--approve"]
            cli("prepare", *start, self.views[1].approval, rc=1)
            self.assertEqual(cli("prepare", *start, view["approval"])["phase"], "prepared")
            self.assertEqual(cli("status", *args)["phase"], "prepared")
            self.assertEqual(self.actions, [])
            cli("advance", *args, "--live", "--wait", "301", rc=1)
            self.assertEqual(self.actions, [])
            self.assertEqual(cli("advance", *args, "--live")["phase"], "waiting")
            self.y = self.folio_prepare(1)
            self.y.advance(live=True)
            self.assertEqual(cli("advance", *args, "--live")["phase"], "accepted")
            cli("export", *args, "--out", saved, rc=1)
            self.assertFalse(saved.exists())
            self.y.advance(live=True)
            self.folio_reopen()
            code = cli("advance", *args, "--live")["code"]
            exported = cli("export", *args, "--out", saved)
            self.assertEqual(exported["signatures"], 37)
            cli("export", *args, "--out", saved, rc=1)
            self.assertTrue(cli("clear", *args, "--forget-local-copy")["cleared"])
        opposite = self.root/"other.json"
        opposite.write_bytes(self.y.export())
        cli("verify", saved, opposite, rc=1)
        cli("verify", saved, saved, "--expect", code, rc=1)
        cli("verify", saved, "--expect", "0"*64, rc=1)
        self.assertEqual(cli("verify", saved)["observer"], "link")
        self.assertEqual(cli("verify", opposite, saved, "--expect", code)["observers"], 2)
        self.assertEqual(self.check_folio_node(saved.read_bytes(), opposite.read_bytes(), code)["matched"], 2)

    def test_folio_cli_wait_budget(self):
        from agentlink_messenger.folio_console import _advance
        from unittest.mock import Mock
        now = clock()
        fields = {"phase": "waiting", "until": now+600}
        s = Mock()
        s.advance.return_value = fields
        with patch("agentlink_messenger.folio_console.time.sleep") as sleeper:
            _advance(s, 300, True)
            self.assertEqual((s.advance.call_count, sleeper.call_count), (10, 9))
            s.reset_mock()
            s.advance.return_value = dict(fields, until=now+2)
            _advance(s, 300, True)
            self.assertEqual(s.advance.call_count, 1)
            s.advance.side_effect = RelayError(429)
            with self.assertRaises(RelayError):
                _advance(s, 300, True)
            self.assertEqual(s.advance.call_count, 2)
