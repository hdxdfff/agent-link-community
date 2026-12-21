"""Full station Worker over a closed stdio channel. No internet required."""
from contextlib import ExitStack, redirect_stderr, redirect_stdout
from io import StringIO
import json
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import (Denied, Identity, LinkError, Messenger, Rejected, RelayError,
                                 RelayPair, create_card, inspect_card, review_pair, verify_receipt,
                                 verify_revocation)
from agentlink_messenger.__main__ import main
from agentlink_messenger._https import HTTPS
from agentlink_messenger._wire import PINS, clock, dumps
from nacl.signing import SigningKey
from agentlink_messenger._wire import b64


def fake_pins():
    return {n: dict(url=f"https://al-{n}-d8dc0d105cf2.{n}-lab.workers.dev",
                    key=b64(bytes(SigningKey.generate().verify_key))) for n in ("lake", "port")}


def approve(pins):
    raw = dumps(pins)
    return RelayPair(raw, expected_code=review_pair(raw).code)


class PairScope(unittest.TestCase):
    def setUp(self):
        self.pins = fake_pins()
        self.pair = approve(self.pins)

    def test_offline_review_order_and_signed_intent(self):
        view = review_pair(json.dumps(dict(reversed(self.pins.items())), indent=2).encode())
        self.assertEqual(view.code, self.pair.code)
        self.assertEqual([r.name for r in view.relays], ["lake", "port"])
        self.assertFalse(view.shared_namespace)
        with self.assertRaises(Rejected):
            RelayPair(dumps(self.pins), expected_code="0"*64)
        self.pins["port"]["url"] = self.pins["port"]["url"].replace(".port-lab.", ".lake-lab.")
        shared = review_pair(dumps(self.pins))
        self.assertTrue(shared.shared_namespace)
        with self.assertRaises(Rejected):
            RelayPair(dumps(self.pins), expected_code=shared.code)
        RelayPair(dumps(self.pins), expected_code=shared.code, allow_shared_namespace=True)
        with self.assertRaises(TypeError):
            self.pair.pins["lake"] = self.pair.pins["port"]

    def test_reject_bad_routes_and_ambiguous_trust_inputs(self):
        valid = self.pins["lake"]["url"]
        def altered(field, value):
            return dumps({**self.pins, "lake": {**self.pins["lake"], field: value}})
        blocked = [b"[]", b"{", b"{}", dumps(self.pins)*2, b" "*4097,
                   dumps(self.pins).replace(b'"lake":', b'"lake":{},"lake":'),
                   dumps(self.pins).replace(b'"lake"', b'"l\\u0061ke"'),
                   altered("other", 1), altered("key", "A"*43),
                   altered("key", self.pins["port"]["key"]), altered("key", PINS["link"][1])]
        for url in (valid+"/", valid+":443", valid+"?", valid+"#x", valid+"@invalid.invalid",
                    valid.replace(".lake-lab", ".lake-lab.example"), valid.replace("lake-", "wrong-"),
                    valid.replace(".lake-lab.", ".-zone."), valid.upper(), "http://127.0.0.1",
                    "https://[::1]", PINS["summit"][0], valid+"\n", None):
            blocked.append(altered("url", url))
        with patch("agentlink_messenger._https.HTTPSConnection", side_effect=AssertionError):
            for value in blocked:
                with self.subTest(value=value[:50]), self.assertRaises(Rejected):
                    review_pair(value)

    def test_transport_separates_routes(self):
        base, peer = (r.url for r in self.pair.review.relays)
        official = HTTPS()
        read = HTTPS(_pair=self.pair)
        own = HTTPS(_pair=self.pair, _home="lake")
        with patch("agentlink_messenger._https.HTTPSConnection", side_effect=AssertionError):
            for client, url, path, data in [
                (own, peer, "/v1/cmd", b"{}"), (own, base, "/v1/parcel", b"{}"),
                (own, base, "/v1/meet", b"{}"), (own, base, "/v1/card", None),
                (own, PINS["link"][0], "/v1/cmd", b"{}"), (read, base, "/v1/cmd", b"{}"),
                (read, base, "/v1/station?pair=bad", None), (official, base, "/v1/cmd", b"{}"),
            ]:
                with self.assertRaises(Rejected):
                    client(url, path, data)
        for client in (official, read, own):
            client.close()

    def test_vault_rejects_pin_swaps_and_cannot_join_official_network(self):
        alice = self.pair.new_identity("lake")
        bob = self.pair.new_identity("port")
        password = secrets.token_hex(24)
        with tempfile.TemporaryDirectory() as tmp:
            vault = Path(tmp)/"sealed"
            alice.save(vault, password)
            self.assertNotIn(self.pair.code.encode(), vault.read_bytes())
            self.assertEqual(self.pair.load_identity(vault, password).address, alice.address)
            with self.assertRaises(Rejected):
                Identity.load(vault, password)
            with self.assertRaises(Rejected):
                Messenger(alice)
            with self.assertRaises(Rejected):
                self.pair.connect(Identity("link"), journal=Path(tmp)/"journal")
            with self.assertRaises(Rejected):
                self.pair.connect(alice, journal=None)
            other = approve(fake_pins())
            with self.assertRaises(Rejected):
                other.load_identity(vault, password)
            with self.assertRaises(Rejected):
                other.connect(alice, journal=Path(tmp)/"journal")
            card = self.pair.create_card(bob)
            self.assertEqual(self.pair.inspect_card(card).fingerprint, bob.fingerprint)
            with self.assertRaises(Rejected):
                inspect_card(card)
            with self.assertRaises(Rejected):
                create_card(alice)
            with self.assertRaises(Rejected):
                other.inspect_card(card)
            with self.assertRaises(Rejected):
                other.inspect_card(card.replace(self.pair.code, other.code))
            with self.assertRaises(Rejected):
                self.pair.inspect_card(create_card(Identity("link")))


