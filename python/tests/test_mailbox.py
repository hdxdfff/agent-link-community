"""Device storage against Python identities, the real JS relay and SQLite."""
from __future__ import annotations

from dataclasses import replace
from agentlink_messenger.acceptance import _accepted, _handoff
import sqlite3
import unittest
from unittest.mock import patch

from agentlink_messenger import (Denied, Pending, Rejected, RelayError, Messenger,
                                  verify_acceptance)
from agentlink_messenger._wire import clock, dumps, loads, identifier, tag
import test_interop as interop


class Storage(unittest.TestCase):
    setUp = interop.Interop.setUp
    api = interop.Interop.api
    pair = interop.Interop.pair
    clients = interop.Listening.clients
    node = interop.Interop.node

    def setup_box(self, live=False):
        self.a_contact, self.b_contact = self.clients() if live else self.pair(path=self.path)
        self.grant = self.a_contact.grant()
        self.box = self.a_contact.mailbox(expected_grant=self.grant)
        return self.box, self.b_contact

    def open_again(self, path=None):
        api = self.api(self.a, path or self.path)
        new = api.contact(self.b.address, expected_fingerprint=self.b.fingerprint)
        return new.mailbox(expected_grant=self.grant)

    def send(self, text="From a different device • 离线消息", key="first"):
        return self.b_contact.send(text, key=key, expected_grant=self.b_contact.grant()).id

    def test_metadata_only_until_lease_and_no_plaintext_in_database(self):
        box, sender = self.setup_box()
        mid = self.send()
        self.assertEqual(sender.status(mid).state, "delivered")
        item, = box.sync(store_and_ack=True)
        self.assertEqual((item.id, item.state, item.client_read), (mid, "ready", True))
        self.assertNotIn("离线", repr(item))
        self.assertEqual(box.sync(store_and_ack=True), [])
        self.assertEqual(sender.status(mid).state, "read")
        self.assertEqual(self.w.actions.count("read"), 1)
        with self.assertRaises(Denied):
            self.a_contact.acknowledge(mid)
        self.assertEqual(self.a_contact.receive(include_claimed=True), [])
        later = self.open_again()
        lease = later.take(mid)
        self.assertIn("离线消息", lease.message.value)
        self.assertNotIn(lease.message.value, repr(lease))
        self.assertTrue(lease.acceptance.confirmed)
        self.assertEqual(lease.acceptance.signatures, 4)
        for needle in (mid, lease.message.value, self.a.address, self.b.address):
            self.assertNotIn(needle.encode(), self.path.read_bytes())
        self.assertEqual(box.items()[0].state, "leased")
        with self.assertRaises(Denied):
            box.take(mid)
        lease.release()
        again = box.take(mid)
        with self.assertRaises(Rejected):
            lease.finish()
        again.finish()
        self.assertEqual(later.items(), [])
        self.assertEqual(later.items(include_finished=True)[0].state, "finished")
        self.assertTrue(later.acceptance(mid).confirmed)
        with self.assertRaises(Denied):
            later.take(mid)
        self.assertEqual(later._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0], 0)
        self.assertEqual(self.w.call("inferences"), 0)

    def test_an_interrupted_first_read_is_not_sent_again(self):
        box, sender = self.setup_box()
        mid = self.send()
        def kill(op, q, response):
            if op == "read":
                raise KeyboardInterrupt()
            return response
        self.w.hook = kill
        with self.assertRaises(KeyboardInterrupt):
            box.sync(store_and_ack=True)
        self.w.hook = None
        self.assertEqual(sender.status(mid).state, "read")
        self.a_contact._client.close()
        new = self.open_again()
        self.assertEqual(new.items()[0].state, "checking")
        self.assertEqual(new.recover(mid, store_and_ack=True).state, "ready")
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertEqual(new.sync(store_and_ack=True), [])
        new.take(mid).finish()

    def test_no_claimed_receipt_for_an_unsent_read_explicit_retry_only(self):
        box, sender = self.setup_box()
        mid = self.send()
        normal = self.a_contact._submit
        def drop(q):
            if q["p"]["kind"] == "read":
                raise RelayError()
            return normal(q)
        with patch.object(self.a_contact, "_submit", side_effect=drop):
            with self.assertRaises(Pending):
                box.sync(store_and_ack=True)
        later = self.open_again()
        self.assertEqual(sender.status(mid).state, "delivered")
        self.assertEqual(later.recover(mid, store_and_ack=True).state, "checking")
        self.assertEqual(self.w.actions.count("read"), 0)
        with self.assertRaises(Denied):
            later.take(mid)
        for value in (mid, identifier()):
            with self.assertRaises(Rejected):
                later.retry_read(mid, confirm_id=value)
        # Age only the retry gate. Keep protocol timestamps in sync with the JS clock.
        with later._db._write():
            row = later._row(mid)
            row["issued"] -= 181
            later._db._store(row)
        v = later.retry_read(mid, confirm_id=mid)
        self.assertEqual(v.state, "ready")
        self.assertEqual(self.w.actions.count("read"), 1)
        with self.assertRaises(Rejected):
            later.retry_read(mid, confirm_id=mid)

    def test_commit_before_read_and_restart_with_staged_message(self):
        box, _ = self.setup_box()
        mid = self.send()
        with patch.object(box, "_issue", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                box.sync(store_and_ack=True)
        saved = self.open_again()
        self.assertEqual(saved.items()[0].state, "staged")
        self.assertNotIn("read", self.w.actions)
        self.assertEqual(saved.recover(mid, store_and_ack=True).state, "ready")
        self.assertEqual(self.w.actions.count("read"), 1)

    def test_failed_write_rolls_back_both_claim_and_envelope(self):
        box, sender = self.setup_box()
        mid = self.send()
        second = self.send("two", "another")
        stage = box._stage
        def write(r, packet):
            stage(r, packet)
            if box._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0] == 2:
                raise sqlite3.OperationalError("disk full")
        with patch.object(box, "_stage", side_effect=write):
            with self.assertRaises(sqlite3.OperationalError):
                box.sync(store_and_ack=True)
        self.assertEqual(box.items(), [])
        self.assertNotIn("read", self.w.actions)
        self.assertEqual(sender.status(mid).state, "delivered")
        self.assertEqual(box._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0], 0)
        self.assertEqual({i.id for i in box.sync(store_and_ack=True)}, {mid, second})

    def test_independent_device_wins_race_and_loser_cannot_open(self):
        first, _ = self.setup_box()
        mid = self.send()
        other = self.open_again(self.tmp / "another.db")
        def pause(*args):
            self.assertEqual(other.sync(store_and_ack=True)[0].state, "ready")
            return issue(*args)
        issue = first._issue
        with patch.object(first, "_issue", side_effect=pause):
            result, = first.sync(store_and_ack=True)
        self.assertEqual(result.state, "other-device")
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertFalse(first.items())
        self.assertEqual(first._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0], 0)
        with self.assertRaises(Denied):
            first.take(mid)
        other.take(mid).finish()

    def test_late_consumer_cannot_finish_another_lease(self):
        box, _ = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        one = box.take(mid, seconds=5)
        with patch("agentlink_messenger.mailbox.clock", return_value=clock()+7):
            second = self.open_again().take(mid)
            with self.assertRaises(Rejected):
                one.finish()
            second.finish()

    def test_listener_catchup_and_one_post_disconnect_retrieval(self):
        box, _ = self.setup_box(live=True)
        first = self.send()
        with box.listen(seconds=120, checks=4, store_and_ack=True) as inbox:
            self.assertEqual(inbox.receive()[0].id, first)
            second = self.send("live", "live")
            self.assertEqual(inbox.receive()[0].id, second)
            self.streams[-1].drop = True
            third = self.send("gap", "gap")
            self.assertEqual(inbox.receive()[0].id, third)
            self.assertEqual(inbox.receive(timeout=0), [])
            self.assertEqual((inbox.connections, inbox.hints, inbox.checks), (2, 1, 3))
            self.assertEqual(self.w.actions.count("read"), 3)
        self.assertEqual({x.id for x in box.items()}, {first, second, third})

    def test_node_offline_payload_and_max_batch(self):
        api, contact = self.node()
        box = contact.mailbox(expected_grant=contact.grant())
        payload = "/ask " + "A" * 3260
        for _ in range(5):
            self.w.call("node-send", peer=api.address, kind="text", value=payload)
        self.assertEqual(len(box.sync(store_and_ack=True)), 4)
        self.assertEqual(len(box.sync(store_and_ack=True)), 1)
        self.assertEqual(self.w.call("inferences"), 0)
        self.assertEqual(box.take(box.items()[0].id).message.value, payload)

    def test_both_sides_compare_same_first_read_no_substitution_or_model_claim(self):
        box, sender = self.setup_box()
        first, second = self.send(), self.send("second", "second")
        before = sender.status(first)
        box.sync(store_and_ack=True)
        status, proof = sender.status(first), box.acceptance(first)
        left, right = status.to_bytes(), proof.to_bytes()
        observed = _handoff(left, right, status.code, self.w.pins)
        self.assertEqual(observed.signatures, 8)
        self.assertFalse(observed.execution_confirmed)
        self.assertEqual(observed.id, first)
        self.assertEqual(observed.intent, proof.intent)
        node = self.w.call("node-handoff", value={"out":left.decode(), "in":right.decode(), "code":status.code})
        self.assertEqual((node["signatures"], node["id"], node["intent"]), (8, first, proof.intent))
        self.assertFalse(node["executionConfirmed"])
        self.assertNotIn("离线消息".encode(), left + right)
        proof.save(self.tmp / "evidence.json")
        self.assertEqual((self.tmp / "evidence.json").read_bytes(), right)
        for a, b, code in ((left, right, before.code), (before.to_bytes(), right, before.code),
                           (left, box.acceptance(second).to_bytes(), status.code),
                           (right, left, status.code), (left, right * 4, status.code)):
            with self.assertRaises(Rejected):
                _handoff(a, b, code, self.w.pins)
        with self.assertRaises(Rejected):
            verify_acceptance(right, expected_id=first, expected_tag=status.tag, expected_intent=proof.intent)
        for mid, t, intent in ((second, status.tag, proof.intent), (first, "0"*64, proof.intent),
                               (first, status.tag, "0"*64)):
            with self.assertRaises(Rejected):
                _accepted(right, mid, t, intent, self.w.pins)
        for part in ("query", "receipt"):
            edited = loads(right)
            edited[part]["sig"] = "x" + edited[part]["sig"][1:] if edited[part]["sig"][0] != "x" else "y"
            with self.assertRaises(Rejected):
                _handoff(left, dumps(edited), status.code, self.w.pins)

    def test_readback_cannot_be_replaced_by_an_old_valid_observation(self):
        box, _ = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        old = loads(box.acceptance(mid).to_bytes())["receipt"]
        self.w.hook = lambda op, q, r: dumps(old) if op == "contact.readback" else r
        with self.assertRaises(Rejected):
            box.take(mid)
        self.assertEqual(box.items()[0].state, "ready")

    def test_revoke_at_the_last_network_boundary_denies_device_release(self):
        box, _ = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        def cut(op, q, response):
            if op == "contact.readback":
                self.a_contact.revoke(revision=self.grant.rev)
            return response
        self.w.hook = cut
        with self.assertRaises(Denied):
            box.take(mid)
        self.w.hook = None
        with self.assertRaises(Rejected):
            self.a_contact.discard_mail(revision=self.grant.rev+1, confirm_id=mid)
        self.w.actions.clear()
        self.assertEqual(self.a_contact.stored_mail(revision=self.grant.rev)[0].id, mid)
        self.assertFalse(self.a_contact.stored_mail(revision=self.grant.rev+1))
        self.a_contact.discard_mail(revision=self.grant.rev, confirm_id=mid)
        self.assertFalse(self.a_contact.stored_mail(revision=self.grant.rev))
        self.assertFalse(self.w.actions)
        self.assertFalse(box.items())
        self.assertEqual(box.items(include_finished=True)[0].state, "discarded")
        g = self.a_contact.allow(seconds=300)
        new = self.a_contact.mailbox(expected_grant=g)
        self.assertFalse(new.items(include_finished=True))
        with self.assertRaises(Denied):
            new.take(mid)

    def test_sender_cut_and_renewal_never_release_stored_text(self):
        box, sender = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        sender.revoke(revision=sender.grant().rev)
        sender.allow(seconds=3600)
        with self.assertRaises(RelayError) as ctx:
            box.take(mid)
        self.assertEqual(ctx.exception.status, 403)

    def test_tampered_ciphertext_or_slot_swap_does_not_escape(self):
        box, _ = self.setup_box()
        first = self.send()
        second = self.send("two", "two")
        box.sync(store_and_ack=True)
        slots = [box._row(i)["slot"] for i in (first, second)]
        db = box._db.db
        db.execute("UPDATE device_mail SET envelope=(SELECT envelope FROM device_mail WHERE slot=?) "
                   "WHERE slot=?", slots)
        db.execute("UPDATE device_mail SET envelope=x'00' WHERE slot=?", (slots[0],))
        for mid in (first, second):
            with self.assertRaises(Rejected):
                box.take(mid)

    def test_device_inbox_is_opt_in_scope_and_journal_specific(self):
        box, other = self.setup_box()
        self.send()
        with self.assertRaises(Rejected):
            other.mailbox(expected_grant=other.grant())
        with self.assertRaises(Rejected):
            box.sync(store_and_ack=1)
        with self.assertRaises(Rejected):
            box.listen(store_and_ack=False)
        for g in (replace(self.grant, mask=12), replace(self.grant, rev=True)):
            with self.assertRaises(Rejected):
                self.a_contact.mailbox(expected_grant=g)
        prior = self.a_contact.receive()
        self.assertEqual(len(prior), 1)
        with self.assertRaises(Denied):
            box.sync(store_and_ack=True)
        self.assertNotIn("read", self.w.actions)
        self.assertEqual(self.a_contact.receive(include_claimed=True), prior)
        self.a_contact.acknowledge(prior[0].id)
        self.assertFalse(box.items())

    def test_ack_cannot_be_silently_imported_by_other_contact_or_identity(self):
        box, _ = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        outsider = self.api(interop.Identity("pine", _pins=self.w.pins))
        peer = self.a_contact._client.contact(outsider.address, expected_fingerprint=outsider.fingerprint)
        grant = peer.allow(seconds=300)
        empty = peer.mailbox(expected_grant=grant)
        self.assertEqual(empty.items(), [])
        with self.assertRaises(Rejected):
            empty.take(mid)
        with self.assertRaises(Rejected):
            Messenger(self.b, journal=self.path, _test=(self.w.pins, self.w))

    def test_renewal_between_typing_and_send_is_rejected(self):
        _, sender = self.setup_box()
        old = sender.grant()
        sender.revoke(revision=old.rev)
        sender.allow(seconds=300)
        with self.assertRaises(Denied):
            sender.send("stale permission", key="old", expected_grant=old)
        self.assertNotIn("send", self.w.actions)

    def test_prune_drops_ciphertext_and_old_receipt_metadata(self):
        box, _ = self.setup_box()
        mid = self.send()
        box.sync(store_and_ack=True)
        self.assertEqual(box._db.prune(clock() + 86400*31), 1)
        self.assertEqual(box._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0], 0)
        with self.assertRaises(Rejected):
            box.take(mid)

    def test_lost_response_no_retry_after_rate_limit(self):
        box, _ = self.setup_box()
        mid = self.send()
        def lost(op, q, response):
            if op == "read":
                raise RelayError(429)
            return response
        self.w.hook = lost
        with self.assertRaises(RelayError):
            box.sync(store_and_ack=True)
        self.assertEqual(self.w.actions.count("contact.readback"), 1)  # preflight only
        self.w.hook = None
        self.assertEqual(box.recover(mid, store_and_ack=True).state, "ready")
        self.assertEqual(self.w.actions.count("read"), 1)

    def test_broader_sender_grant_stops_before_read(self):
        api = self.api(self.a, self.path)
        c = api.contact(self.w.peer, expected_fingerprint=interop.sha(self.w.peer.encode()))
        g = c.allow(seconds=3600)
        self.w.call("node-grant", peer=api.address, scopes=["text", "request", "result"])
        self.w.call("node-send", peer=api.address, kind="text", value="mixed")
        with self.assertRaises(RelayError) as ctx:
            c.mailbox(expected_grant=g).sync(store_and_ack=True)
        self.assertEqual(ctx.exception.status, 403)
        self.assertNotIn("read", self.w.actions)

    def test_scope_required_for_listener_and_expired_lease_is_rejected(self):
        a, _ = self.pair(mode="checksum", path=self.path)
        with self.assertRaises(Denied):
            a.mailbox(expected_grant=replace(a.grant(), mask=1))
