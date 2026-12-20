"""Loss before and after an ACK must never replay a request, service or read."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import (Identity, Messenger, Denied, Pending, Rejected, RelayError)
from agentlink_messenger._wire import identifier, loads, tag
from agentlink_messenger.acceptance import _check
from agentlink_messenger.exchange_receipt import _match
from test_interop import Fixture


class ChecksumReads(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.close)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.ids = [Identity(home, _pins=self.f.pins) for home in ("cedar", "pine")]
        self.a, self.b = self.open(0), self.open(1)
        self.ga, self.gb = self.a.allow(seconds=700), self.b.allow(seconds=660)
        self.nonce = identifier()
        self.q = self.a.request_checksum(self.nonce, key="a", expected_grant=self.ga).id
        incoming, = self.b.receive()
        self.assertEqual(incoming.id, self.q)

    def open(self, i, mode="checksum"):
        api = Messenger(self.ids[i], journal=self.root/str(i), _test=(self.f.pins, self.f))
        self.addCleanup(api.close)
        peer = self.ids[1-i]
        return api.contact(peer.address, expected_fingerprint=peer.fingerprint, mode=mode)

    def test_lose_both_signed_read_responses_and_produce_two_matching_records(self):
        def fail(op, cmd, data):
            if op == "read":
                r = (self.b if cmd["p"]["target"] == self.q else self.a)
                row = r._db.row(r.address, cmd["p"]["target"], "in")
                self.assertEqual(row["service_read"], tag(cmd))
                self.assertFalse(row["read"])
                raise RelayError()
            return data
        self.f.hook = fail
        self.b.acknowledge_checksum(self.q)
        s = self.b.reply_checksum(self.q)
        answer, = self.a.receive()
        self.assertEqual(answer.id, s.id)
        self.a.acknowledge_checksum(s.id)
        a, b = self.open(0), self.open(1)
        self.assertTrue(a.confirm_checksum_read(s.id))
        self.assertTrue(b.confirm_checksum_read(self.q))
        a.acknowledge(s.id)
        b.acknowledge_checksum(self.q)
        left = a.exchange_receipt(self.q, s.id, role="request")
        right = b.exchange_receipt(self.q, s.id, role="result")
        a.revoke(revision=left.revision)
        b.revoke(revision=right.revision)
        x = a.confirm_exchange_closure(left.to_bytes())
        y = b.confirm_exchange_closure(right.to_bytes())
        pair = _match(x.to_bytes(), y.to_bytes(), right.code, self.f.pins, True)
        self.assertEqual((pair.closures, pair.signatures, pair.published_sample), (2, 20, False))
        self.assertEqual(self.f.actions.count("send"), 2)
        self.assertEqual(self.f.actions.count("read"), 2)
        self.assertEqual(self.f.call("inferences"), 0)

    def test_lost_ack_and_observation_then_restart(self):
        def fail(op, cmd, data):
            if op == "read" or (op == "contact.service.readback" and cmd["p"]["repair"]):
                raise RelayError(504)
            return data
        self.f.hook = fail
        with self.assertRaises(Pending):
            self.b.acknowledge_checksum(self.q)
        self.f.hook = None
        b = self.open(1)
        with self.assertRaises(Rejected):
            b.reply_checksum(self.q)
        self.assertTrue(b.confirm_checksum_read(self.q))
        b.reply_checksum(self.q)
        self.assertEqual(self.f.actions.count("send"), 2)
        self.assertEqual(self.f.actions.count("read"), 1)

    def test_process_exit_on_either_side_of_sending_ack(self):
        def die_after(op, cmd, data):
            if op == "read":
                raise KeyboardInterrupt()
            return data
        self.f.hook = die_after
        with self.assertRaises(KeyboardInterrupt):
            self.b.acknowledge_checksum(self.q)
        self.f.hook = None
        self.b._client.close()
        b = self.open(1)
        self.assertTrue(b.confirm_checksum_read(self.q))
        s = b.reply_checksum(self.q)
        self.a.receive()
        original = self.a._submit
        def die_before(cmd):
            if cmd["p"]["kind"] == "read":
                raise KeyboardInterrupt()
            return original(cmd)
        with patch.object(self.a, "_submit", die_before), self.assertRaises(KeyboardInterrupt):
            self.a.acknowledge_checksum(s.id)
        self.a._client.close()
        a = self.open(0)
        self.assertFalse(a.confirm_checksum_read(s.id))
        for call in (a.acknowledge_checksum, a.acknowledge):
            with self.assertRaises(Pending):
                call(s.id)
        self.assertFalse(a._db.row(a.address, s.id, "in")["read"])
        self.assertEqual(self.f.actions.count("read"), 1)
        with self.assertRaises(Rejected):
            a.exchange_receipt(self.q, s.id, role="request")

    def test_old_home_or_other_mode_never_initiates_an_ack(self):
        n = len(self.f.actions)
        with self.assertRaises(Rejected):
            self.b.confirm_checksum_read(self.q)
        with self.assertRaises(Denied):
            self.open(1, "text").acknowledge_checksum(self.q)
        self.assertEqual(len(self.f.actions), n)
        original = self.b._submit
        def fail(q):
            if q["p"]["kind"] == "contact.service.readback":
                raise RelayError(404)
            return original(q)
        with patch.object(self.b, "_submit", fail), self.assertRaises(RelayError):
            self.b.acknowledge_checksum(self.q)
        self.assertNotIn("service_read", self.b._db.row(self.b.address, self.q, "in"))
        self.assertNotIn("read", self.f.actions)

    def test_another_device_read_does_not_authorize_a_reply(self):
        peer = Messenger(self.ids[1], _test=(self.f.pins, self.f))
        self.addCleanup(peer.close)
        one = peer.contact(self.ids[0].address, expected_fingerprint=self.ids[0].fingerprint,
                           mode="checksum")
        one.receive()
        one.acknowledge_checksum(self.q)
        with self.assertRaises(Denied):
            self.b.acknowledge_checksum(self.q)
        with self.assertRaises(Rejected):
            self.b.reply_checksum(self.q)
        self.assertEqual(self.f.actions.count("read"), 1)
        self.assertEqual(self.f.actions.count("send"), 1)

    def test_cancellation_or_replacing_grant_prevents_use(self):
        self.a.cancel(self.q)
        with self.assertRaises((RelayError, Rejected, Denied)):
            self.b.acknowledge_checksum(self.q)
        self.a.revoke(revision=self.ga.rev)
        self.a.allow(seconds=630)
        with self.assertRaises(Denied):
            self.a.request_checksum(identifier(), key="other", expected_grant=self.ga)
        self.assertNotIn("read", self.f.actions)
        self.assertEqual(self.f.actions.count("send"), 1)

    def test_revocation_between_remote_observation_and_local_commit(self):
        def stop(op, cmd, data):
            if op == "contact.service.readback" and cmd["p"]["repair"]:
                self.f.hook = None
                self.b.revoke(revision=self.gb.rev)
            return data
        self.f.hook = stop
        with self.assertRaises(Denied):
            self.b.acknowledge_checksum(self.q)
        self.assertFalse(self.b._db.row(self.b.address, self.q, "in")["read"])
        with self.assertRaises(Denied):
            self.b.reply_checksum(self.q)
        self.assertEqual(self.f.actions.count("read"), 1)

    def test_valid_response_cannot_be_used_for_text_or_other_part(self):
        seen = []
        def inspect(op, cmd, data):
            if op == "contact.service.readback":
                seen.append((cmd, loads(data)))
            return data
        self.f.hook = inspect
        self.b.acknowledge_checksum(self.q)
        self.assertEqual(len(seen), 2)
        for q, r in seen:
            self.assertEqual(q["p"]["part"], "request")
            self.assertNotIn(self.nonce, json.dumps([q, r]))
            with self.assertRaises(Rejected):
                _check(q, r, self.f.pins, None)
            with self.assertRaises(Rejected):
                _check(q, r, self.f.pins, None, service_part="result")
            self.assertEqual(_check(q, r, self.f.pins, None, service_part="request").confirmed,
                             bool(q["p"]["repair"]))

    def test_late_legacy_ack_must_not_repeat_a_completed_staged_read(self):
        other = self.open(1)
        original = self.b._batch
        def overlap(*args, **kwargs):
            batch = original(*args, **kwargs)
            other.acknowledge_checksum(self.q)
            return batch
        with patch.object(self.b, "_batch", side_effect=overlap):
            try:
                self.b.acknowledge(self.q)
            except (Pending, Rejected, Denied):
                pass
        self.assertEqual(self.f.actions.count("read"), 1)
        self.assertTrue(self.b.confirm_checksum_read(self.q))

    def test_legacy_ack_in_flight_blocks_a_staged_read(self):
        other = self.open(1)
        original = self.b._submit
        def overlap(q):
            if q["p"]["kind"] == "read":
                with self.assertRaises((Pending, Rejected, Denied)):
                    other.acknowledge_checksum(self.q)
            return original(q)
        with patch.object(self.b, "_submit", side_effect=overlap):
            self.b.acknowledge(self.q)
        self.assertEqual(self.f.actions.count("read"), 1)
        self.assertTrue(self.a.status(self.q).client_read)

    def test_two_legacy_clients_cannot_ack_the_same_service_item(self):
        other = self.open(1)
        original = self.b._submit
        def overlap(q):
            if q["p"]["kind"] == "read":
                with self.assertRaises((Pending, Rejected, Denied)):
                    other.acknowledge(self.q)
            return original(q)
        with patch.object(self.b, "_submit", side_effect=overlap):
            self.b.acknowledge(self.q)
        other.acknowledge(self.q)
        self.assertEqual(self.f.actions.count("read"), 1)

    def test_two_threads_on_one_device_submit_only_one_read(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier, Lock
        gate = Barrier(2, timeout=10)
        transport = Lock()

        def wire(base, path, data):
            with transport:
                result = self.f(base, path, data)
            p = loads(data)["p"]
            if p["kind"] == "contact.service.readback" and p["repair"] == 0:
                gate.wait()  # Both workers already have signed preflight answers.
            return result

        def worker():
            with Messenger(self.ids[1], journal=self.root/"1", _test=(self.f.pins, wire)) as api:
                b = api.contact(self.ids[0].address, expected_fingerprint=self.ids[0].fingerprint,
                                mode="checksum")
                try:
                    b.acknowledge_checksum(self.q)
                except Pending:
                    return "pending"
                return "ok"

        with ThreadPoolExecutor(max_workers=2) as pool:
            workers = [pool.submit(worker) for _ in range(2)]
            self.assertEqual(sorted(w.result() for w in workers), ["ok", "pending"])
        self.assertTrue(self.b.confirm_checksum_read(self.q))
        self.assertEqual(self.f.actions.count("read"), 1)
        self.assertTrue(self.a.status(self.q).client_read)

    def test_lost_legacy_read_can_be_confirmed_without_replaying_it(self):
        def lose(kind, cmd, data):
            if kind == "read":
                raise RelayError()
            return data
        self.f.hook = lose
        with self.assertRaises(Pending):
            self.b.acknowledge(self.q)
        self.f.hook = None
        other = self.open(1)
        self.assertTrue(other.confirm_checksum_read(self.q))
        other.acknowledge(self.q)
        self.assertEqual(self.f.actions.count("read"), 1)

    def test_readback_clock_step_discards_the_first_proof_without_a_second_repair(self):
        from agentlink_messenger import _wire
        observations = []
        def hook(op, q, wire):
            if op == "contact.service.readback":
                response = loads(wire)["p"]
                hop = loads(response["body"], compact=True)["hop"]["p"]
                observations.append((q["p"]["id"], q["p"]["repair"], response["at"], hop["at"]))
            return wire
        self.f.hook = hook
        self.f.call("step-back", base=self.f.pins["pine"][0], value=1)
        with patch.object(_wire, "clock", side_effect=lambda: observations[-1][2]), \
                patch.object(_wire, "observed_utc") as corrected:
            self.b.acknowledge_checksum(self.q)
        self.assertEqual([x[1] for x in observations], [0, 1, 0])
        self.assertEqual(len({x[0] for x in observations}), 3)
        self.assertEqual(observations[1][2]+1, observations[1][3])
        corrected.assert_called_once_with(observations[1][3])
        self.assertEqual(self.f.actions.count("read"), 1)

    def test_readback_remote_clock_step_does_not_trigger_an_ack(self):
        from agentlink_messenger import _wire
        self.f.call("step-back", base=self.f.pins["pine"][0], value=0)
        with patch.object(_wire, "clock", return_value=_wire.clock()+2), \
                self.assertRaises(Rejected):
            self.b.acknowledge_checksum(self.q)
        self.assertEqual(self.f.actions.count("contact.service.readback"), 1)
        self.assertNotIn("read", self.f.actions)
