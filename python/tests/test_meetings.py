"""The actual DO handler over stdin. Only local fixture keys replace the two pins."""
from dataclasses import replace
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import (Identity, Messenger, Rejected, RelayError, match_meetings,
                                 verify_meeting, create_card)
from relay_cases import RelayCases
from folio_cases import FolioCases
from agentlink_messenger._wire import PINS, dumps, loads

HERE = Path(__file__).resolve().parent


class Reject(unittest.TestCase):
    def test_requires_two_real_pins_and_storage(self):
        a = Identity("link")
        with Messenger(a, _test=(PINS, None)) as m:
            with self.assertRaises(Rejected):
                m.meetings
        with tempfile.TemporaryDirectory() as d:
            with Messenger(a, journal=Path(d)/"x", _test=({**PINS, "summit": ("https://invalid.example", "unknown")}, None)) as m:
                with self.assertRaises(Rejected):
                    m.meetings

    def test_malformed_records(self):
        for item in (b"", b"null", b"{}", b"[]", b"\xff", b"X"*7601, {}, None):
            with self.assertRaises(Rejected):
                verify_meeting(item)


@unittest.skipUnless(shutil.which("node"), "Node required to run both real home handlers")
class Introduction(FolioCases, RelayCases, unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.server = subprocess.Popen(["node", "--no-warnings", str(HERE/"meeting_fixture.mjs")],
                                       stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(self.stop)
        data = loads(self.server.stdout.readline())
        self.pins = {k: (p["url"], p["key"]) for k, p in data.items()}
        for module in ("cards", "meetings", "meeting_receipt", "exchange_receipt", "contact_conversation", "proof_share", "parcel"):
            context = patch("agentlink_messenger." + module + ".PINS", self.pins)
            context.start()
            self.addCleanup(context.stop)
        self.i, self.j = Identity("link"), Identity("summit")
        self.calls = []
        self.drop = self.alter = None
        self.one = self.client(self.i, "one")
        self.two = self.client(self.j, "two")
        self.a = self.one.meetings
        self.b = self.two.meetings

    def stop(self):
        self.server.stdin.close()
        self.server.stdout.close()
        self.assertEqual(self.server.wait(timeout=5), 0)

    def client(self, who, name):
        m = Messenger(who, journal=self.root/name, _test=(self.pins, self.request))
        self.addCleanup(m.close)
        return m

    def js(self, **args):
        self.server.stdin.write(dumps(args)+b"\n")
        self.server.stdin.flush()
        return loads(self.server.stdout.readline(), 135000 if args.get("path") == "/v1/parcel" else 60000)

    def request(self, base, path, data):
        if not getattr(self, "allow_delivery", False):
            self.assertEqual(path, "/v1/meet")
        self.assertIn(path, ("/v1/meet", "/v1/cmd"))
        q = loads(data)
        self.calls.append(q)
        mode, self.alter = self.alter, None
        r = self.js(base=base, path=path, body=data.decode(), op=mode)
        if r["status"] != 200:
            raise RelayError(r["status"])
        if q["p"]["kind"] == self.drop:
            self.drop = None
            raise RelayError()
        self.last = dumps(r["data"])
        return self.last

    def together(self):
        start = self.a.invite("away")
        self.assertIsNone(start.peer_fingerprint)
        self.assertEqual(start.status, "invited")
        preview = self.b.preview(start.locator)
        self.assertEqual(preview.inviter_fingerprint, self.i.fingerprint)
        guest = self.b.join("base", preview)
        host = self.a.resume("away")
        self.assertEqual((guest.status, host.status), ("compare", "compare"))
        self.assertNotEqual(guest.code, host.code)
        return host, guest

    def empty(self):
        self.assertEqual(self.js(op="count"), {"outbound": 0, "model": 0, "grants": [0, 0], "mail": [0, 0]})

    def finish(self):
        f, g = self.together()
        pending = self.a.confirm("away", expected_peer_code=g.code)
        self.assertEqual(pending.status, "waiting")
        self.assertIsNone(pending.receipt)
        self.assertEqual(self.one.contacts.list(), [])
        ready = self.b.resume("base")
        self.assertTrue(ready.peer_confirmed)
        self.assertIsNone(ready.contact)
        two = self.b.confirm("base", expected_peer_code=f.code)
        self.assertEqual(two.status, "saved")
        self.assertEqual(two.contact.address, self.i.address)
        one = self.a.resume("away")
        self.assertEqual(one.contact.address, self.j.address)
        self.empty()
        return one, two

    def conversation_case(self, requester, other=False, turns=1, *, early=False, established=None, key="test-operator"):
        from agentlink_messenger import Handler
        from test_service import bounded_answer
        self.assertTrue(self.js(op='independent-clock'))
        a, b = established or self.finish()
        self.allow_delivery = True
        if other:
            visitor = self.client(Identity("link"), "foreign")
            client = visitor.contact(self.j.address, expected_fingerprint=self.j.fingerprint)
            server = self.two.contact(visitor.address, expected_fingerprint=visitor.fingerprint)
        else:
            client, server = self.one.contacts.open("away"), self.two.contacts.open("base")
        if requester == "guest":
            client, server = server, client
        start = client.allow(seconds=600)
        prior = server.allow(seconds=3600)
        server.revoke(revision=prior.rev)
        grant = server.allow(seconds=3600)
        self.assertNotEqual(start.rev, grant.rev)
        owner = server.responder(key=key)
        sequence = []

        def respond(event):
            if event.phase == "listening" and not sequence:
                m, = client.receive()
                inv = client.invitation(m)
                req = client.request_session(inv.session)
                sequence.append(req.authorize(inv, questions=["Test utterance #"+str(i+1) for i in range(turns)],
                                              expected_grant=start, confirm_booking=inv.booking, until=inv.until))
            if event.phase in ("listening", "submitted"):
                req = client.request_session(sequence[0].session)
                if early and event.phase == "submitted" and not interrupted:
                    # Regress the relay *only* at the final read-only review.
                    # The link and both read records already exist.
                    confirm = client.confirm_answer_read
                    def first_attempt(mid):
                        def call(**kw):
                            p = loads(kw["body"])["p"]
                            if p["kind"] == "talk.review":
                                kw["op"] = "before-confirm"
                            return original(**kw)
                        original = self.js
                        with patch.object(self, "js", side_effect=call):
                            return confirm(mid)
                    with patch.object(client, "confirm_answer_read", side_effect=first_attempt):
                        with self.assertRaises(RelayError) as err:
                            req.advance(confirm_code=sequence[0].code)
                    self.assertEqual(err.exception.status, 410)
                    self.assertEqual(req.status().phase, "confirming")
                    self.assertEqual(req.status().confirmed, 0)
                    interrupted.append(self.calls[-1]["p"])
                    self.assertEqual(interrupted[0]["kind"], "talk.review")
                    # An explicit resume may refresh observations only.
                    before = len(self.calls)
                    req = client.request_session(sequence[0].session)
                    req.advance(confirm_code=sequence[0].code)
                    issued = [q["p"] for q in self.calls[before:]]
                    self.assertTrue(all(q["kind"] in ("grant","talk.review") for q in issued))
                    fresh, = [q for q in issued if q["kind"] == "talk.review"]
                    self.assertNotEqual(fresh["id"], interrupted[0]["id"])
                    for key in ("booking", "target", "reply", "rev", "other"):
                        self.assertEqual(fresh[key], interrupted[0][key])
                    return
                req.advance(confirm_code=sequence[0].code)

        interrupted = []
        report = owner.run(Handler(bounded_answer, revision="unit-test"), expected_grant=grant,
                           turns=turns, seconds=300, notify=respond, realtime=False)
        self.assertEqual(len(interrupted), int(early))
        packet = client.request_session(sequence[0].session).export()
        proof = owner.export()
        first = client.revoke_with_receipt(expected_grant=start)
        second = server.revoke_with_receipt(expected_grant=grant)
        codes = dict(host_code=a.code, guest_code=b.code, conversation_code=report.code)
        return [a.receipt.to_bytes(), b.receipt.to_bytes(), proof, packet, first.to_bytes(),
                second.to_bytes()], codes, client

    def check_conversation(self, role, turns):
        from agentlink_messenger import verify_contact_conversation as verify
        from agentlink_messenger.meeting_console import offline
        from types import SimpleNamespace
        files, codes, contact = self.conversation_case(role, turns=turns)
        rotated = contact.revoke_with_receipt(expected_grant=contact.allow(seconds=900))
        before = len(self.calls)
        accepted = verify(*files, **codes)
        self.assertEqual((accepted.requester_role, accepted.conversation.confirmed), (role, turns))
        self.assertEqual((accepted.requester_revocation.revision, accepted.owner_revocation.revision), (1, 3))
        self.assertEqual(accepted.conversation.signatures, 2+12*turns)
        self.assertFalse(accepted.model_verified or accepted.independent_operators_verified)
        self.assertEqual(accepted, verify(files[1],files[0],*files[2:4],files[5],files[4],**codes))
        for i, part in enumerate(files):
            for bad in (part[:-4], files[i^1], b"{}", b"[]", b"null", b"unknown"):
                with self.assertRaises(Rejected):
                    verify(*files[:i], bad, *files[i+1:], **codes)
        with self.assertRaises(Rejected):
            verify(*files[:4], rotated.to_bytes(), files[-1], **codes)
        for name in codes:
            with self.assertRaises(Rejected):
                verify(*files, **{**codes, name:"a"*64})
        paths = [self.root/("record-"+str(i)) for i in range(6)]
        for path, record in zip(paths, files):
            path.write_bytes(record)
        args = SimpleNamespace(action="verify-contact-talk", ask_codes=False, first=paths[0], second=paths[1],
                               talk=paths[2:4], revoked=paths[4:], **codes)
        summary = offline(args)
        self.assertEqual((summary["signed_revocations"],summary["code"]), (2,accepted.code))
        self.assertFalse(summary["authorization_by_meeting"] or summary["current_grants_checked"])
        self.assertEqual(before, len(self.calls))
        sample = dict(pins={k:dict(url=p[0], key=p[1]) for k,p in self.pins.items()}, codes=codes,
                      rotated=rotated.to_bytes().decode(), files=[f.decode() for f in files])
        run = subprocess.run(["node", "--no-warnings", str(HERE/"closed_check.mjs")],
                             input=dumps(sample), capture_output=True, timeout=25, check=True)
        js = loads(run.stdout)
        self.assertEqual((js["code"],js["requesterRole"],js["confirmed"]), (accepted.code,role,turns))

    def test_two_valid_sessions_same_peers_cannot_be_mixed(self):
        from agentlink_messenger import review_share, seal_share, match_share, verify_contact_conversation
        established = self.finish()
        sessions = []
        for key in ("trial-a", "trial-b"):
            data, codes, _ = self.conversation_case("host", established=established, key=key)
            expected = verify_contact_conversation(*data, **codes).code
            first, other = (data[0], data[3], data[4]), (data[1], data[2], data[5])
            view = review_share(*first)
            left = seal_share(self.i, *first, expected_peer_fingerprint=self.j.fingerprint, approve=view.approval)
            self.assertEqual(expected, match_share(self.j, *other, left,
                                                    expected_peer_fingerprint=self.i.fingerprint).code)
            sessions.append((first, other, left, view))
        for i in (0,1):
            first, other, _, view = sessions[i]
            _, _, stranger, previous = sessions[1-i]
            self.assertNotEqual(view.session, previous.session)
            self.assertNotEqual(view.pair, previous.pair)
            with self.assertRaises(Rejected):
                match_share(self.j, *other, stranger, expected_peer_fingerprint=self.i.fingerprint)
            with self.assertRaises(Rejected):
                seal_share(self.i, *first, expected_peer_fingerprint=self.j.fingerprint, approve=previous.approval)
            with self.assertRaises(Rejected):
                review_share(first[0], first[1], sessions[1-i][0][2])

    def test_private_container_requires_original_approval_and_peer_signature(self):
        from agentlink_messenger import review_share, seal_share, match_share
        from agentlink_messenger._wire import b64, clock, sha
        from nacl.public import Box, PrivateKey
        from nacl import utils
        rows, _, _ = self.conversation_case("host")
        left, right = (rows[0], rows[3], rows[4]), (rows[1], rows[2], rows[5])
        before = len(self.calls)
        mine, theirs = self.i, self.j
        view = review_share(*left)
        recipient = dict(expected_peer_fingerprint=mine.fingerprint)
        recorded = dict(introduction=loads(left[0]), conversation=loads(left[1]), withdrawal=loads(left[2]))
        def test_file(who=mine, *, margin=False, **edits):
            one = PrivateKey.generate()
            nonce = utils.random(24)
            wrapper = dict(format="agentlink.proof-share.1", ephemeral=b64(bytes(one.public_key)),
                           nonce=b64(nonce))
            content = sha(dumps(["AgentLink/ProofShare/1/content", *(sha(dumps(loads(f))) for f in left)]))
            fields = dict(at=clock(), src=mine.address, dst=theirs.address, role=view.role, pair=view.pair,
                          session=view.session, content=content, ephemeral=wrapper["ephemeral"], nonce=b64(nonce))
            fields.update(edits)
            auth = who._sign("proof.share", **fields)
            data = dumps(dict(authorization=auth, **recorded))
            if margin:
                data += b"\t"
            wrapper["body"] = b64(Box(one, theirs._box.public_key).encrypt(data.ljust(90_112), nonce).ciphertext)
            return dumps(wrapper)
        self.assertEqual(match_share(theirs, *right, test_file(), **recipient).pair, view.pair)
        for bad in (test_file(Identity("link")), test_file(dst=mine.address), test_file(src=theirs.address),
                    test_file(session="f"*32), test_file(pair="a"*64), test_file(role="owner"),
                    test_file(at=clock()+600), test_file(at=view.observed_at-1), test_file(nonce="b"),
                    test_file(content="0"*64), test_file(ephemeral="a"), test_file(margin=True)):
            with self.assertRaises(Rejected):
                match_share(theirs, *right, bad, **recipient)
        with patch("agentlink_messenger.proof_share.clock", return_value=view.observed_at-1):
            with self.assertRaises(Rejected):
                seal_share(mine, *left, expected_peer_fingerprint=theirs.fingerprint, approve=view.approval)
        self.assertEqual(before, len(self.calls))

    def test_cli_writes_only_the_selected_new_file_and_never_changes_grants(self):
        import contextlib
        import io
        import secrets
        from agentlink_messenger.__main__ import main
        from agentlink_messenger import review_share, match_share
        data, _, _ = self.conversation_case("host")
        first, other = (data[0], data[3], data[4]), (data[1], data[2], data[5])
        view = review_share(*first)
        before = len(self.calls)
        password = secrets.token_hex(20)
        def paths(who, files, prefix):
            directory = self.root/prefix
            directory.mkdir()
            who.save(directory/"identity.json", password)
            names = []
            for n, blob in enumerate(files):
                path = directory/str(n)
                names.append(str(path))
                path.write_bytes(blob)
            return str(directory), names
        home, local = paths(self.i, first, "inviter")
        remote, peer = paths(self.j, other, "joiner")
        dest = self.root/"one.alproof"
        def command(*args, ok=True):
            out = io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main(list(args)), int(not ok))
            if ok:
                return loads(out.getvalue())
            self.assertEqual(out.getvalue(), "")
        seal = ("seal-share", *local, "--home", home, "--peer", self.j.fingerprint,
                "--out", str(dest), "--approve")
        with patch("agentlink_messenger.console._password", return_value=password) as unlock:
            self.assertEqual(command("review-share", *local)["approval"], view.approval)
            command(*seal, "a"*64, ok=False)
            self.assertFalse(dest.exists())
            unlock.assert_not_called()
            self.assertFalse(command(*seal, view.approval)["sent"])
            original = dest.read_bytes()
            command(*seal, view.approval, ok=False)
            self.assertEqual(dest.read_bytes(), original)
            result = command("match-share", *peer, "--home", remote, "--peer", self.i.fingerprint,
                             "--in", str(dest))
            self.assertEqual(unlock.call_count, 2)
            self.assertEqual(result["code"], match_share(self.j, *other, original,
                             expected_peer_fingerprint=self.i.fingerprint).code)
        self.assertFalse(result["grants_created"] or result["model_verified"])
        self.assertEqual(before, len(self.calls))

    def sharing(self, role, turns):
        from dataclasses import asdict
        from agentlink_messenger import review_share, seal_share, match_share, verify_contact_conversation
        from agentlink_messenger._wire import b64
        data, codes, contact = self.conversation_case(role, turns=turns)
        expected = verify_contact_conversation(*data, **codes)
        first = (data[0 if role == "host" else 1], data[3], data[4])
        other = (data[1 if role == "host" else 0], data[2], data[5])
        a, b = (self.i, self.j) if role == "host" else (self.j, self.i)
        before = len(self.calls)
        review = review_share(*first)
        opposite = review_share(*other)
        self.assertEqual((review.pair, review.peer_fingerprint, review.turns),
                         (opposite.pair, b.fingerprint, turns))
        self.assertNotEqual(review.approval, opposite.approval)
        self.assertEqual(review.role, "requester")
        self.assertEqual(opposite.role, "owner")
        self.assertEqual(review, review_share(*(b"\r\n"+f+b"\r\n" for f in first)))
        options = dict(expected_peer_fingerprint=b.fingerprint, approve=review.approval)
        for who, fp, ok in [(a, b.fingerprint, ""), (a, b.fingerprint, opposite.approval),
                            (a, a.fingerprint, review.approval), (b, b.fingerprint, review.approval),
                            (Identity(a.home), b.fingerprint, review.approval)]:
            with self.assertRaises(Rejected):
                seal_share(who, *first, expected_peer_fingerprint=fp, approve=ok)
        for n in range(3):
            for invalid in [other[n], b"{}", first[n][:-2], b"\xff", b"[]", b"0"]:
                with self.assertRaises(Rejected):
                    review_share(*first[:n], invalid, *first[n+1:])
        peer = dict(expected_peer_fingerprint=a.fingerprint)
        left = seal_share(a, *first, **options)
        copy = seal_share(a, *first, **options)
        right = seal_share(b, *other, **peer, approve=opposite.approval)
        self.assertEqual(len(left), len(right))
        x, y = loads(left, 121_000), loads(copy, 121_000)
        self.assertEqual(set(x), {"format", "nonce", "body", "ephemeral"})
        for field in ("nonce", "ephemeral", "body"):
            self.assertNotEqual(x[field], y[field])
        for value in (review.session, review.approval, review.pair, a.address, b.address,
                      review.peer_fingerprint, "Test utterance", "withdrawal"):
            self.assertNotIn(value.encode(), left)
        received = match_share(b, *other, left, **peer)
        self.assertEqual(received, match_share(b, *other, left, **peer))
        self.assertEqual(received.code, match_share(b, *other, copy, **peer).code)
        self.assertEqual(received.code, match_share(a, *first, right, expected_peer_fingerprint=b.fingerprint).code)
        self.assertEqual((received.code, received.turns), (expected.code, turns))
        self.assertFalse(received.grants_created or received.independent_operators_verified or
                         received.model_verified or received.current_grants_checked)
        invalid = [left[:-1], b"{}", b"\x00", b" " * 121_001, right,
                   left.replace(b'{"format":', b'{"format":"","format":')]
        invalid += [dumps({**x, k: y[k]}) for k in ("body", "nonce", "ephemeral")]
        invalid += [dumps({**x, k: val}) for k,val in
                    [("url","https://invalid.example"),("body",x["body"]+"="),
                     ("ephemeral",b64(bytes(32))),("format","agentlink.proof-share.2")]]
        for bad in invalid:
            with self.assertRaises(Rejected):
                match_share(b, *other, bad, **peer)
        with self.assertRaises(Rejected):
            match_share(b, *other, left, expected_peer_fingerprint=b.fingerprint)
        with self.assertRaises(Rejected):
            match_share(Identity(b.home), *other, left, **peer)
        # Only disposable simulated credentials cross this local test process pipe.
        sample = dict(pins={k:dict(key=p[1]) for k,p in self.pins.items()},
                      records=[f.decode() for f in other], parcel=left.decode(),
                      recipient=b.address, box=b64(bytes(b._box)), seed=b64(bytes(b._signing)),
                      expected=asdict(opposite), code=expected.code)
        run = subprocess.run(["node", "--no-warnings", str(HERE/"share_check.mjs")],
                             input=dumps(sample), capture_output=True, timeout=25)
        self.assertEqual(run.returncode, 0, "The local JS peer did not match the sealed fixture")
        result = match_share(a, *first, run.stdout, expected_peer_fingerprint=b.fingerprint)
        self.assertEqual(result.code, expected.code)
        self.assertEqual(before, len(self.calls))
        return first, other, a, b, left, right

    def test_host_shares_three_turns_and_guest_matches_in_node(self):
        self.sharing("host", 3)

    def test_guest_shares_one_turn_and_host_matches_in_node(self):
        self.sharing("guest", 1)

    def test_either_role_can_request_without_implicitly_granting_talk(self):
        self.check_conversation("guest",1)

    def test_clock_regression_after_answer_read_stops_then_resumes_only_existing_ids(self):
        from agentlink_messenger import verify_contact_conversation
        files, codes, _ = self.conversation_case("host", turns=3, early=True)
        accepted = verify_contact_conversation(*files, **codes)
        self.assertEqual(accepted.conversation.confirmed, 3)
        actions = [q["p"]["kind"] for q in self.calls]
        self.assertEqual(actions.count("agent.finish"), 3)
        self.assertEqual(actions.count("send"), 6)
        self.assertEqual(actions.count("read"), 9)

    def test_three_rounds_with_two_distinct_revocations(self):
        self.check_conversation("host",3)

    def test_complete_signed_dialogue_for_different_contact_rejected(self):
        from agentlink_messenger import verify_contact_conversation as verify
        files, codes, _ = self.conversation_case("host", other=True)
        with self.assertRaisesRegex(Rejected,"different addresses"):
            verify(*files,**codes)

    def test_verified_match_and_offline_file(self):
        a, b = self.finish()
        x, y = self.root/"first.meet", self.root/"second.meet"
        n = len(self.calls)
        a.receipt.save(x)
        b.receipt.save(y)
        with self.assertRaises(FileExistsError):
            a.receipt.save(x)
        p, q = x.read_bytes(), y.read_bytes()
        first, second = match_meetings(q, p, host_code=a.code, guest_code=b.code)
        self.assertEqual((first.role, second.role), ("host", "guest"))
        self.assertEqual(first.host_fingerprint, self.i.fingerprint)
        self.assertEqual(second.guest_fingerprint, self.j.fingerprint)
        self.assertEqual((first.signatures, second.signatures), (6, 5))
        for r, s, h, g in ((p,p,a.code,b.code),(q,p,b.code,a.code),(p,q,None,b.code)):
            with self.assertRaises(Rejected):
                match_meetings(r,s,host_code=h,guest_code=g)
        for key in ("query","receipt"):
            d = loads(p)
            d[key]["sig"] = d["receipt"]["sig"] if key == "query" else d["query"]["sig"]
            with self.assertRaises(Rejected):
                verify_meeting(dumps(d))
        self.assertEqual(self.a.resume("away").contact, a.contact)
        self.assertEqual(len(self.calls), n)
        with self.assertRaises(Rejected):
            self.b.cancel("base")
        self.assertFalse(any(x in p+q for x in (b'"away"', b'"base"', b'passphrase')))
        self.empty()

    def test_meeting_guests_may_invite_too(self):
        s = self.b.invite("base")
        p = self.a.preview(s.locator)
        self.a.join("away", p)
        self.b.resume("base")
        self.b.confirm("base", expected_fingerprint=self.i.fingerprint)
        a = self.a.confirm("away", expected_fingerprint=self.j.fingerprint)
        self.assertEqual(a.receipt.role, "guest")
        self.assertEqual(self.b.resume("base").receipt.role, "host")
        self.empty()

    def test_preview_discloses_no_agent_or_label(self):
        r = self.a.invite("同伴")
        for s in ("", "https://example.org", None, r.locator+".", r.locator+"=", r.locator.replace("link","other")):
            with self.assertRaises(Rejected):
                self.b.preview(s)
        with self.assertRaises(Rejected):
            self.a.preview(r.locator)
        self.assertEqual(len(self.calls), 1)
        p = self.b.preview(r.locator)
        self.assertEqual(set(self.calls[-1]["p"]), {"kind","room","id","at"})
        for preview in (replace(p, expires=p.expires+1),replace(p, inviter_fingerprint=self.j.fingerprint),
                        replace(p, _reply=b"null"),replace(p, locator=r.locator+"x")):
            with self.assertRaises(Rejected):
                self.b.join("hidden", preview)
        self.assertEqual(len(self.calls), 2)
        self.assertNotIn(self.j.address.encode(), dumps(self.calls))
        self.assertNotIn("同伴".encode(), dumps(self.calls))
        self.empty()

    def test_no_self_code_no_short_code_no_mixed_inputs(self):
        h, g = self.together()
        n = len(self.calls)
        for kw in ({},dict(expected_peer_code=h.code),dict(expected_peer_code=g.code[:10]),
                   dict(expected_fingerprint=self.i.fingerprint),dict(expected_peer_code=g.code.upper()),
                   dict(expected_peer_code=g.code, expected_fingerprint=self.j.fingerprint)):
            with self.assertRaises(Rejected):
                self.a.confirm("away", **kw)
        self.assertEqual(n,len(self.calls))
        self.assertFalse(self.one.contacts.list())
        self.empty()

    def test_replay_and_lying_relay(self):
        f, g = self.together()
        previous = self.last
        for mode in ("wrong-key","wrong-id","erase-join","alter-offer","extras","join-splice","stale"):
            self.alter = mode
            with self.assertRaises(Rejected):
                self.a.resume("away")
        with patch.object(self.one,"_request",return_value=previous):
            with self.assertRaises(Rejected):
                self.a.resume("away")
        self.b.confirm("base",expected_peer_code=f.code)
        self.a.resume("away")
        self.alter = "erase-guest"
        with self.assertRaises(Rejected):
            self.a.confirm("away",expected_peer_code=g.code)
        self.assertFalse(self.one.contacts.list())
        self.assertTrue(self.a.resume("away").contact)
        self.empty()

    def test_pending_and_cancellation(self):
        f,g = self.together()
        self.a.confirm("away", expected_peer_code=g.code)
        self.b.cancel("base")
        with self.assertRaises(Rejected):
            self.b.resume("base")
        with self.assertRaises(RelayError) as refusal:
            self.a.resume("away")
        self.assertEqual(refusal.exception.status,404)
        self.assertFalse(self.two.contacts.list() or self.one.contacts.list())
        self.empty()

    def test_lost_ack_restart_and_confirmation_conflict(self):
        self.drop = "meet.offer"
        with self.assertRaises(RelayError):
            self.a.invite("away")
        start = self.a.resume("away")
        preview = self.b.preview(start.locator)
        self.drop = "meet.join"
        with self.assertRaises(RelayError):
            self.b.join("base",preview)
        g = self.b.resume("base")
        h = self.a.resume("away")
        self.drop = "meet.confirm"
        with self.assertRaises(RelayError):
            self.a.confirm("away",expected_peer_code=g.code)
        with self.assertRaises(RelayError):
            self.a.confirm("away",expected_peer_code=g.code)
        self.one.close()
        self.js(op="restart")
        again = self.client(self.i,"one").meetings
        self.assertTrue(again.resume("away").confirmed)
        self.drop = "meet.confirm"
        with self.assertRaises(RelayError):
            self.b.confirm("base",expected_peer_code=h.code)
        self.assertEqual(self.two.contacts.list(),[])
        self.two.close()
        rec = self.client(self.j,"two").meetings.resume("base")
        self.assertEqual(rec.status, "saved")
        self.assertEqual(again.resume("away").status, "saved")
        self.empty()

    def test_encrypted_rest_and_expiry(self):
        f, g = self.together()
        values = self.one._db.db.execute("SELECT * FROM meetings").fetchone()
        for text in (b"away",self.i.address.encode(),self.j.address.encode(),g.code.encode(),g.locator.encode()):
            self.assertNotIn(text,b"".join(v if type(v) is bytes else str(v).encode() for v in values))
        with patch("agentlink_messenger.meetings.clock", return_value=f.expires):
            with self.assertRaises(Rejected):
                self.a.confirm("away", expected_peer_code=g.code)
            self.one.meetings
            self.assertFalse(self.one._db.db.execute("SELECT * FROM meetings").fetchall())
        self.empty()

    def test_tampered_local_record(self):
        self.together()
        self.one._db.db.execute("UPDATE meetings SET ciphertext=zeroblob(512)")
        with self.assertRaises(Rejected):
            self.a.resume("away")
        self.empty()

    def test_second_vault_cannot_inherit_first_confirmation(self):
        h,g = self.together()
        self.b.confirm("base",expected_peer_code=h.code)
        self.a.confirm("away",expected_peer_code=g.code)
        self.one.close()
        other = self.client(self.i,"other-journal")
        self.assertFalse(other.contacts.list())
        with self.assertRaises(Rejected):
            other.meetings.resume("away")
        with self.assertRaises(Rejected):
            self.client(self.j,"one")
        self.empty()

    def test_existing_pin_and_retired_labels_never_reassigned(self):
        self.one.contacts.add("pilot", create_card(self.j),expected_fingerprint=self.j.fingerprint)
        with self.assertRaises(Rejected):
            self.a.invite("pilot")
        self.one._db.db.execute("UPDATE contact_entries SET sealed=NULL")
        with self.assertRaises(Rejected):
            self.a.invite("pilot")
        self.assertFalse(self.calls)
        self.empty()

    def test_saved_evidence_cannot_recreate_a_forgotten_contact(self):
        a,b = self.finish()
        self.one._db.db.execute("UPDATE contact_entries SET sealed=NULL")
        with self.assertRaises(Rejected):
            self.a.resume("away")
        self.assertFalse(self.one.contacts.list())
        self.assertTrue(verify_meeting(a.receipt.to_bytes()))
        self.empty()

    def terminal(self, m, step, label, values=(), *, options=None, log=None, web=False):
        from agentlink_messenger.meeting_console import manage
        from types import SimpleNamespace
        args=SimpleNamespace(step=step,label=label,live=True,wait=0,out=options,with_web=web)
        answers=iter(values)
        lines=[] if log is None else log
        return manage(m,args,lambda zh,en:en,lines.append,lambda prompt:next(answers))

    def test_web_guide_uses_summit_and_a_fixed_empty_fragment(self):
        lines = []
        result = self.terminal(self.two, "invite", "left", ["invite"], web=True, log=lines)
        self.assertEqual(result["state"], "invited")
        self.assertEqual([x for x in lines if x.startswith("https://")],
                         ["https://agent-link-40.agentlink-lab.workers.dev/#meet"])
        self.assertEqual(sum(x.startswith("ALM1.summit.") for x in lines), 1)
        self.assertNotIn("ALM1", str(result))
        self.assertFalse(result["grants_created"])
        self.assertFalse(result["independent_operators_confirmed"])
        self.assertEqual(self.terminal(self.two, "cancel", "left", ["cancel"], web=True)["state"], "cancelled")
        self.empty()

    def test_web_guide_rejects_wrong_home_before_creating_or_contacting_any_peer(self):
        from types import SimpleNamespace
        from agentlink_messenger.meeting_console import validate
        with self.assertRaises(Rejected):
            validate(SimpleNamespace(step="join", label="x", live=True, wait=0, out=None, with_web=True, new="link"))
        with self.assertRaises(Rejected):
            self.terminal(self.one, "invite", "left", ["invite"], web=True)
        self.assertEqual(self.calls, [])
        self.empty()

    def test_web_join_requires_other_code_and_preserves_existing_no_grant_policy(self):
        a = self.a.invite("away")
        lines = []
        b = self.terminal(self.two, "join", "base", [a.locator, "join", ""], web=True, log=lines)
        self.assertEqual(b["state"], "compare")
        self.assertIn("复制我的码", str(lines))
        h = self.a.resume("away")
        self.assertNotIn(h.code, str(lines))
        guest = self.b.resume("base")
        self.a.confirm("away", expected_peer_code=guest.code)
        lines.clear()
        result = self.terminal(self.two, "resume", "base", [h.code], web=True, log=lines)
        self.assertEqual(result["state"], "saved")
        self.assertIn("save their receipt", str(lines))
        self.assertFalse(result["grants_created"])
        self.empty()

    def test_offline_codes_stay_out_of_arguments_and_summary(self):
        from types import SimpleNamespace
        from agentlink_messenger.meeting_console import offline
        a, b = self.finish()
        x, y = self.root/"host", self.root/"guest"
        a.receipt.save(x)
        b.receipt.save(y)
        args = SimpleNamespace(action="verify-meeting", first=y, second=x, ask_codes=True, zh=True,
                               host_code=None, guest_code=None)
        n = len(self.calls)
        with patch("sys.stdin.isatty", return_value=True), patch("sys.stdout.isatty", return_value=True), \
                patch("sys.stderr.isatty", return_value=True), \
                patch("agentlink_messenger.console._password", side_effect=[a.code, b.code, b.code, a.code]) as prompt:
            report = offline(args)
            self.assertTrue(report["paired"])
            self.assertNotIn(a.code, str(report))
            self.assertNotIn(b.code, str(report))
            self.assertIn("邀请方", prompt.call_args_list[0].args[0])
            with self.assertRaises(Rejected):
                offline(args)
        self.assertEqual(n, len(self.calls))
        self.empty()

    def test_offline_never_prompts_without_consent_and_private_terminal(self):
        from types import SimpleNamespace
        from agentlink_messenger.meeting_console import _inputs
        with patch("sys.stdin.isatty", return_value=False), \
                patch("agentlink_messenger.console._password", side_effect=AssertionError):
            for ask, h, g in [(True, None, None), (False, None, None), (True, "h", "g"),
                              (False, "h", None), (False, None, "g"), (True, "h", None)]:
                with self.assertRaises(Rejected):
                    _inputs(SimpleNamespace(ask_codes=ask, host_code=h, guest_code=g))
        self.assertEqual(self.calls, [])
        self.empty()

    def test_two_private_terminals_pause_reopen_and_export(self):
        out = []
        r = self.terminal(self.one,"invite","away",["invite"],log=out)
        self.assertEqual(r["state"],"invited")
        self.assertNotIn("ALM1",str(r))
        locator = next(x for x in out if x.startswith("ALM1."))
        other = []
        s = self.terminal(self.two,"join","base",[locator,"join",""],log=other)
        self.assertEqual(s["state"],"compare")
        b = self.b.resume("base")
        h = self.a.resume("away")
        self.assertIn(b.code,other)
        self.assertNotIn(h.code,other)
        x,y = self.root/"a.json",self.root/"b.json"
        self.assertEqual(self.terminal(self.one,"resume","away",[b.code],options=x)["state"],"waiting")
        self.assertFalse(x.exists())
        self.assertEqual(self.terminal(self.two,"resume","base",[h.code],options=y)["state"],"saved")
        self.assertEqual(self.terminal(self.one,"resume","away",options=x)["state"],"saved")
        from agentlink_messenger.meeting_console import offline
        from types import SimpleNamespace
        self.assertTrue(offline(SimpleNamespace(action="verify-meeting",first=x,second=y,
                                                host_code=h.code,guest_code=b.code))["paired"])
        with self.assertRaises(Rejected):
            self.terminal(self.two,"resume","base",options=x)
        self.empty()

    def test_terminal_decline_before_guest_identity_and_explicit_cancel(self):
        from agentlink_messenger import Denied
        with self.assertRaises(Denied):
            self.terminal(self.one,"invite","away",["yes"])
        self.assertFalse(self.calls)
        h = self.a.invite("away")
        with self.assertRaises(Denied):
            self.terminal(self.two,"join","base",[h.locator,""])
        self.assertEqual([x["p"]["kind"] for x in self.calls],["meet.offer","meet.preview"])
        self.assertNotIn(self.j.address.encode(),dumps(self.calls))
        with self.assertRaises(Denied):
            self.terminal(self.one,"cancel","away",[""])
        self.assertEqual(self.terminal(self.one,"cancel","away",["cancel"])["state"],"cancelled")
        self.empty()

    def test_confirmation_not_installed_on_failed_local_commit(self):
        h, g = self.together()
        self.a.confirm("away",expected_peer_code=g.code)
        import sqlite3
        with patch.object(self.b,"_snapshot",side_effect=sqlite3.OperationalError):
            with self.assertRaises(sqlite3.OperationalError):
                self.b.confirm("base",expected_peer_code=h.code)
        self.assertFalse(self.two.contacts.list())
        again = self.two.meetings.resume("base")
        self.assertTrue(again.contact)
        self.assertEqual(len(self.two.contacts.list()),1)
        self.empty()

    def test_signed_without_a_local_approval_cannot_import(self):
        h,g = self.together()
        self.a.confirm("away",expected_peer_code=g.code)
        # Simulate a different device with the same signing identity.
        from agentlink_messenger._wire import tag
        s,_ = self.b._load("base")
        request=self.b._sign("confirm",room=tag(s["offer"]),join=tag(s["join"]))
        self.b._request("link",request)
        with self.assertRaises(Rejected):
            self.b.resume("base")
        self.assertFalse(self.two.contacts.list())
        self.empty()

    def test_pending_list_is_local_and_omits_identifiers(self):
        s = self.a.invite("away")
        count = len(self.calls)
        items = self.one.meetings.pending()
        self.assertEqual((items[0].label, items[0].status), ("away","invite"))
        self.assertNotIn(s.locator, repr(items))
        self.assertEqual(len(self.calls),count)
        g = self.b.join("base",self.b.preview(s.locator))
        h = self.a.resume("away")
        self.assertEqual(self.a.pending()[0].status, "compare")
        self.a.confirm("away",expected_peer_code=g.code)
        self.assertEqual(self.a.pending()[0].status,"check")
        self.b.confirm("base",expected_peer_code=h.code)
        self.assertEqual(self.b.pending(),[])
        self.a.resume("away")
        self.assertEqual(self.a.pending(),[])
        self.empty()

    def delivery(self, first, second):
        from agentlink_messenger._wire import identifier
        a = first.contact(second.address,expected_fingerprint=second.identity.fingerprint,mode="checksum")
        b = second.contact(first.address,expected_fingerprint=first.identity.fingerprint,mode="checksum")
        a.allow(seconds=600)
        b.allow(seconds=600)
        q = a.request_checksum(identifier(),key="contact-check")
        self.assertEqual([msg.id for msg in b.receive()],[q.id])
        b.acknowledge_checksum(q.id)
        r = b.reply_checksum(q.id)
        self.assertEqual([msg.parent for msg in a.receive()],[q.id])
        a.acknowledge_checksum(r.id)
        l = a.exchange_receipt(q.id,r.id,role="request")
        x = b.exchange_receipt(q.id,r.id,role="result")
        a.revoke(revision=l.revision)
        b.revoke(revision=x.revision)
        return a.confirm_exchange_closure(l.to_bytes()), b.confirm_exchange_closure(x.to_bytes()), x

    def verify_service(self, role, switch=False):
        from agentlink_messenger import verify_contact_exchange
        a,b=self.finish()
        inputs = [self.one,self.client(Identity("summit"),"third") if switch else self.two]
        if role=="guest":
            inputs.reverse()
        self.allow_delivery=True
        p,q,early=self.delivery(*inputs)
        left,right = a.receipt.to_bytes(),b.receipt.to_bytes()
        codes = dict(host_code=a.code,guest_code=b.code,exchange_code=p.code)
        if switch:
            with self.assertRaisesRegex(Rejected,"different contacts"):
                verify_contact_exchange(left,right,p.to_bytes(),q.to_bytes(),**codes)
            return
        with self.assertRaises(Rejected):
            verify_contact_exchange(left,right,early.to_bytes(),p.to_bytes(),**codes)
        with self.assertRaises(Rejected):
            verify_contact_exchange(left,right,p.to_bytes(),p.to_bytes(),**codes)
        before = len(self.calls)
        case = verify_contact_exchange(right,left,q.to_bytes(),p.to_bytes(),**codes)
        self.assertEqual(case.requester_role,role)
        self.assertEqual(case.exchange.closures,2)
        self.assertFalse(case.exchange.independent_operators_confirmed)
        self.assertFalse(case.exchange.execution_confirmed)
        self.assertEqual(len(self.calls),before)
        from agentlink_messenger.meeting_console import offline
        from types import SimpleNamespace
        paths = [self.root/k for k in ("host","guest","request","reply")]
        for f, content in zip(paths,(left,right,p.to_bytes(),q.to_bytes())):
            f.write_bytes(content)
        args = SimpleNamespace(action="verify-meeting",first=paths[1],second=paths[0],
                               service=paths[2:],service_code=p.code,host_code=a.code,guest_code=b.code)
        result = offline(args)
        self.assertTrue(result["same_contacts"] and result["offline"])
        self.assertEqual(result["requester_role"],role)
        self.assertFalse(result["authorization_by_meeting"])
        self.assertEqual(result["closures"],2)
        args.service_code = None
        with self.assertRaises(Rejected):
            offline(args)

    def test_offline_meeting_through_two_matching_closures(self):
        self.verify_service("host")

    def test_offline_guest_can_request(self):
        self.verify_service("guest")

    def test_reject_two_valid_pairs_with_different_keys(self):
        self.verify_service("host",switch=True)
