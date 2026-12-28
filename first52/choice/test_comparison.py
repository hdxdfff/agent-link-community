"""Choice + actual Messenger handlers in isolation. No public requests or model calls."""
import contextlib
from functools import partial
import io
import os
from pathlib import Path
import shutil
import sys
import unittest
from unittest.mock import patch
from nacl.exceptions import CryptoError

import agent_link_pair as b
from agentlink_messenger import Handler, RelayError, Rejected, pair_relay

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]/"python"/"tests"))
try:
    import test_meetings as fixture
    from test_service import bounded_answer
finally:
    sys.path.pop(0)


@unittest.skipUnless(shutil.which("node"), "Node runs the isolated relay fixture")
class Bilateral(unittest.TestCase):
    def setUp(self):
        self.ctx = contextlib.ExitStack()
        self.addCleanup(self.ctx.close)
        self.ctx.enter_context(contextlib.redirect_stdout(io.StringIO()))
        self.case = c = fixture.Introduction()
        self.addCleanup(c.doCleanups)
        c.setUp()
        c.actions = []
        c.drop_parcel = c.alter_parcel = None
        self.api = (c.one, c.two)
        self.person = (c.i, c.j)
        self.home = (c.root/"visitor", c.root/"owner")
        self.rooms = (c.root/"ask", c.root/"reply")
        for base in self.home:
            base.mkdir(mode=0o700)
            (base/"closed").mkdir(mode=0o700)
        for name in ("verify_revocation", "verify_conversation", "verify_requester"):
            self.ctx.enter_context(patch.object(b, name, partial(getattr(b, name), _pins=c.pins)))
        self.ctx.enter_context(patch.object(b, "require_version"))
        self.ctx.enter_context(patch.object(b, "Messenger",
            side_effect=lambda who, **kw: contextlib.nullcontext(self.api[self.person.index(who)])))
        self.ctx.enter_context(patch("agentlink_messenger.parcel.HTTPS",side_effect=c.transport))
        self.events = []
        self.ctx.enter_context(patch.object(b,"notify",
            side_effect=lambda step, **data: self.events.append((step, data))))

    def meet(self, i, cmd, *answers):
        with patch("builtins.input", side_effect=answers):
            b.pair_introduction(self.api[i], self.home[i], cmd, attempts=0)
        return self.events[-1]

    def invite(self):
        self.assertEqual(self.meet(0, "meet", "INVITE")[0], "pending-meeting")
        return self.case.a.resume(b.COUNTERPART).locator

    def connect(self):
        locator = self.invite()
        # Each comparison code comes from the opposite first-party console.
        def answers():
            yield locator
            yield "JOIN"
            yield self.case.a.resume(b.COUNTERPART).code
            yield "SAVE CONTACT"
        with patch("builtins.input", side_effect=answers()):
            b.pair_introduction(self.api[1], self.home[1], "meet", attempts=0)
        self.assertEqual(self.events[-1][0], "pending-meeting")
        guest = self.case.b.resume(b.COUNTERPART)
        self.assertTrue(guest.confirmed)
        self.assertFalse(guest.peer_confirmed)
        self.assertFalse(self.api[0].contacts.list())
        self.assertFalse(self.api[1].contacts.list())
        self.assertEqual(self.meet(0, "resume-meet", guest.code, "SAVE CONTACT")[0], "contact-saved")
        self.assertEqual(self.meet(1, "resume-meet")[0], "contact-saved")
        self.pin = [a.contacts.get(b.COUNTERPART) for a in self.api]
        self.case.empty()

    def records(self):
        self.connect()
        self.case.allow_delivery = True
        self.case.js(op="independent-clock")
        self.next_turn()
        self.addCleanup(self.unchanged)

    def next_turn(self, n=1, before_requester_close=None):
        client, server = [a.contacts.open(b.COUNTERPART) for a in self.api]
        start, grant = client.allow(seconds=300), server.allow(seconds=300)
        agent = server.responder(key="one-approved-"+str(n))
        queue = []

        def advance(event):
            if event.phase == "listening" and not queue:
                msg, = client.receive()
                inv = client.invitation(msg)
                session = client.request_session(inv.session)
                queue.append(session.authorize(inv, questions=["Test utterance #1"], expected_grant=start,
                                               confirm_booking=inv.booking, until=inv.until))
            if event.phase in ("listening", "submitted"):
                client.request_session(queue[0].session).advance(confirm_code=queue[0].code)

        # The bounded subprocess imports the isolated service fixture by name.
        with patch.object(sys, "path", [str(HERE.parents[1]/"python"/"tests"), *sys.path]):
            agent.run(Handler(bounded_answer, revision="local-fixture"), expected_grant=grant,
                      turns=1, seconds=240, notify=advance, realtime=False)
        proofs = [client.request_session(queue[0].session).export(), agent.export()]
        menu = b.policy(b.local(HERE/"receipt.json",private=False))
        for i in (1, 0):
            if i == 0 and before_requester_close:
                before_requester_close()
            who = self.person[i]
            cut = (client, server)[i].revoke_with_receipt(expected_grant=(start, grant)[i]).to_bytes()
            partner = self.pin[i]
            role = ("requester","responder")[i]
            previous = b.checkpoint(self.home[i], who, partner)
            side, info = b.room(self.rooms[i], role, menu, who, [1], returning=(partner.fingerprint, previous))
            b.deliver(side/"granted.json",dict(scope=b.tag(info),peer=partner.fingerprint,
                                               revision=previous+1,until=(start, grant)[i].until))
            b.deliver(side/"proof.json",proofs[i])
            b.deliver(side/"cut.json",cut)
            b.record_cut(self.home[i],who,partner,previous,cut)
            b.terminal(side,info,True)
        self.original = self.case.js(op="count")

    def unchanged(self):
        self.assertEqual(self.original,self.case.js(op="count"))

    def compare(self, i, cmd="share-proof", reply=None):
        default = "SHARE ONCE" if cmd=="share-proof" else "RESUME SHARE"
        with patch("builtins.input",return_value=default if reply is None else reply):
            b.compare_action(self.home[i],self.person[i],self.pin[i],self.rooms[i],cmd,attempts=1)
        return self.events[-1]

    def folder(self,i):
        folder, = (self.home[i]/"transfers").iterdir()
        return folder

    def join_both(self):
        self.assertEqual(self.compare(0)[0],"pending-comparison")
        self.assertEqual(self.case.actions,["join"])
        self.assertEqual(self.compare(1)[0],"pending-comparison")
        self.assertEqual(self.compare(0,"resume-proof")[0],"pending-comparison")
        self.assertEqual(self.events[-2][1]["phase"],"accepted")
        self.assertIs(self.events[-2][1]["jointlyConfirmed"],False)

    def joint(self):
        self.case.actions.clear()
        self.join_both()
        for i in (1, 0):
            self.assertEqual(self.compare(i, "resume-proof")[0], "comparison-complete")

    def test_first_approval_while_requester_is_still_open_stops_then_resumes_existing_plan(self):
        self.connect()
        self.case.allow_delivery = True
        self.case.js(op="independent-clock")
        def before_close():
            with self.assertRaises(RelayError) as refused:
                self.compare(1)
            self.assertEqual(refused.exception.status, 403)
            self.assertEqual(self.case.actions, ["join"])
            paused, fields = self.events[-1]
            self.assertEqual(paused, "comparison-paused")
            self.assertFalse(fields["jointlyConfirmed"])
            self.assertEqual(fields["http"], 403)
            self.assertFalse(fields["automaticRetry"])
            self.assertEqual(fields["action"], "review-before-resume")
            self.assertNotIn("peer", fields)
            self.assertEqual(fields["localWithdrawalVerified"], True)
        self.next_turn(before_requester_close=before_close)
        self.addCleanup(self.unchanged)
        path = self.folder(1)/b.PLAN_FILE
        plan = path.read_bytes()
        with self.assertRaisesRegex(b.Halt,"resume-existing-plan"):
            self.compare(1)
        with self.assertRaisesRegex(b.Halt,"not-approved"):
            self.compare(1,"resume-proof","NO")
        self.assertEqual(self.case.actions, ["join"])
        self.assertEqual(self.compare(0)[0], "pending-comparison")
        for i in (1, 0, 1, 0):
            self.compare(i,"resume-proof")
        self.assertEqual(plan, path.read_bytes())
        for i in (1, 0):
            self.assertEqual(self.compare(i,"check-proof")[0], "comparison-verified")

    def two_rooms(self, gap=False):
        self.records()
        self.joint()
        first = self.rooms
        if gap:
            client = self.api[0].contacts.open(b.COUNTERPART)
            grant = client.allow(seconds=90)
            cut = client.revoke_with_receipt(expected_grant=grant).to_bytes()
            b.record_cut(self.home[0], self.person[0], self.pin[0], 2, cut)
        self.rooms = tuple(p.with_name(p.name + "-2") for p in first)
        self.next_turn(2)
        self.joint()
        return list(zip(first, self.rooms))

    def offline(self, i, rooms):
        with patch.object(b, "Messenger", side_effect=AssertionError("network")), \
             patch("agentlink_messenger.parcel.HTTPS", side_effect=AssertionError("relay")), \
             patch.object(b, "deliver", side_effect=AssertionError("write")), \
             patch.object(b, "save_private", side_effect=AssertionError("rewrite")):
            b.check_history(self.home[i], self.person[i], self.pin[i], rooms)
        self.assertEqual(self.events[-1][0], "history-verified")
        return self.events[-1][1]

    def test_history_on_either_side_with_no_files_exchanged_or_network(self):
        pairs = self.two_rooms()
        left, right = [self.offline(i, rooms) for i, rooms in enumerate(pairs)]
        self.assertEqual(left, right)
        self.assertEqual(left["grantRevisions"], [[1, 1], [3, 3]])
        self.assertEqual(left["order"], "responder,requester")
        self.assertTrue(left["adjacentGrants"] and left["sameContactKeys"] and left["offline"])
        self.assertFalse(left["modelVerified"] or left["independentOperatorsVerified"] or left["currentGrantChecked"])
        self.assertEqual((left["authorization"], left["sessions"]), ("none", 2))
        self.assertNotIn(self.person[0].fingerprint, repr(left))
        self.assertNotIn(self.person[1].fingerprint, repr(left))
        self.assertNotIn("comparison", left)
        for i, (a, z) in enumerate(pairs):
            for wrong in ((z, a), (a, a), (a, z, z), (a, pairs[1-i][1]), (a,), (a,)*17):
                with self.subTest(i=i, n=len(wrong)), self.assertRaises(b.Halt):
                    self.offline(i, wrong)

    def test_history_reports_an_intervening_grant_even_when_only_peer_advanced(self):
        pairs = self.two_rooms(gap=True)
        for i, rooms in enumerate(pairs):
            result = self.offline(i, rooms)
            self.assertEqual(result["grantRevisions"], [[1, 1], [3, 5]])
            self.assertFalse(result["adjacentGrants"])

    def test_local_ended_room_or_cancelled_share_is_not_joint_confirmation(self):
        self.records()
        with self.assertRaisesRegex(b.Halt, "not-jointly-confirmed"):
            self.offline(0, (self.rooms[0], self.rooms[0]))
        self.joint()
        folder = self.folder(0)
        b.deliver(folder/b.CANCEL_FILE, b"revoked")
        with self.assertRaisesRegex(b.Halt, "transfer-stopped"):
            self.offline(0, (self.rooms[0], self.rooms[0]))

    def test_history_rejects_replaced_peer_packet_or_missing_final_code(self):
        (a, z), _ = self.two_rooms()
        old, new = [b.session_records(self.home[0], self.person[0], self.pin[0], p)[1].slot for p in (a, z)]
        parent = self.home[0]/"transfers"
        dest = parent/new/(new+".peer.sealed")
        contents = dest.read_bytes()
        dest.write_bytes((parent/old/(old+".peer.sealed")).read_bytes())
        with self.assertRaises((b.Halt, Rejected, CryptoError)):
            self.offline(0, (a, z))
        dest.write_bytes(contents)
        (parent/new/b.END_FILE).unlink()
        with self.assertRaisesRegex(b.Halt, "local-proof-incomplete"):
            self.offline(0, (a, z))

    @contextlib.contextmanager
    def recovery_only(self):
        with patch.object(b, "Messenger", side_effect=AssertionError("network")), \
             patch("agentlink_messenger.parcel.HTTPS", side_effect=AssertionError("relay")), \
             patch.object(b, "local_answer", side_effect=AssertionError("inference")), \
             patch.object(b, "record_cut", side_effect=AssertionError("closure")), \
             patch.object(b, "exchange", side_effect=AssertionError("grant")):
            yield

    def recover(self, i, codes, room=None, answer="RESTORE PROOF"):
        with patch.object(b, "recovery_codes", return_value=codes), patch("builtins.input", return_value=answer):
            b.restore_proof(self.home[i], self.person[i], self.pin[i], room or self.rooms[i])
        return self.events[-1]

    def codes(self, i):
        evidence = self.compare(i, "check-proof")[1]
        return evidence["history"], evidence["comparison"]

    def test_restore_before_a_later_visit_keeps_both_closed_and_valid(self):
        pairs = self.two_rooms()
        for i, (first, second) in enumerate(pairs):
            def transfer(path):
                slot = b.session_records(self.home[i], self.person[i], self.pin[i], path)[1].slot
                return self.home[i]/"transfers"/slot
            a, z = transfer(first), transfer(second)
            def saved(folder):
                doc = b.parse(b.open_private(self.person[i], folder, b.END_FILE))
                return doc["history_code"], doc["code"]
            codes = saved(a)
            wrong = saved(z)
            (a/b.END_FILE).unlink()
            files = {p:p.read_bytes() for p in self.home[i].rglob("*") if p.is_file()}
            with self.recovery_only():
                for mixed in (wrong, codes[::-1], (codes[0], wrong[1]), (wrong[0], codes[1])):
                    with self.assertRaises((b.Halt, Rejected)):
                        self.recover(i, mixed, first)
                    self.assertFalse((a/b.END_FILE).exists())
                with self.assertRaisesRegex(b.Halt, "not-approved"):
                    self.recover(i, codes, first, "NO")
                self.assertFalse((a/b.END_FILE).exists())
                step, result = self.recover(i, codes, first)
                self.assertEqual(step, "local-proof-restored")
                self.assertTrue(result["offline"])
                self.assertFalse(result["accessCreated"])
                self.assertFalse(result["currentGrantChecked"])
                self.assertFalse(result["modelVerified"])
                self.assertFalse(result["independentOperatorsVerified"])
                self.assertEqual((result["signatures"],result["authorization"],result["generations"]),(6,"none",0))
                for value in codes:
                    self.assertNotIn(value, str(self.events[-2:]))
                    self.assertNotIn(value.encode(), (a/b.END_FILE).read_bytes())
                self.assertEqual(files,{p:p.read_bytes() for p in self.home[i].rglob("*")
                                        if p.is_file() and p!=a/b.END_FILE})
                self.assertEqual(saved(a), codes)
                self.assertEqual(self.offline(i, (first, second))["grantRevisions"],[[1,1],[3,3]])

    def test_restore_missing_terminal_save_using_other_console_after_interruption(self):
        self.records()
        self.join_both()
        self.compare(1,"resume-proof")
        raw_save = b.save_private
        def interrupt(who, folder, name, data):
            if name == b.END_FILE:
                raise KeyboardInterrupt
            return raw_save(who,folder,name,data)
        with patch.object(b,"save_private",side_effect=interrupt),self.assertRaises(KeyboardInterrupt):
            self.compare(0,"resume-proof")
        count=len(self.case.actions)
        with self.recovery_only():
            with self.assertRaisesRegex(b.Halt,"local-proof-incomplete"):
                self.compare(0,"check-proof")
            codes=self.codes(1)
            with patch.object(b,"profile_lock",return_value=contextlib.nullcontext(self.home[0])), \
                 patch.object(b,"passphrase",return_value=None),patch.object(b,"unlock",return_value=self.person[0]), \
                 patch.object(b,"partner",return_value=self.pin[0]), \
                 patch.object(b,"recovery_codes",return_value=codes),patch("builtins.input",return_value="RESTORE PROOF"), \
                 patch.object(sys,"argv",["choice","restore-proof","key",str(self.rooms[0])]):
                b.main()
            self.assertEqual(self.events[-1][0],"local-proof-restored")
            self.assertEqual(self.codes(0),codes)
            self.assertEqual(len(self.case.actions),count)

    def test_restore_never_invents_a_missing_relay_receipt_or_undoes_a_stop(self):
        self.records()
        self.join_both()
        self.compare(1,"resume-proof")
        with self.recovery_only(), patch.object(b,"recovery_codes",side_effect=AssertionError("prompt")):
            for i, reason in [(0,"not-jointly-confirmed"),(1,"proof-already-saved")]:
                with self.assertRaisesRegex(b.Halt,reason):
                    b.restore_proof(self.home[i],self.person[i],self.pin[i],self.rooms[i])
            b.deliver(self.folder(0)/b.CANCEL_FILE,b"stopped")
            with self.assertRaisesRegex(b.Halt,"transfer-stopped"):
                b.restore_proof(self.home[0],self.person[0],self.pin[0],self.rooms[0])

    def test_restore_revalidates_files_and_refuses_replacement_during_confirmation(self):
        self.records()
        self.joint()
        codes = self.codes(1)
        folder = self.folder(0)
        peer = self.folder(1)
        end = folder/b.END_FILE
        end.unlink()
        original = folder/(folder.name+".confirmed.json")
        other = peer/(peer.name+".confirmed.json")
        def change():
            original.write_bytes(other.read_bytes())
            return "RESTORE PROOF"
        with self.recovery_only(), patch.object(b,"recovery_codes",return_value=codes):
            with patch("builtins.input",side_effect=change),self.assertRaisesRegex(b.Halt,"wrong-observer"):
                b.restore_proof(self.home[0],self.person[0],self.pin[0],self.rooms[0])
            self.assertFalse(end.exists())
            with patch("builtins.input",side_effect=AssertionError("untrusted")),self.assertRaisesRegex(b.Halt,"wrong-observer"):
                b.restore_proof(self.home[0],self.person[0],self.pin[0],self.rooms[0])
            self.assertFalse(end.exists())

    def test_restore_refuses_to_replace_a_concurrent_save_and_rejects_corruption(self):
        self.records()
        self.joint()
        codes=self.codes(0)
        folder=self.folder(1)
        end=folder/b.END_FILE
        end.unlink()
        def changed():
            b.deliver(end,b"do-not-replace")
            return "RESTORE PROOF"
        with self.recovery_only(), patch.object(b,"recovery_codes",return_value=codes):
            with patch("builtins.input",side_effect=changed),self.assertRaisesRegex(b.Halt,"proof-already-saved"):
                b.restore_proof(self.home[1],self.person[1],self.pin[1],self.rooms[1])
            self.assertEqual(end.read_bytes(),b"do-not-replace")
            end.unlink()
            packet=folder/(folder.name+".peer.sealed")
            packet.write_bytes(packet.read_bytes()[:-1])
            with patch("builtins.input",side_effect=AssertionError),self.assertRaises((Rejected,b.Halt,CryptoError)):
                b.restore_proof(self.home[1],self.person[1],self.pin[1],self.rooms[1])
            self.assertFalse(end.exists())

    def test_even_a_second_valid_encryption_must_match_the_selected_observation(self):
        from agentlink_messenger import seal_share, review_share
        self.records()
        self.joint()
        proofs, view = b.session_records(self.home[1], self.person[1], self.pin[1], self.rooms[1])
        replacement = seal_share(self.person[1], *proofs, expected_peer_fingerprint=self.person[0].fingerprint,
                                 approve=review_share(*proofs).approval)
        dest = self.folder(0)/(view.slot+".peer.sealed")
        self.assertNotEqual(replacement, dest.read_bytes())
        dest.write_bytes(replacement)
        with self.assertRaisesRegex(b.Halt, "different-peer-parcel"):
            self.compare(0, "check-proof")

    def test_check_history_wrong_length_rejected_before_unlock(self):
        for rooms in (["one"], ["many"]*17):
            with patch.object(sys, "argv", ["choice", "check-history", "profile", *rooms]), \
                 patch.object(b, "profile_lock", side_effect=AssertionError("opened")):
                with self.assertRaisesRegex(b.Halt, "history-length"):
                    b.main()

    def test_check_history_uses_the_original_profile_without_issuing_a_grant(self):
        pairs = self.two_rooms()
        with patch.object(b, "profile_lock", return_value=contextlib.nullcontext(self.home[0])), \
             patch.object(b, "passphrase", return_value=None), patch.object(b, "unlock", return_value=self.person[0]), \
             patch.object(b, "partner", return_value=self.pin[0]), \
             patch.object(b, "Messenger", side_effect=AssertionError("network")), \
             patch.object(sys, "argv", ["choice", "check-history", "profile", *map(str, pairs[0])]):
            b.main()
        self.assertEqual(self.events[-1][0], "history-verified")
        self.assertTrue(self.events[-1][1]["offline"])

    def test_meeting_has_no_permission_and_cannot_be_replaced(self):
        self.connect()
        for i in [0,1]:
            raw = b.get_intro(self.home[i],self.person[i],self.pin[i])
            self.assertNotIn(raw,(self.home[i]/b.MEETING).read_bytes())
            with self.assertRaisesRegex(b.Halt,"already-paired"):
                self.meet(i,"meet","INVITE")
            with self.assertRaises(CryptoError):
                b.get_intro(self.home[1-i],self.person[i],self.pin[i])
        self.case.empty()

    def test_preview_declined_and_invitation_cancelled(self):
        locator = self.invite()
        n=len(self.case.calls)
        with self.assertRaisesRegex(b.Halt,"not-approved"):
            self.meet(1,"meet",locator,"NO")
        self.assertEqual([q["p"]["kind"] for q in self.case.calls[n:]],["meet.preview"])
        self.assertEqual(self.meet(0,"cancel-meet","CANCEL MEETING")[0],"meeting-cancelled")
        self.case.empty()

    def test_wrong_comparison_code_cannot_pin(self):
        locator=self.invite()
        with self.assertRaises(Rejected):
            self.meet(1,"meet",locator,"JOIN","0"*64,"SAVE CONTACT")
        for api in self.api:
            self.assertFalse(api.contacts.list())
        self.case.empty()

    def test_exchange_two_histories_then_offline_after_restart(self):
        self.records()
        self.join_both()
        right=self.compare(1,"resume-proof")
        left=self.compare(0,"resume-proof")
        self.assertEqual(left,right)
        self.assertEqual(left[0],"comparison-complete")
        result=left[1]
        self.assertEqual(result["signatures"],6)
        self.assertFalse(result["independentOperatorsVerified"])
        self.assertFalse(result["modelVerified"])
        self.assertFalse(result["currentGrantChecked"])
        self.assertEqual(result["authorization"],"none")
        packets=[]
        stats=len(self.case.calls),len(self.case.actions)
        for i in (0,1):
            done=self.compare(i,"check-proof")
            self.assertTrue(done[1]["offline"])
            self.assertEqual(done[1]["history"],result["history"])
            self.assertEqual(done[1]["comparison"],result["comparison"])
            f=self.folder(i)
            packets.append((f/(f.name+".confirmed.json")).read_bytes())
            self.assertNotIn(result["history"].encode(),(f/b.END_FILE).read_bytes())
        self.assertEqual(stats,(len(self.case.calls),len(self.case.actions)))
        self.assertEqual(len(packets),2)
        checked=pair_relay(*packets,expected_code=result["comparison"], history_code=result["history"])
        self.assertFalse(checked["grants_created"])
        # A valid signed observation from the other console must not replace ours.
        folder=self.folder(0)
        (folder/(folder.name+".confirmed.json")).write_bytes(packets[1])
        with self.assertRaisesRegex(b.Halt,"wrong-observer"):
            self.compare(0,"check-proof")

    def test_declining_or_using_another_room_never_starts_a_relay(self):
        self.records()
        self.assertEqual(self.compare(0,"review-proof")[0],"review-proof")
        with self.assertRaisesRegex(b.Halt,"not-approved"):
            self.compare(0,reply="APPROVE ONCE")
        with self.assertRaises(b.Halt):
            b.session_records(self.home[0],self.person[0],self.pin[0],self.rooms[1])
        self.assertFalse(self.case.actions)
        self.assertFalse(list((self.home[0]/"transfers").glob("*/*")))
        (self.rooms[0]/"assistant"/"terminal.json").write_bytes(b"{}")
        with self.assertRaisesRegex(b.Halt,"incomplete"):
            self.compare(0)

    def test_stop_keeps_an_incomplete_slot_closed(self):
        self.records()
        self.compare(0)
        f=self.folder(0)
        with patch("builtins.input",return_value="STOP SHARE"):
            b.end_transfer(self.home[0],self.person[0],self.pin[0],f.name)
        self.assertEqual(self.events[-1][0],"sharing-stopped")
        with self.assertRaisesRegex(b.Halt,"transfer-stopped"):
            self.compare(0,"resume-proof")
        with self.assertRaises(RelayError):
            self.compare(1)
        self.assertNotIn("put",self.case.actions)

    def test_interrupted_confirm_reuses_the_plan_and_never_runs_the_model_again(self):
        self.records()
        self.compare(0)
        self.compare(1)
        folder=self.folder(0)
        original=(folder/b.PLAN_FILE).read_bytes()
        self.case.drop_parcel="confirm"
        with self.assertRaises(RelayError):
            self.compare(0,"resume-proof")
        with self.assertRaisesRegex(b.Halt,"resume-existing-plan"):
            self.compare(0)
        with self.assertRaisesRegex(b.Halt,"not-jointly-confirmed"):
            self.compare(0,"check-proof")
        self.assertEqual(self.compare(1,"resume-proof")[0],"comparison-complete")
        self.assertEqual(self.compare(0,"resume-proof")[0],"comparison-complete")
        self.assertEqual((folder/b.PLAN_FILE).read_bytes(),original)
        self.assertEqual(self.case.actions.count("put"),2)

    def test_altered_sealed_records_and_unknown_files_block_a_second_attempt(self):
        self.records()
        self.join_both()
        f=self.folder(0)
        path=f/(f.name+".peer.sealed")
        raw=path.read_bytes()
        self.assertEqual(len(raw),120318)
        path.write_bytes(raw[:-1]+b"0")
        with self.assertRaises(Rejected):
            self.compare(0,"resume-proof")
        (f/"unexpected").write_bytes(b"1")
        with self.assertRaisesRegex(b.Halt,"unexpected-transfer-file"):
            self.compare(0,"resume-proof")

    def test_optional_decline_preserves_success_without_new_requests(self):
        self.records()
        before = len(self.case.calls)
        for answer in ("", "NO", "share once", EOFError(), KeyboardInterrupt()):
            with self.subTest(reply=type(answer).__name__), patch("builtins.input",side_effect=[answer]):
                b.compare_action(self.home[0], self.person[0], self.pin[0], self.rooms[0],
                                 "share-proof", optional=True)
                event, data = self.events[-1]
                self.assertEqual(event, "comparison-skipped")
                self.assertTrue(data["completed"] and data["withdrawalVerified"])
                self.assertFalse(data["planCreated"] or data["jointlyConfirmed"] or data["accessCreated"])
        self.assertEqual(len(self.case.calls), before)
        self.assertFalse(self.case.actions)
        self.assertFalse(list(self.folder(0).iterdir()))
        self.assertEqual(self.compare(0)[0],"pending-comparison")

    def test_authorization_changed_during_wait_cannot_release_a_parcel(self):
        self.records()
        peer = self.api[1].contacts.open(b.COUNTERPART)
        # A distinct, later authorization elsewhere must halt the old pending exchange.
        def newer_grant(delay):
            self.assertEqual(self.case.actions, ["join"])
            latest = peer.allow(seconds=120)
            self.assertEqual(latest.rev,3)
            self.addCleanup(lambda: peer.revoke_with_receipt(expected_grant=latest))
        with patch("builtins.input", return_value="SHARE ONCE"), patch.object(b.time,"sleep",side_effect=newer_grant):
            with self.assertRaisesRegex(b.Halt,"stale-profile"):
                b.compare_action(self.home[1],self.person[1],self.pin[1],self.rooms[1],"share-proof",attempts=2)
        self.assertEqual(self.case.actions, ["join"])
        with self.assertRaisesRegex(b.Halt,"stale-profile"):
            self.compare(1,"resume-proof")
        self.assertEqual(self.case.actions, ["join"])

    def test_later_closure_blocks_first_submission_of_original_records(self):
        self.records()
        peer = self.api[0].contacts.open(b.COUNTERPART)
        latest = peer.allow(seconds=120)
        cut = peer.revoke_with_receipt(expected_grant=latest).to_bytes()
        b.record_cut(self.home[0],self.person[0],self.pin[0],2,cut)
        with self.assertRaisesRegex(b.Halt,"newer-closure"):
            self.compare(0)
        self.assertFalse(self.case.actions)
        self.assertFalse((self.home[0]/"transfers").exists())

    def test_approval_does_not_cover_a_changed_input(self):
        self.records()
        def switch():
            (self.rooms[0]/"assistant"/"terminal.json").write_bytes(b"{}")
            return "SHARE ONCE"
        with patch("builtins.input",side_effect=switch),self.assertRaisesRegex(b.Halt,"incomplete"):
            b.compare_action(self.home[0],self.person[0],self.pin[0],self.rooms[0],"share-proof")
        self.assertFalse(self.case.actions)
        self.assertFalse(list(self.folder(0).iterdir()))

    def test_expired_or_linked_plan_cannot_be_reused(self):
        self.records()
        self.compare(0)
        folder=self.folder(0)
        raw, intent=b.plan_for(self.person[0],folder)
        self.assertNotIn(raw,(folder/b.PLAN_FILE).read_bytes())
        with patch.object(b,"now",return_value=intent["until"]),self.assertRaisesRegex(b.Halt,"expired-or-wrong-plan"):
            self.compare(0,"resume-proof")
        self.assertEqual(self.case.actions,["join"])
        os.link(folder/b.PLAN_FILE, self.home[0]/"other")
        with self.assertRaisesRegex(b.Halt,"profile-file"):
            self.compare(0,"resume-proof")
        self.assertEqual(self.case.actions,["join"])

    def test_manual_pin_cannot_substitute_for_a_missing_signed_intro(self):
        self.records()
        (self.home[0]/b.MEETING).unlink()
        with self.assertRaisesRegex(b.Halt,"signed-introduction-required"):
            self.compare(0)
        self.assertFalse(self.case.actions)

    def test_pending_invite_prevents_card_substitution(self):
        self.invite()
        # Even an otherwise acceptable ALC1 card needs the pending introduction resolved first.
        from types import SimpleNamespace
        peer = self.person[1]
        inspected = SimpleNamespace(home=peer.home, fingerprint=peer.fingerprint)
        with patch.object(b,"inspect_card",return_value=inspected), self.assertRaisesRegex(b.Halt,"pending-introduction"):
            b.pin_once(self.home[0],self.person[0],"card",peer.fingerprint,"SAVE CONTACT")
        self.assertFalse(self.api[0].contacts.list())
        self.case.empty()

    def test_saved_introduction_survives_an_interrupted_local_write(self):
        self.connect()
        home = self.home[0]
        before = b.get_intro(home,self.person[0],self.pin[0])
        (home / b.MEETING).unlink()
        count = len(self.case.calls)
        self.assertEqual(self.meet(0,"resume-meet")[0],"contact-saved")
        self.assertEqual(b.get_intro(home,self.person[0],self.pin[0]), before)
        with self.assertRaisesRegex(b.Halt,"already-paired"):
            self.meet(0,"cancel-meet","CANCEL MEETING")
        self.assertEqual(len(self.case.calls),count)
        self.case.empty()

