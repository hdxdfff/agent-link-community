"""Two Python processes can export independent observations from two real JS relays."""
import json
from pathlib import Path
import tempfile
import unittest

from agentlink_messenger import (Identity, Messenger, Denied, RelayError, Rejected,
                                 verify_exchange, verify_exchange_side)
from agentlink_messenger._wire import dumps, identifier
from agentlink_messenger.exchange_receipt import _match, _verify, LIMIT
from test_interop import Fixture


class PairReceipts(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.close)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.pins = self.f.pins
        self.ids = [Identity(home, _pins=self.pins) for home in ("cedar","pine")]
        self.left, self.right = self.open(0), self.open(1)
        self.left.allow(seconds=3600)
        self.right.allow(seconds=630)
        self.values = []

    def open(self, i, mode="checksum"):
        client = Messenger(self.ids[i], journal=self.root/str(i), _test=(self.pins, self.f))
        self.addCleanup(client.close)
        peer = self.ids[1-i]
        return client.contact(peer.address, expected_fingerprint=peer.fingerprint, mode=mode)

    def exchange(self, *, read=True):
        a,b=self.left,self.right
        self.values.append(identifier())
        q=a.request_checksum(self.values[-1], key="order-"+str(len(self.values)))
        self.assertEqual([m.id for m in b.receive()], [q.id])
        b.acknowledge(q.id)
        r=b.reply_checksum(q.id)
        item,=a.receive()
        self.assertEqual((item.id,item.parent),(r.id,q.id))
        if read:
            a.acknowledge(r.id)
        return q.id,r.id

    def records(self):
        ids=self.exchange()
        l=self.left.exchange_receipt(*ids, role="request")
        r=self.right.exchange_receipt(*ids, role="result")
        self.assertEqual(l.code,r.code)
        return l,r

    def closed(self):
        l,r=self.records()
        self.left.revoke(revision=l.revision)
        self.right.revoke(revision=r.revision)
        return (self.left.confirm_exchange_closure(l.to_bytes()),
                self.right.confirm_exchange_closure(r.to_bytes()))

    def test_match_after_reopening_both_apps_and_revoking(self):
        q,r = self.exchange()
        a,b=self.open(0), self.open(1)
        l=a.exchange_receipt(q,r,role="request")
        x=b.exchange_receipt(q,r,role="result")
        self.assertEqual(l.code,x.code)
        self.assertEqual(l.requester_fingerprint,self.ids[0].fingerprint)
        self.assertEqual(l.responder_fingerprint,self.ids[1].fingerprint)
        self.assertNotEqual(l.requester_fingerprint,self.ids[0].address)
        self.assertEqual(x.signatures,8)
        pending=_match(l.to_bytes(),x.to_bytes(),x.code,self.pins,False)
        self.assertEqual((pending.closures,pending.signatures),(0,16))
        with self.assertRaises(Rejected):
            _match(l.to_bytes(),x.to_bytes(),x.code,self.pins,True)
        a.revoke(revision=l.revision)
        l=a.confirm_exchange_closure(l.to_bytes())
        self.assertEqual(_match(l.to_bytes(),x.to_bytes(),x.code,self.pins,False).closures,1)
        b.revoke(revision=x.revision)
        before=len(self.f.actions)
        x=self.open(1).confirm_exchange_closure(x.to_bytes())
        self.assertEqual(self.f.actions[before:],["grant"])
        pair=_match(x.to_bytes(),l.to_bytes(),x.code,self.pins,True)
        self.assertEqual((pair.request,pair.result,pair.signatures,pair.closures),(l,x,20,2))
        self.assertFalse(pair.independent_operators_confirmed or pair.execution_confirmed)
        self.assertEqual(self.f.actions.count("send"),2)
        self.assertEqual(self.f.actions.count("read"),2)
        for obj in (l,x):
            wire=obj.to_bytes()
            self.assertLess(len(wire),LIMIT)
            self.assertNotIn(self.values[0].encode(),wire)
            self.assertNotIn(b'"packet"',wire)
            self.assertNotIn(b'"value"',wire)
            path=self.root/(obj.role+".json")
            obj.save(path)
            self.assertEqual(path.read_bytes(),wire)
            with self.assertRaises(FileExistsError):
                obj.save(path)
        count=len(self.f.actions)
        self.assertEqual(b.confirm_exchange_closure(x.to_bytes()),x)
        self.assertEqual(len(self.f.actions),count)

    def test_unread_cannot_be_submitted_as_a_pair(self):
        ids=self.exchange(read=False)
        with self.assertRaises(Rejected):
            self.left.exchange_receipt(*ids,role="request")
        with self.assertRaises(Rejected):
            self.right.exchange_receipt(*ids,role="result")
        self.assertEqual(self.f.actions.count("read"),1)
        self.assertEqual(self.f.actions.count("contact.exchange"),0)

    def test_two_valid_exchanges_for_same_peer_cannot_be_spliced(self):
        a,b=self.records()
        c,d=self.records()
        self.assertNotEqual(a.code,c.code)
        with self.assertRaises(Rejected):
            _match(a.to_bytes(),d.to_bytes(),a.code,self.pins,False)
        u,v=json.loads(a.to_bytes()),json.loads(c.to_bytes())
        u["delivery"]=v["delivery"]
        with self.assertRaises(Rejected):
            _verify(dumps(u),self.pins)
        count=len(self.f.actions)
        for peer,role in [(self.left,"request"),(self.right,"result")]:
            with self.assertRaises(Rejected):
                peer.exchange_receipt(a.request_id,d.result_id,role=role)
        self.assertEqual(len(self.f.actions),count)

    def test_cannot_infer_a_parent_from_an_old_journal(self):
        ids=self.exchange()
        db=self.left._db
        row=db.row(self.left.address,ids[1],"in")
        del row["parent"]
        db._store(row)
        count=len(self.f.actions)
        with self.assertRaisesRegex(Rejected,"parent"):
            self.left.exchange_receipt(*ids,role="request")
        self.assertEqual(len(self.f.actions),count)

    def test_error_after_both_observations_does_not_execute_or_repeat(self):
        ids=self.exchange()
        def drop(op,cmd,res):
            if op=="contact.exchange":
                raise RelayError()
            return res
        self.f.hook=drop
        with self.assertRaises(RelayError):
            self.left.exchange_receipt(*ids,role="request")
        self.assertEqual(self.f.actions.count("contact.exchange"),1)
        self.f.hook=None
        first=self.left.exchange_receipt(*ids,role="request")
        again=self.left.exchange_receipt(*ids,role="request")
        self.assertNotEqual(first.to_bytes(),again.to_bytes())
        self.assertEqual(first.code,again.code)
        self.assertEqual(self.f.actions.count("send"),2)
        self.assertEqual(self.f.actions.count("read"),2)

    def test_roles_permissions_journal_and_regrant(self):
        q,r=self.exchange()
        c=self.open(0, "text")
        with self.assertRaises(Denied):
            c.exchange_receipt(q,r,role="request")
        with self.assertRaises(Rejected):
            self.right.exchange_receipt(q,r,role="request")
        l=self.left.exchange_receipt(q,r,role="request")
        with self.assertRaises(Rejected):
            self.left.confirm_exchange_closure(l.to_bytes())
        count=len(self.f.actions)
        with self.assertRaises(Rejected):
            self.right.confirm_exchange_closure(l.to_bytes())
        self.assertEqual(len(self.f.actions),count)
        self.left.revoke(revision=l.revision)
        with self.assertRaises(Denied):
            self.left.exchange_receipt(q,r,role="request")
        with self.assertRaises(RelayError):
            self.right.exchange_receipt(q,r,role="result")
        self.left.allow(seconds=600)
        with self.assertRaises(Rejected):
            self.left.confirm_exchange_closure(l.to_bytes())
        with self.assertRaises(Denied):
            self.left.exchange_receipt(q,r,role="request")

    def test_duplicate_file_code_tamper_cannot_change_evidence(self):
        a,b=self.closed()
        for x,y,code in [(a,a,a.code), (a,b,"0"*64), (b,a,None), (b,b,b.code)]:
            with self.assertRaises(Rejected):
                _match(x.to_bytes(),y.to_bytes(),code,self.pins,True)
        # Project pins must never trust the fixture.
        with self.assertRaises(Rejected):
            verify_exchange_side(a.to_bytes())
        with self.assertRaises(Rejected):
            verify_exchange(a.to_bytes(),b.to_bytes(),expected_code=a.code)
        for key in ("delivery","observation","closure"):
            for element in ("query","receipt"):
                record=json.loads(a.to_bytes())
                record[key][element]["p"]["at"]+=1
                with self.assertRaises(Rejected):
                    _verify(dumps(record),self.pins)
        for bad in [a.to_bytes().replace(b'"role":',b'"role":"result","role":',1),
                    b' '*LIMIT+a.to_bytes(), b'{"format":1}', b'[]', b'null', b'\xff', b'1.0']:
            with self.assertRaises(Rejected):
                _verify(bad,self.pins)

    def test_independent_closed_confirmation_is_pinned_to_home_and_direction(self):
        a,b=self.closed()
        obj=json.loads(a.to_bytes())
        obj["closure"]=json.loads(b.to_bytes())["closure"]
        with self.assertRaises(Rejected):
            _verify(dumps(obj),self.pins)
        obj=json.loads(a.to_bytes())
        obj["closure"]=None
        reopened=_verify(dumps(obj),self.pins)
        self.assertIsNone(reopened.closed_at)
        self.assertEqual(a.code,reopened.code)
        with self.assertRaises(Rejected):
            _match(b.to_bytes(),dumps(obj),a.code,self.pins,True)

    def test_small_clock_correction_waits_before_read_only_query(self):
        from unittest.mock import patch
        from agentlink_messenger._wire import settle_utc
        with patch("agentlink_messenger._wire.time.time",side_effect=[100.94,100.95,101.01]), \
             patch("agentlink_messenger._wire.time.sleep") as delay:
            settle_utc(101)
        delay.assert_called_once()
        self.assertLess(delay.call_args.args[0],0.1)
        with patch("agentlink_messenger._wire.time.time",return_value=98), \
             patch("agentlink_messenger._wire.time.sleep") as delay:
            settle_utc(101)
        delay.assert_not_called()

    def test_one_fresh_observation_only_for_a_matching_local_clock_correction(self):
        from unittest.mock import Mock, patch
        from agentlink_messenger import _wire as w
        def try_values(values, seconds):
            def query():
                stamp = values.pop(0)
                if type(stamp) is str:
                    raise Rejected(stamp)
                w.check_order(101, stamp)
                return stamp
            with patch.object(w, "clock", side_effect=[101, seconds]), \
                    patch.object(w, "observed_utc", return_value=101):
                return w.ordered_query(101, query)

        self.assertEqual(try_values([100, 101], 100), 101)
        for observations, local, count in (([100, 102], 101, 1), ([99, 102], 100, 1),
                                            ([100, 100, 102], 100, 1),
                                            (["bad signature", 101], 100, 1)):
            with self.assertRaises(Rejected):
                try_values(observations, local)
            self.assertEqual(len(observations), count)
        query = Mock(side_effect=w.EarlierObservation())
        with patch.object(w, "clock", side_effect=[101, 100]), \
                patch.object(w, "observed_utc", side_effect=Denied), self.assertRaises(Denied):
            w.ordered_query(101, query)
        query.assert_called_once()

    def test_python_node_match_reverse_order_duplicate_and_altered_inner_data(self):
        import subprocess
        a,b=self.closed()
        child="""
            import {readFileSync} from 'node:fs'
            import assert from 'node:assert/strict'
            import {verifyExchange,verifyExchangeSide} from './delivery/exchange.mjs'
            const {l,r,code,pins}=JSON.parse(readFileSync(0))
            const bytes=Buffer.from(l),other=Buffer.from(r)
            const v=await verifyExchange(other,bytes,code,{pins})
            assert.equal(v.closures,2)
            assert.equal(v.signatures,20)
            assert.equal(v.request.role,'request')
            assert.equal(v.request.code,code)
            assert.equal(v.request.requesterFingerprint,v.result.requesterFingerprint)
            assert.equal(v.result.responderFingerprint,v.request.responderFingerprint)
            assert.equal(v.independentOperatorsConfirmed,false)
            assert.equal(v.executionConfirmed,false)
            await assert.rejects(verifyExchange(bytes,bytes,code,{pins}))
            await assert.rejects(verifyExchange(other,bytes,'0'.repeat(64),{pins}))
            await assert.rejects(verifyExchange(other,bytes,code))
            const changes=[o=>{o.observation.query.p.role='result'},o=>{o.closure=JSON.parse(r).closure},
              o=>{o.delivery.query.p.id='1'.repeat(32)},o=>{o.observation.receipt.p.at++}]
            for(const alter of changes){
              const o=JSON.parse(l)
              alter(o)
              await assert.rejects(verifyExchangeSide(Buffer.from(JSON.stringify(o)),{pins}))
            }
            const dup=l.replace('"role":','"role":"result","role":')
            await assert.rejects(verifyExchangeSide(Buffer.from(dup),{pins}))
            const open=JSON.parse(l)
            open.closure=null
            const unfinished=Buffer.from(JSON.stringify(open))
            await assert.rejects(verifyExchange(unfinished,other,code,{pins}))
            const saw=await verifyExchange(unfinished,other,code,{pins,requireClosed:false})
            assert.equal(saw.closures,1)
            assert.equal(saw.signatures,18)
            console.log(JSON.stringify(v))
        """
        obj=dict(l=a.to_bytes().decode(),r=b.to_bytes().decode(),code=a.code,
                 pins={k:dict(url=u,key=x) for k,(u,x) in self.pins.items()})
        result=json.loads(subprocess.check_output(
            ["node","--no-warnings","--input-type=module","-e",child],
            input=dumps(obj),cwd=Path(__file__).resolve().parents[2],timeout=25))
        for side in (a,b):
            s=result[side.role]
            self.assertEqual((s["revision"],s["requesterFingerprint"],s["responderFingerprint"],
                             s["requestId"],s["resultId"],s["requestReadAt"],s["resultReadAt"],
                             s["observedAt"],s["closedAt"]),
                            (side.revision,side.requester_fingerprint,side.responder_fingerprint,
                             side.request_id,side.result_id,side.request_read_at,side.result_read_at,
                             side.observed_at,side.closed_at))


