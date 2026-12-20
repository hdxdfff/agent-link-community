"""Exercise the local boundary. Never need live credentials or contact a relay."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import secrets
import threading
import unittest
from unittest.mock import patch

from agentlink_messenger import (Identity, Messenger, Grant, Denied, Rejected,
                                 create_card, inspect_card, RelayError)
from agentlink_messenger.__main__ import main
from agentlink_messenger._wire import PINS, clock


class AddressBook(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path = Path(t.name) / "journal.sqlite"
        self.a = Identity("link")
        self.b = Identity("summit")
        self.c = Identity("summit")
        self.card = create_card(self.b)
        self.api = Messenger(self.a, journal=self.path,
                             _test=(PINS, lambda *_: self.fail("Unexpected network use")))
        self.addCleanup(self.api.close)
        self.book = self.api.contacts

    def add(self, label="pilot", target=None, card=None):
        contact = target or self.b
        return self.book.add(label, self.card if card is None else card,
                             expected_fingerprint=contact.fingerprint)

    def forget(self, label="pilot"):
        with patch("agentlink_messenger.client.Contact.grant", return_value=Grant(0, 0, 0)):
            self.book.forget(label, expected_fingerprint=self.b.fingerprint)

    def test_offline_lifetime_and_nonces(self):
        k = inspect_card(self.card)
        self.assertEqual(k.address, self.b.address)
        self.assertEqual(k.fingerprint, self.b.fingerprint)
        self.assertEqual(k.home, "summit")
        self.assertEqual(k.expires-k.issued, 1800)
        self.assertNotEqual(inspect_card(create_card(self.b)).id, k.id)
        for t in (k.issued-61, k.expires):
            with patch("agentlink_messenger.cards.clock", return_value=t), self.assertRaises(Rejected):
                inspect_card(self.card)
        for t in (k.issued-60, k.expires-1):
            with patch("agentlink_messenger.cards.clock", return_value=t):
                self.assertEqual(inspect_card(self.card), k)

    def test_tamper_and_wrong_keys(self):
        original = self.card.split(".")
        other = create_card(self.c).split(".")
        for i, replacement in enumerate(["ALC0", "link", other[2], other[3],
                                         str(int(original[4])+1), other[5], other[6]]):
            bad = original.copy()
            bad[i] = replacement
            with self.subTest(i=i), self.assertRaises(Rejected):
                inspect_card(".".join(bad))

    def test_strict_framing(self):
        other = self.card.split(".")
        for value in (None, 0, b"x", self.card+"\n", self.card+".", self.card+"=", self.card[:-1],
                      self.card+"\x00", "Ａ"+self.card[1:], self.card.replace(".summit.", ".elsewhere."),
                      self.card.replace(other[4], "0"+other[4]), ". ".join(other),
                      self.card.replace(other[3], other[2]), "ALC1."+"x"*30000):
            with self.assertRaises(Rejected):
                inspect_card(value)
        signed_elsewhere = self.b._sign("allow", src=self.b.address, at=int(other[4]), id=other[5],
                                        v=1, until=int(other[4])+1800)
        other[6] = signed_elsewhere["sig"]
        with self.assertRaises(Rejected):
            inspect_card(".".join(other))

    def test_pins_and_ownership(self):
        with self.assertRaises(Rejected):
            self.add(target=self.c)
        with self.assertRaises(Rejected):
            self.add(target=self.a, card=create_card(self.a))
        for fp in (None, self.b.fingerprint[:8], self.b.fingerprint+" ", self.c.fingerprint, 0):
            with self.assertRaises(Rejected):
                self.book.add("x", self.card, expected_fingerprint=fp)
        for label in ("Me", "a@b", "official", "admin", "x\na", "你\u202e", "*", "a"*25, "ping:1", "官方", 0):
            with self.assertRaises(Rejected):
                self.add(label)
        self.assertFalse(self.book.list())
        with Messenger(self.a) as client, self.assertRaises(Rejected):
            client.contacts
        with Messenger(self.a, journal=self.path.parent/"foreign",
                       _test=({**PINS, "link": ("https://untrusted.invalid", "untrusted")}, None)) as client:
            with self.assertRaises(Rejected):
                client.contacts

    def test_persist_encrypted_no_grant_or_public_handle(self):
        name = "本地代号-908"
        saved = self.add(name)
        self.assertEqual(saved.address, self.b.address)
        self.assertEqual(self.book.open(name).address, self.b.address)
        with Messenger(self.a, journal=self.path) as api:
            self.assertEqual(api.contacts.list(), [saved])
            self.assertEqual(api.contacts.get(name), saved)
        data = self.path.read_bytes()
        for clear in (name, self.b.address, self.b.fingerprint, self.card.split(".")[5]):
            self.assertNotIn(clear.encode(), data)
        with self.assertRaises(Rejected):
            Messenger(self.c, journal=self.path)

    def test_card_deadline_under_lock(self):
        k = inspect_card(self.card)
        with patch("agentlink_messenger.cards.clock", side_effect=[k.expires-1,k.expires]):
            with self.assertRaises(Rejected):
                self.add()
        self.assertEqual(self.book.list(), [])

    def test_damaged_record_and_row_swap_fail_closed(self):
        self.add()
        self.add("other", self.c, create_card(self.c))
        db = self.api._db.db
        slot, cipher = db.execute("SELECT label_id,sealed FROM contact_entries LIMIT 1").fetchone()
        db.execute("UPDATE contact_entries SET sealed=? WHERE label_id!=?", (cipher, slot))
        with self.assertRaises(Rejected):
            self.book.list()
        db.execute("UPDATE contact_entries SET sealed=?", (b"0"*170,))
        with self.assertRaises(Rejected):
            self.book.open("pilot")

    def test_immutable_pins_and_same_key_reenrolment(self):
        self.add()
        for name,target in (("pilot",self.c), ("newname",self.b), ("pilot",self.b)):
            with self.assertRaises(Rejected):
                self.add(name,target,create_card(target))
        self.forget()
        self.assertEqual(self.book.list(), [])
        with self.assertRaises(Rejected):
            self.book.open("pilot")
        with self.assertRaises(Rejected):
            self.add()
        with self.assertRaises(Rejected):
            self.add("pilot",self.c,create_card(self.c))
        self.add("pilot",self.b,create_card(self.b))
        self.assertEqual(self.book.open("pilot").address, self.b.address)

    def test_concurrent_duplicate(self):
        barrier = threading.Barrier(2, timeout=8)
        def attempt(label):
            with Messenger(self.a, journal=self.path) as client:
                book = client.contacts
                barrier.wait()
                try:
                    book.add(label, self.card, expected_fingerprint=self.b.fingerprint)
                except Rejected:
                    return False
                return True
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(attempt, ["first", "second"])), 1)
        self.assertEqual(len(self.book.list()), 1)

    def test_forget_checks_pin_and_liveness(self):
        self.add()
        with self.assertRaises(Rejected):
            self.book.forget("pilot", expected_fingerprint=self.c.fingerprint)
        with patch("agentlink_messenger.client.Contact.grant", return_value=Grant(1,clock()+100,1)):
            with self.assertRaises(Denied):
                self.book.forget("pilot", expected_fingerprint=self.b.fingerprint)
        with patch("agentlink_messenger.client.Contact.grant", side_effect=RelayError()):
            with self.assertRaises(RelayError):
                self.book.forget("pilot", expected_fingerprint=self.b.fingerprint)
        self.assertEqual(len(self.book.list()), 1)
        self.forget()

    def test_changed_during_removal(self):
        self.add()
        def replace():
            self.forget()
            self.add("pilot", self.b, create_card(self.b))
            return Grant(2,0,0)
        with patch("agentlink_messenger.client.Contact.grant", side_effect=replace), self.assertRaises(Rejected):
            self.book.forget("pilot", expected_fingerprint=self.b.fingerprint)
        self.assertEqual(len(self.book.list()), 1)

    def test_terminal_does_not_disclose_expected_or_grant(self):
        def once(command, answers=()):
            out = StringIO()
            with patch("sys.stdin.isatty",return_value=True), redirect_stdout(out), redirect_stderr(out), \
                    patch.object(out, "isatty",return_value=True), \
                    patch("agentlink_messenger.console._password",return_value=secret), \
                    patch("builtins.input",side_effect=list(answers)), \
                    patch("agentlink_messenger._https.HTTPS.__call__",side_effect=AssertionError("Network")):
                rc = main([*command, "--home", str(self.path.parent), "--zh"])
            self.assertNotIn(secret, out.getvalue())
            return rc,out.getvalue()
        secret = secrets.token_urlsafe(30)
        self.a.save(self.path.parent/"identity.json",secret)
        rc, text = once(["card"])
        self.assertEqual(rc,0)
        self.assertNotIn(self.a.fingerprint,text)
        card, = [t for t in text.splitlines() if t.startswith("ALC1.")]
        self.assertEqual(inspect_card(card).address,self.a.address)
        rc, text = once(["card","--fingerprint-only"])
        self.assertIn(self.a.fingerprint,text)
        self.assertNotIn("ALC1.",text)
        for finger in (self.c.fingerprint,self.b.fingerprint):
            rc, text = once(["add","nova"], [self.card, finger])
            self.assertEqual(rc, int(finger!=self.b.fingerprint))
            self.assertNotIn(self.b.fingerprint,text)
        self.assertIn(self.b.fingerprint,once(["contacts"])[1])
        self.assertEqual(once(["stored","--with","nova","--revision","1"])[0],0)
        self.assertEqual(once(["stored","--with","nova","--fingerprint",self.c.fingerprint,"--revision","1"])[0],1)
        self.assertEqual(once(["stored","--with","unknown","--revision","1"])[0],1)
