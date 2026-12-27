"""Saved-contact lifecycle. Uses ephemeral local fixtures, never the public relay."""
from __future__ import annotations

import contextlib
import io
import json
import os
from pathlib import Path
import secrets
import tempfile
import unittest
from types import SimpleNamespace as NS
from unittest.mock import Mock, patch

import agent_link_pair as b

HERE = Path(__file__).resolve().parent


class Pairing(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.profile=self.root/"visitor"
        self.phrase=secrets.token_urlsafe(24)
        self.peer=b.Identity("summit")
        self.menu=b.policy(json.loads((HERE/"receipt.json").read_bytes()))

    def create(self):
        self.own=b.make_profile(self.profile,"requester",self.phrase)
        return self.own

    def pin(self):
        self.create()
        self.contact=b.pin_once(self.profile,self.own,b.create_card(self.peer),
                                self.peer.fingerprint,"SAVE CONTACT")
        return self.contact

    def test_no_secret_from_a_pipe(self):
        with patch("sys.stdin",io.StringIO("never use this\n")),patch("getpass.getpass") as read:
            with self.assertRaisesRegex(b.Halt,"interactive-terminal"):
                b.passphrase()
            read.assert_not_called()

    def test_refuse_an_empty_short_or_nonlocal_passphrase(self):
        for v in ("", "x"*15, "z"*1025):
            with self.assertRaisesRegex(b.Halt,"profile-input"):
                b.make_profile(self.profile,"requester",v)
        self.assertFalse(self.profile.exists())

    def test_two_processes_cannot_share_a_live_profile_lock(self):
        self.create()
        with b.profile_lock(self.profile):
            with self.assertRaisesRegex(b.Halt,"profile-in-use"):
                with b.profile_lock(self.profile):
                    self.fail()
        with b.profile_lock(self.profile) as locked:
            self.assertEqual(locked,self.profile)

    def test_a_changed_vault_or_password_never_opens_a_profile(self):
        self.create()
        with self.assertRaises(Exception):
            b.unlock(self.profile,secrets.token_urlsafe(20))
        path=self.profile/b.PROFILE_VAULT
        raw=path.read_bytes()
        self.assertNotIn(self.phrase.encode(),raw)
        path.write_bytes(raw[:len(raw)//2])
        with self.assertRaises(Exception):
            b.unlock(self.profile,self.phrase)

    def test_pins_survive_a_fresh_unlock_without_cleartext_addresses(self):
        self.pin()
        another=b.unlock(self.profile,self.phrase)
        self.assertEqual(another.fingerprint,self.own.fingerprint)
        self.assertEqual(b.partner(self.profile,another),self.contact)
        for p in self.profile.iterdir():
            if p.is_file():
                self.assertNotIn(self.contact.address.encode(),p.read_bytes())
                self.assertNotIn(self.phrase.encode(),p.read_bytes())
        with self.assertRaisesRegex(b.Halt,"already-paired"):
            b.pin_once(self.profile,self.own,b.create_card(self.peer),self.peer.fingerprint,"SAVE CONTACT")

    def test_card_name_cannot_substitute_for_confirmation(self):
        self.create()
        other=b.Identity("link")
        for card,pin,answer in [(self.peer,self.own.fingerprint,"SAVE CONTACT"),
                                 (self.peer,self.peer.fingerprint,"ok"),
                                 (self.own,self.own.fingerprint,"SAVE CONTACT"),
                                 (other,other.fingerprint,"SAVE CONTACT")]:
            with self.assertRaises(b.Halt):
                b.pin_once(self.profile,self.own,b.create_card(card),pin,answer)
        with self.assertRaisesRegex(b.Halt,"pair-first"):
            b.partner(self.profile,self.own)

    def test_cannot_replace_a_previous_profile(self):
        self.pin()
        with self.assertRaises(FileExistsError):
            b.make_profile(self.profile,"responder",self.phrase)
        self.assertEqual(b.partner(self.profile,self.own),self.contact)

    def test_old_profile_is_rejected_before_a_new_grant_or_turn(self):
        self.pin()
        view,scope=b.room(self.root/"new","requester",self.menu,self.own,[2],
                          returning=(self.peer.fingerprint,0))
        with patch.object(b,"Messenger") as api:
            peer=api.return_value.__enter__.return_value.contact.return_value
            peer.grant.return_value=NS(rev=2,mask=0,until=0)
            with self.assertRaisesRegex(b.Halt,"stale-profile"):
                b.exchange(self.own,self.peer.address,self.peer.fingerprint,view,scope,self.menu,
                           realtime=True,remember=Mock())
            peer.allow.assert_not_called()
            peer.wait_invitation.assert_not_called()
        for n in ["opening","granted","turn","accepted"]:
            self.assertFalse((view/(n+".json")).exists())

    def test_another_pin_or_unbound_storage_is_denied_locally(self):
        self.pin()
        view,scope=b.room(self.root/"new","requester",self.menu,self.own,[2],
                          returning=(self.peer.fingerprint,0))
        bad=b.Identity("summit")
        with patch.object(b,"Messenger") as api:
            for address,remember in [(self.peer,None),(bad,Mock())]:
                with self.assertRaises(b.Halt):
                    b.exchange(self.own,address.address,address.fingerprint,view,scope,self.menu,
                               realtime=True,remember=remember)
            api.assert_not_called()

    def test_contact_profile_never_sits_inside_the_assistant_room(self):
        self.pin()
        with self.assertRaisesRegex(b.Halt,"separate-room"):
            b.returning(self.profile,self.own,self.contact,0,self.profile/"sub",self.menu,[2],True)

    def test_no_implicit_approval_on_previous_contact(self):
        self.pin()
        with patch("builtins.input",return_value="SAVE CONTACT"),patch.object(b,"exchange") as action, \
             contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaisesRegex(b.Halt,"not-approved"):
                b.returning(self.profile,self.own,self.contact,0,self.root/"sub",self.menu,[2],True)
        action.assert_not_called()

    def test_unfinished_or_different_permission_must_not_resume(self):
        for revision,mask,until in [(4,1,0),(2,1,44),(0,0,0),(3,1,72),(2,0,1),(4,0,0)]:
            with self.assertRaises(b.Halt):
                b.require_closed(NS(rev=revision,mask=mask,until=until),2)
        b.require_closed(NS(rev=2,mask=0,until=0),2)

    def test_emergency_close_requires_expected_local_next_and_owner(self):
        peer=Mock()
        current=NS(rev=5,mask=1,until=1)
        for v,prev,text in [(current,2,"REVOKE 5"),(current,4,"REVOKE 3"),(NS(rev=5,mask=3),4,"REVOKE 5")]:
            with self.assertRaises(b.Halt):
                b.withdraw_pending(peer,v,prev,text)
        peer.revoke_with_receipt.assert_not_called()
        b.withdraw_pending(peer,current,4,"REVOKE 5")
        peer.revoke_with_receipt.assert_called_once_with(expected_grant=current)

    def test_unsigned_receipt_cannot_advance_a_checkpoint(self):
        self.pin()
        with self.assertRaises(Exception):
            b.record_cut(self.profile,self.own,self.contact,0,b'{"rev":2,"mask":0}')
        self.assertEqual(b.checkpoint(self.profile,self.own,self.contact),0)

    def test_out_of_order_recovery_never_advances_or_grants(self):
        self.pin()
        f=self.profile/"closed"/"4.alcut"
        b.deliver(f,b"placeholder")
        with self.assertRaisesRegex(b.Halt,"checkpoint-gap"):
            b.checkpoint(self.profile,self.own,self.contact)
        with patch.object(b,"validate_cut"),patch.object(b,"record_cut") as write:
            with self.assertRaisesRegex(b.Halt,"relay-behind"):
                b.match_current(self.profile,self.own,self.contact,4,NS(rev=2),b"cut")
            write.assert_not_called()