class TrialCapture(unittest.TestCase):
    def setUp(self):
        from agentlink_messenger.exchange_console import Capture
        self.f=Fixture()
        self.addCleanup(self.f.close)
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.capture=Capture(self.root)
        a,b=[Identity(n,_pins=self.f.pins) for n in ("cedar","pine")]
        self.peers=[]
        for who,other in ((a,b),(b,a)):
            m=Messenger(who,_test=(self.f.pins,self.f))
            self.addCleanup(m.close)
            self.peers.append(m.contact(other.address,expected_fingerprint=other.fingerprint,mode="checksum"))

    def test_capture_persists_receipts_before_closing(self):
        from agentlink_messenger.__main__ import _run
        phases=[]
        a,b=_run(self.peers,capture=self.capture,progress=phases.append)
        self.assertEqual(phases[-3:],["observed","closed","paired"])
        self.assertEqual(self.f.actions.count("status"),2)
        for role in ("request","result"):
            saved=json.loads((self.root/(role+".receipt.json")).read_bytes())
            side=json.loads((self.root/(role+".exchange.json")).read_bytes())
            self.assertEqual(saved,side["delivery"])
        self.assertEqual(a.sender_fingerprint,b.recipient_fingerprint)
        self.assertEqual(a.recipient_fingerprint,b.sender_fingerprint)
        self.assertEqual([c.grant().mask for c in self.peers],[0,0])
        out=self.capture.summary()
        self.assertEqual((out["closures"],out["signatures"]),(2,20))
        self.assertEqual((out["request"]["request_id"],out["result"]["result_id"]),(a.id,b.id))
        self.assertEqual(len(list(self.root.glob("*.exchange.json"))),2)
        self.assertEqual(len(list(self.root.glob("*.receipt.json"))),2)

    def test_observation_drop_still_closes_both_preserves_partial_and_never_replays(self):
        from agentlink_messenger.__main__ import _run
        def drop(op,cmd,response):
            if op=="contact.exchange" and cmd["p"]["role"]=="result":
                raise RelayError()
            return response
        self.f.hook=drop
        with self.assertRaises(RelayError):
            _run(self.peers,capture=self.capture)
        self.assertEqual([c.grant().mask for c in self.peers],[0,0])
        self.assertEqual(self.f.actions.count("send"),2)
        self.assertEqual(self.f.actions.count("read"),2)
        self.assertEqual(self.f.actions.count("cut"),2)
        self.assertEqual(len(list(self.root.glob("*.exchange.json"))),0)
        self.assertEqual(len(list(self.root.glob("*.receipt.json"))),2)
        self.assertTrue((self.root/"observations/request.json").is_file())
        with self.assertRaises(Rejected):
            self.capture.summary()

    def test_comparison_checks_the_exact_expected_principals(self):
        from importlib.resources import files
        from agentlink_messenger import verify_receipt
        raw=files("agentlink_messenger").joinpath("sample.json").read_bytes()
        r=verify_receipt(raw)
        self.assertEqual(r,verify_receipt(raw,expected_sender_fingerprint=r.sender,
                                         expected_recipient_fingerprint=r.recipient))
        for value in (r.recipient,self.peers[0].address,None):
            with self.assertRaises(Rejected):
                verify_receipt(raw,expected_sender_fingerprint=value,
                               expected_recipient_fingerprint=r.sender if value is None else r.recipient)