class LocalReference(unittest.TestCase):
    def test_restore_cli_rejects_live_and_positional_codes_without_echo(self):
        for extra in (["--live"],["a"*64],["a"*64,"b"*64],["--code","a"*64]):
            with patch.object(sys,"argv",["choice","restore-proof","profile","room",*extra]), \
                 patch.object(b,"profile_action",side_effect=AssertionError("unlock")), \
                 contextlib.redirect_stderr(io.StringIO()) as err,contextlib.redirect_stdout(io.StringIO()) as out, \
                 self.assertRaisesRegex(b.Halt,"restore-arguments"):
                b.main()
            self.assertEqual(err.getvalue()+out.getvalue(),"")

    def test_recovery_codes_hidden_strict_and_interactive(self):
        import getpass
        import warnings
        with patch.object(sys.stdin, "isatty", return_value=False),patch("getpass.getpass",side_effect=AssertionError):
            with self.assertRaisesRegex(b.Halt,"interactive-terminal-required"):
                b.recovery_codes()
        with patch.object(sys.stdin,"isatty",return_value=True),patch.object(sys.stderr,"isatty",return_value=True):
            with patch("getpass.getpass",side_effect=["a"*64,"b"*64]):
                self.assertEqual(b.recovery_codes(),("a"*64,"b"*64))
            for bad in ("A"*64,"a"*65,"abc","","f"*64+" ","０"*64):
                with patch("getpass.getpass",side_effect=["a"*64,bad]),self.assertRaisesRegex(b.Halt,"invalid-recovery-code"):
                    b.recovery_codes()
            def echo(prompt):
                warnings.warn("echo", getpass.GetPassWarning)
            with patch("getpass.getpass",side_effect=echo),self.assertRaises(getpass.GetPassWarning):
                b.recovery_codes()

    def test_printed_role_and_language_are_isolated(self):
        for role in b.HOMES:
            for cn in (True,False):
                with self.subTest(role=role,cn=cn),contextlib.redirect_stdout(io.StringIO()) as output, \
                     patch.object(b,"Messenger",side_effect=AssertionError),patch.object(b,"Identity",side_effect=AssertionError), \
                     patch("builtins.input",side_effect=AssertionError),patch.object(b,"direct",side_effect=AssertionError):
                    args=["agent_link_pair.py","guide",role]+(["--zh"] if cn else [])
                    with patch.object(sys,"argv",args):
                        b.main()
                    text=output.getvalue()
                    self.assertIn("meet "+role+" my-key --live",text)
                    self.assertIn("receipt-zh.json" if cn else "receipt.json",text)
                    self.assertIn("comparison-complete",text)
                    self.assertIn("check-proof my-key room-1",text)
                    self.assertIn("restore-proof my-key room-1",text)
                    self.assertIn("stop-proof my-key SLOT --live",text)
                    self.assertIn("--offer-proof",text)
                    self.assertIn("--ask" if role=="requester" else "--ollama",text)
                    self.assertNotIn("--ollama" if role=="requester" else "--ask",text)
