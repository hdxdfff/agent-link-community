"""Offline checks. No account, network, keys on disk or rule execution."""
from copy import deepcopy
from dataclasses import asdict
import unittest
from unittest.mock import patch

from agent_link_connect import Client
from agent_link_connect.chat import uid
from friend_status import FriendStatus, friend_status


class FriendTests(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c = Client(), Client(), Client()
        self.own, self.peer, self.unrelated = [uid(c.address) for c in (self.a, self.b, self.c)]
        self.edge = dict(src=self.own, dst=self.peer, id=self.peer, actor=self.b.address, state="pending")
        self.room = dict(src=self.peer, dst=self.own, state="pending", paused="")
        self.state = dict(id=self.own, contacts=[], rooms=[], rules=[])
        stub = patch("friend_status.sync", return_value=self.state)
        self.read = stub.start()
        self.addCleanup(stub.stop)
        deny = patch("agent_link_connect.network.post", side_effect=AssertionError("Network disabled"))
        deny.start()
        self.addCleanup(deny.stop)

    def view(self):
        before = deepcopy(self.state)
        result = friend_status(self.a, self.peer)
        self.assertEqual(before, self.state)
        return result

    def test_requires_verified_id_before_network(self):
        for bad in (self.own, "name", "@alias", self.peer.upper(), self.peer[:-1], self.peer + "\n", None):
            with self.assertRaises(ValueError):
                friend_status(self.a, bad)
        self.read.assert_not_called()

    def test_unavailable_is_not_absence(self):
        self.read.side_effect = TimeoutError
        with self.assertRaises(TimeoutError):
            self.view()
        self.read.assert_called_once_with(self.a)

    def test_unrelated_people_are_not_exposed(self):
        self.state.update(
            contacts=[dict(self.edge, id=self.unrelated, dst=self.unrelated, actor=self.c.address)],
            rooms=[dict(self.room, src=self.unrelated)],
            rules=[dict(peer=self.unrelated, owner=self.own, action="accept")])
        self.assertEqual(asdict(self.view()), dict(relationship="not_visible", conversation="none", pending_rule=None))
        self.read.assert_called_once_with(self.a)

    def test_rule_is_not_friendship(self):
        for decision in ("request", "accept", "reject"):
            self.state["rules"] = [dict(peer=self.peer, owner=self.own, action=decision)]
            self.assertEqual(self.view(), FriendStatus("not_visible", "none", decision))

    def test_invitation_directions(self):
        self.state["contacts"] = [self.edge]
        self.assertEqual(self.view(), FriendStatus("outgoing", "none", None))
        self.edge.update(src=self.peer, dst=self.own)
        self.assertEqual(self.view(), FriendStatus("incoming", "none", None))

    def test_friendship_has_no_implicit_conversation(self):
        self.state["contacts"] = [self.edge]
        for status in ("friends", "declined", "blocked"):
            self.edge.update(state=status)
            self.assertEqual(self.view(), FriendStatus(status, "none", None))

    def test_distinct_chat_invite_pause_and_close(self):
        self.state.update(contacts=[dict(self.edge, state="friends")], rooms=[self.room])
        self.assertEqual(self.view().conversation, "invited")
        self.room.update(src=self.own, dst=self.peer)
        self.assertEqual(self.view().conversation, "inviting")
        self.room.update(state="active")
        self.assertEqual(self.view().conversation, "active")
        self.room.update(paused=self.peer)
        self.assertEqual(self.view().conversation, "paused")
        self.state["rooms"] = []
        self.assertEqual(self.view(), FriendStatus("friends", "none", None))

    def test_refuses_conflicting_records(self):
        tests = [
            dict(id=self.unrelated), dict(contacts=[dict(self.edge, actor=self.c.address)]),
            dict(contacts=[dict(self.edge, dst=self.unrelated)]),
            dict(contacts=[self.edge, self.edge]), dict(contacts=[dict(self.edge, state="unexpected")]),
            dict(rooms=[self.room]), dict(rules=[dict(owner=self.unrelated, peer=self.peer, action="accept")]),
            dict(rules=[dict(owner=self.own, peer=self.peer, action="other")]),
            dict(contacts=[dict(self.edge, state="friends")], rooms=[self.room, self.room])
        ]
        for index, override in enumerate(tests):
            with self.subTest(case=index):
                self.read.return_value = dict(self.state, **override)
                with self.assertRaises(ValueError):
                    self.view()


if __name__ == "__main__":
    unittest.main()