@unittest.skipUnless(shutil.which("node") and (Path(__file__).parents[2]/"station/worker.mjs").exists(),
                     "Node 22.13 and the complete station kit required")
class WorkerPair(unittest.TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.root = Path(self.stack.enter_context(tempfile.TemporaryDirectory()))
        js = Path(__file__).with_name("peers_fixture.mjs")
        self.worker = subprocess.Popen(["node", "--no-warnings", str(js)], stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, encoding="utf-8")
        self.stack.callback(self.stop)
        initial = json.loads(self.worker.stdout.readline())
        self.raw = dumps(initial["pins"])
        self.pair = RelayPair(self.raw, expected_code=initial["code"])
        self.calls = []
        self.commitments = {}
        case = self

        def request(client, base, path, data):
            case.calls.append(path)
            r = case.js(base=base, path=path, data=None if data is None else data.decode())
            if r["status"] != 200:
                raise RelayError(r["status"])
            if path.startswith("/v1/station"):
                previous = case.commitments.get(base)
                if case.replay and previous:
                    return previous
                case.commitments[base] = r["text"].encode()
            return r["text"].encode()
        self.replay = False
        self.stack.enter_context(patch.object(HTTPS, "__call__", request))
        self.a = self.pair.new_identity("lake")
        self.b = self.pair.new_identity("port")

    def stop(self):
        self.worker.stdin.close()
        self.worker.wait(timeout=10)
        self.worker.stdout.close()
        self.assertEqual(self.worker.returncode, 0)

    def js(self, **obj):
        self.worker.stdin.write(json.dumps(obj)+"\n")
        self.worker.stdin.flush()
        return json.loads(self.worker.stdout.readline())

    def admit(self, *names, scope="text"):
        request = dict(cards=[self.pair.create_card(u) for u in (self.b, self.a)],
                       until=clock()+1500, scope=scope)
        acknowledgements = [self.js(action="admit", name=n, request=request)["code"] for n in names]
        self.assertEqual(len(set(acknowledgements)), 1)

    def connect(self, who, other, mode="text"):
        api = self.stack.enter_context(self.pair.connect(who, journal=self.root/(who.home+".db")))
        return api.contact(other.address, expected_fingerprint=other.fingerprint, mode=mode)

    def test_pair_never_looks_up_an_alias_or_opens_a_public_meeting(self):
        with self.pair.connect(self.a, journal=self.root/"lake.db") as api:
            with self.assertRaises(Rejected):
                api.resolve("someone@"+self.pair.pins["port"][0][8:])
            with self.assertRaises(Rejected):
                api.meetings
        self.assertEqual(self.calls, [])

    def test_fresh_station_nonce_and_both_pins_required_before_allow(self):
        self.pair.check()
        self.replay = True
        a = self.connect(self.a, self.b)
        with self.assertRaises(Rejected):
            a.allow(seconds=120)
        self.assertTrue(all(p.startswith("/v1/station") for p in self.calls))
        self.replay = False
        self.js(action="unpin")
        with self.assertRaises(Denied):
            a.allow(seconds=120)
        self.assertNotIn("/v1/cmd", self.calls)

    def test_station_eligibility_is_distinct_from_directional_grant(self):
        a, b = self.connect(self.a, self.b), self.connect(self.b, self.a)
        with self.assertRaises(RelayError):
            a.grant()
        self.admit("lake")
        self.assertEqual(a.grant().mask, 0)
        with self.assertRaises(RelayError):
            b.grant()
        with self.assertRaises(RelayError):
            a.allow(seconds=3600)
        with self.assertRaises(RelayError):
            self.connect(self.a, self.b, "checksum").allow(seconds=200)
        with self.assertRaises(Denied):
            a.send("not granted", key="first")
        g = a.allow(seconds=180)
        self.js(action="stop", name="lake")
        with self.assertRaises(RelayError):
            a.receive()
        self.js(action="unpin")
        self.assertEqual(a.revoke_with_receipt(expected_grant=g).closed_revision, 2)

    def test_cli_exchange_restart_read_and_revoke(self):
        pins = self.root/"pins.json"
        pins.write_bytes(self.raw)
        password = secrets.token_hex(24)

        def call(*args, ok=True):
            out, err = StringIO(), StringIO()
            with patch("agentlink_messenger.peer_console._password", return_value=password), \
                    redirect_stdout(out), redirect_stderr(err):
                status = main(["peers", *map(str, args)])
            self.assertEqual(status, 0 if ok else 1, err.getvalue()[:180])
            if ok:
                return json.loads(out.getvalue())
            self.assertEqual(out.getvalue(), "")

        def local(side, action, *args, ok=True):
            return call(action, "--home", self.root/side, *args, ok=ok)

        code = call("review", pins)["code"]
        approved = ["--expect", code]
        one, two = self.root/"a.json", self.root/"b.json"
        for home,card in [("lake", one), ("port", two)]:
            call("init", pins, *approved, "--home", self.root/home, "--node", home)
            local(home, "card", "--out", card)
        for name, peer in (("lake",two), ("port",one)):
            x = local(name, "inspect", peer)
            self.assertFalse(x["owner_verified"])
            add = ["add", peer, "--label", "buddy", "--fingerprint"]
            local(name, *add, "0"*64, ok=False)
            local(name, *add, x["fingerprint"])
            local(name, *add, x["fingerprint"], ok=False)
            self.assertEqual(len(local(name, "list")["contacts"]),1)
        self.assertEqual(self.calls, [])
        self.assertFalse(call("check", pins, *approved)["granted"])
        label = ["--label", "buddy"]
        local("lake", "grant", *label, ok=False)
        request = dict(cards=[json.loads(p.read_bytes())["card"] for p in [one,two]],
                       until=clock()+600, scope="both")
        policy_file = self.root/"policy.json"
        policy_file.write_bytes(dumps(request))
        expected = call("policy", pins, *approved, policy_file)["code"]
        saved = self.root/"observation.json"
        opts = [pins, *approved, "--policy-code", expected]
        self.assertFalse(call("observe", *opts, "--out", saved)["both_eligible_when_checked"])
        self.assertTrue(call("audit", *opts, saved)["offline"])
        call("observe", *opts, "--out", saved, ok=False)
        for node in ["lake","port"]:
            self.js(action="admit", name=node, request=request)
            local(node,"allow",*label,"--scope","text","--revision",0,"--seconds",300)
        current = [*label, "--revision", 1]
        text = self.root/"input"
        text.write_bytes("模拟读数 147 · never a command".encode())
        send = ["send", *current, "--file", text,"--key","trial-1"]
        mid = local("lake", *send)["id"]
        self.assertEqual(local("lake", *send)["id"], mid)
        self.assertEqual(local("port","sync",*current,"--store-and-ack")["batch"][0]["id"],mid)
        self.assertEqual(local("port","sync",*current,"--store-and-ack")["batch"],[])
        sender,receiver,plain = self.root/"delivery",self.root/"accepted",self.root/"local"
        local("port","acceptance",*current,"--id",mid,"--out",receiver)
        local("port","read",*current,"--id",mid,"--out",plain)
        self.assertEqual(text.read_bytes(),plain.read_bytes())
        local("port","finish",*current,"--id",mid)
        answer = local("lake","status",*label,"--id",mid,"--out",sender)
        self.assertTrue(answer["client_read"])
        self.assertFalse(answer["execution_confirmed"])
        with self.assertRaises(Rejected):
            verify_receipt(sender.read_bytes())
        for node in ("port","lake"):
            cut = self.root/(node+".cut")
            revoked = local(node,"revoke",*current,"--scope","text","--out",cut)
            self.assertEqual(revoked["closed_revision"],2)
            self.assertEqual(local(node,"grant",*label)["mask"],0)
            with self.assertRaises(Rejected):
                verify_revocation(cut.read_bytes())
            call("verify",pins,*approved,cut,"--receipt-code",revoked["code"],"--revocation")
        local("lake",*send,ok=False)
        before=len(self.calls)
        match=call("verify",pins,*approved,sender,"--receipt-code",answer["code"],"--acceptance",receiver)
        self.assertTrue(match["same_read"])
        call("verify",pins,*approved,sender,"--receipt-code","0"*64,"--acceptance",receiver,ok=False)
        self.assertEqual(before,len(self.calls))
        role = ("--scope","checksum")
        for home, acting in (("port","result"), ("lake","request")):
            local(home,"allow",*label,*role,"--revision",2,"--seconds",1201,ok=False)
            local(home,"allow",*label,*role,"--revision",2,"--seconds",250)
            self.assertFalse(local(home,"approve",*label,"--revision",3,"--role",acting)["sent"])
        for home, phase in (("port","waiting_request"), ("lake","waiting_result"),
                            ("port","waiting_read"), ("lake","observed"), ("port","observed")):
            ready = local(home,"step",*label,"--revision",3,"--out",self.root/(home+".open"))
            self.assertEqual(ready["phase"],phase)
            self.assertEqual(ready["saved"],phase=="observed")
        rc = ["--receipt-code", ready["code"]]
        closed = []
        for home in ("lake","port"):
            path = self.root/(home+".closed")
            local(home,"revoke",*label,*role,"--revision",3,"--out",self.root/(home+".done"))
            local(home,"close",*label,self.root/(home+".open"),*rc,"--out",path)
            closed.append(path)
        before = len(self.calls)
        self.assertEqual(call("compare",pins,*approved,*closed,*rc)["signatures"],20)
        call("compare",pins,*approved,closed[0],closed[0],*rc,ok=False)
        self.assertEqual(before,len(self.calls))

        for home in ("lake","port"):
            local(home,"allow",*label,"--scope","text","--revision",4,"--seconds",350)
        self.js(action="stop",name="port")
        local("lake","send",*label,"--revision",5,"--key","after-stop","--file",text,ok=False)
        orig = self.root/"lake"
        identity = self.pair.load_identity(orig/"identity.json",password)
        with self.pair.connect(identity,journal=orig/"journal.sqlite") as api:
            mid = api.contacts.open("buddy").lookup("after-stop")
        before = len(self.calls)
        self.assertEqual(local("lake","find",*label,"--key","after-stop")["id"],mid)
        refusal = self.root/"blocked"
        receipt = local("lake","refusal",*label,"--id",mid,"--out",refusal)
        self.assertEqual(receipt["station"],"destination")
        self.assertTrue(call("verify",pins,*approved,refusal,"--receipt-code",receipt["code"],"--refusal")["offline"])
        self.assertEqual(before,len(self.calls))
        for home in ("lake","port"):
            local(home,"revoke",*label,"--scope","text","--revision",5,"--out",self.root/(home+".closed5"))
        now=clock()+190
        self.js(action="clock", seconds=190)
        outgoing, incoming = self.root/"out", self.root/"in"
        with patch('time.time',return_value=now):
            sent = local("lake","lookup",*label,"--id",mid,"--out",outgoing)
            arrived = local("port","arrival",*label,outgoing,"--sender-code",sent["code"],"--out",incoming)
        before = len(self.calls)
        seen = call("storage",pins,*approved,outgoing,incoming,"--sender-code",sent["code"],
                    "--recipient-code",arrived["code"])
        self.assertEqual(seen["signatures"],4)
        self.assertTrue(seen["both_absent_when_checked"])
        self.assertFalse(seen["refusal_proved"])
        report = call("storage",pins,*approved,outgoing,incoming,"--sender-code",sent["code"],
                      "--recipient-code",arrived["code"],"--refusal",refusal,"--receipt-code",receipt["code"])
        self.assertEqual(report["signatures"],5)
        self.assertEqual(report["station"],"destination")
        self.assertTrue(report["refusal_proved"])
        self.assertFalse(report["conflict"])
        self.assertEqual(before,len(self.calls))

    def test_contact_address_mismatch_and_operator_block(self):
        self.admit("lake","port")
        alice = self.connect(self.a,self.b)
        bob = self.connect(self.b,self.a)
        a = alice.allow(seconds=240)
        b = bob.allow(seconds=240)
        msg = alice.send("fixture",key="local")
        self.assertEqual(msg.state,"delivered")
        intruder = self.pair.new_identity("port")
        with self.pair.connect(intruder,journal=self.root/"other.db") as api:
            with self.assertRaises(RelayError):
                api.contact(self.a.address,expected_fingerprint=self.a.fingerprint).grant()
        self.js(action="stop",name="port")
        with self.assertRaises(Denied):
            bob.mailbox(expected_grant=b).sync(store_and_ack=True)
        bob.revoke_with_receipt(expected_grant=b)
        alice.revoke_with_receipt(expected_grant=a)

    def test_private_policy_reports_check_one_sided_admission_and_revocation(self):
        pair = self.pair
        request = dict(cards=[pair.create_card(u) for u in (self.b, self.a)],
                       until=clock()+350, scope="both")
        view = pair.review_policy(dumps(request))
        self.assertEqual(view.addresses, (self.a.address, self.b.address))
        self.assertEqual(self.calls, [])
        code = view.code
        for bad in (dict(scope="email"), dict(cards=[request["cards"][0]]*2), dict(until=clock()-60)):
            with self.assertRaises(Rejected):
                pair.review_policy(dumps({**request, **bad}))
        self.assertEqual(self.js(action="admit", name="lake", request=request)["code"], code)
        partial = pair.check_policy(expected_code=code)
        self.assertEqual([r.state for r in partial.reports], ["eligible", "unconfirmed"])
        self.assertFalse(partial.summary()["both_eligible_when_checked"])
        self.js(action="admit", name="port", request=request)
        both = pair.check_policy(expected_code=code)
        self.assertTrue(both.summary()["both_eligible_when_checked"])
        self.assertFalse(both.summary()["granted"])
        self.replay = True
        with self.assertRaises(Rejected):
            pair.check_policy(expected_code=code)
        self.replay = False
        self.js(action="stop", name="lake")
        stopped = pair.check_policy(expected_code=code)
        self.assertEqual(stopped.reports[0].state, "blocked")
        for private in (code, self.a.address, request["cards"][0]):
            self.assertTrue(all(private not in path for path in self.calls))
            self.assertNotIn(private.encode(), both.record)
        before = len(self.calls)
        self.assertEqual(pair.verify_policy(both.record, expected_code=code), both)
        with self.assertRaises(Rejected):
            pair.verify_policy(both.record, expected_code="0"*64)
        relabeled = json.loads(stopped.record)
        relabeled["reports"][0]["p"]["state"] = "eligible"
        mixed = json.loads(both.record)
        mixed["reports"][0] = json.loads(partial.record)["reports"][0]
        duplicate = json.loads(both.record)
        duplicate["reports"][0] = duplicate["reports"][1]
        for invalid in (relabeled, mixed, duplicate):
            with self.assertRaises(Rejected):
                pair.verify_policy(dumps(invalid), expected_code=code)
        self.assertEqual(before, len(self.calls))

    def test_exchange_with_proof_on_both_private_relays(self):
        self.admit("lake", "port", scope="checksum")
        alice = self.connect(self.a, self.b, "checksum")
        bob = self.connect(self.b, self.a, "checksum")
        with self.assertRaises(RelayError):
            self.connect(self.a, self.b).allow(seconds=300)
        a, b = alice.allow(seconds=300), bob.allow(seconds=240)
        views = [self.a, self.b]
        def resume(i):
            c = self.connect(views[i], views[1-i], "checksum")
            return c.checksum_exchange(revision=1)
        resume(0).approve(role="request", expected_grant=a)
        resume(1).approve(role="result", expected_grant=b)
        for n, state in ((1, "waiting_request"), (0, "waiting_result"), (0, "waiting_result"),
                         (1, "waiting_read"), (1, "waiting_read")):
            self.assertEqual(resume(n).advance().phase, state)
        pending = [resume(i).advance().observation for i in range(2)]
        code = pending[0].code
        self.assertEqual(pending[1].code, code)
        with self.assertRaises(Rejected):
            self.pair.verify_exchange(*(p.to_bytes() for p in pending), expected_code=code)
        closed = []
        for c, permission, item in zip((alice, bob), (a, b), pending):
            c.revoke_with_receipt(expected_grant=permission)
            s = c.confirm_exchange_closure(item.to_bytes())
            data = s.to_bytes()
            self.assertEqual(self.pair.verify_exchange_side(data, expected_code=code).signatures, 10)
            closed.append(data)
        before = len(self.calls)
        checked = self.pair.verify_exchange(*closed, expected_code=code)
        self.assertEqual((checked.signatures, checked.closures), (20, 2))
        self.assertFalse(checked.independent_operators_confirmed or checked.execution_confirmed)
        with self.assertRaises(Rejected):
            self.pair.verify_exchange(closed[0], closed[0], expected_code=code)
        self.assertEqual(before, len(self.calls))

    def test_refusal_is_durable_and_cross_checked_storage_does_not_resend(self):
        from agentlink_messenger import StationRefused
        self.admit("lake", "port")
        x, y = self.connect(self.a,self.b), self.connect(self.b,self.a)
        a, b = x.allow(seconds=600), y.allow(seconds=600)
        delivered = x.send("recorded",key="before")
        self.js(action="stop", name="lake")
        with self.assertRaises(StationRefused) as caught:
            x.send("never log this",key="after")
        refusal = caught.exception.refusal
        self.assertEqual(refusal.reason,"blocked")
        self.assertNotIn(b"never log this",refusal.to_bytes())
        self.assertEqual(self.pair.verify_refusal(refusal.to_bytes(), expected_code=refusal.code),refusal)
        self.assertEqual(self.connect(self.a,self.b).refusal(refusal.id),refusal)
        with self.assertRaises(StationRefused):
            x.send("never log this",key="after")
        with self.assertRaises(Rejected):
            self.pair.verify_refusal(refusal.to_bytes().replace(b'blocked',b'expired'),expected_code=refusal.code)
        with self.assertRaises(Rejected):
            x.check_storage(refusal.id)
        self.js(action="stop", name="port")
        now = clock()+190
        self.js(action="clock", seconds=190)
        with patch('time.time',return_value=now):
            with self.assertRaises(Denied):
                x.check_storage(refusal.id)
            x.revoke_with_receipt(expected_grant=a)
            s = x.check_storage(refusal.id)
            with self.assertRaises(Denied):
                y.check_arrival(s.to_bytes(),expected_code=s.code)
            y.revoke_with_receipt(expected_grant=b)
            r = y.check_arrival(s.to_bytes(),expected_code=s.code)
            with self.assertRaises(Rejected):
                x.check_arrival(s.to_bytes(),expected_code=s.code)
            yes = x.check_storage(delivered.id)
            peer = y.check_arrival(yes.to_bytes(),expected_code=yes.code)
            self.assertEqual([s.result,r.result,yes.result,peer.result],["absent","absent","present","present"])
        before=len(self.calls)
        check=self.pair.compare_storage(s.to_bytes(),r.to_bytes(),sender_code=s.code,recipient_code=r.code)
        self.assertTrue(check.both_absent_when_checked)
        self.assertEqual((s.id,s.tag),(refusal.id,refusal.tag))
        with self.assertRaises(Rejected):
            self.pair.compare_storage(yes.to_bytes(),peer.to_bytes(),sender_code=yes.code,recipient_code=peer.code,
                                      refusal_record=refusal.to_bytes(),refusal_code=refusal.code)
        with self.assertRaises(Rejected):
            self.pair.compare_storage(s.to_bytes(),peer.to_bytes(),sender_code=s.code,recipient_code=peer.code)
        with self.assertRaises(Rejected):
            self.pair.compare_storage(s.to_bytes(),s.to_bytes(),sender_code=s.code,recipient_code=s.code)
        with self.assertRaises(Rejected):
            self.pair.verify_storage(s.to_bytes().replace(b'absent',b'present'),expected_code=s.code)
        self.assertEqual(before,len(self.calls))

    def test_destination_alone_refuses_probe_and_original_packet_stays_retired(self):
        from agentlink_messenger import StationRefused
        self.admit("lake","port")
        x, y = self.connect(self.a,self.b), self.connect(self.b,self.a)
        x.allow(seconds=300)
        y.allow(seconds=300)
        original = x._submit
        sent = []
        def remember(q):
            if q["p"]["kind"] == "send":
                sent.append(q)
            return original(q)
        self.js(action="stop", name="port")
        with patch.object(x,"_submit",remember), self.assertRaises(StationRefused) as reply:
            x.send("bounded test",key="sample")
        r = reply.exception.refusal
        self.assertEqual(r.issuer,"destination")
        self.assertEqual(len(sent),1)
        with self.assertRaises(Rejected):
            self.pair.verify_refusal(r.to_bytes().replace(b'destination',b'home'),expected_code=r.code)
        self.js(action="resume_fixture",name="port")
        # White-box simulation of a stale deployment returning: the original ID
        # cannot enter either inbox even when the operator flag is removed.
        self.assertEqual(original(sent[0]),json.loads(r.to_bytes()))
        self.assertEqual(y.receive(),[])
        self.assertEqual(x.send("fresh",key="new").state,"delivered")

    def test_failure_without_bound_decision_stays_pending(self):
        from agentlink_messenger import Pending, StationRefused
        self.admit("lake","port")
        c = self.connect(self.a,self.b)
        c.allow(seconds=300)
        self.js(action="stop", name="lake")
        with self.assertRaises(StationRefused) as reply:
            c.send("first",key="first")
        returned = json.loads(reply.exception.refusal.to_bytes())
        actual = c._submit
        def substitute(cmd):
            return returned if cmd["p"]["kind"]=="send" else actual(cmd)
        with patch.object(c,"_submit",substitute), self.assertRaises(Pending) as pending:
            c.send("second",key="changed")
        self.assertNotEqual(pending.exception.message_id,reply.exception.message_id)
        with self.assertRaises(Rejected):
            c.refusal(pending.exception.message_id)
