"""Run with a pinned schema and the two project SDKs. All peers are local."""
import asyncio
from copy import deepcopy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from . import compare as c
from .loopback import eligible, exercise
from .reverse import same_request, run


def part(row):
    return row['params']['message']['parts'][0]


class Mapping(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.validator=c.schema_for(SCHEMA)
        cls.calls=c.generate()
        cls.replies=c.exchange(cls.calls)

    def test_16_mappings(self):
        summary=c.verify(self.validator,self.calls,self.replies)
        self.assertEqual(summary['matched'],16)
        self.assertFalse(summary['registered'] or summary['authorized'])
        self.assertEqual(sum(r['localCheck']=='outside_scope' for r in summary['results']),12)

    def test_schema_accepts_four_different_intents(self):
        for intent in c.INTENTS:
            value=c.example(c.TASKS[0],intent)
            self.assertTrue(self.validator.is_valid(value))
            self.assertEqual(c.compare_decision(self.validator,value,value),
                             'matched_trial_only' if intent=='trial_only' else 'outside_scope')

    def test_validate_before_socket(self):
        rows=eligible(self.validator,self.calls)
        self.assertEqual([part(r)['data']['membership_intent'] for r in rows], ['trial_only']*4)
        self.assertEqual([part(r)['data']['task_type'] for r in rows],list(c.TASKS))

    def test_missing_each_of_the_nine_fields(self):
        original=part(self.calls[0])['data']
        self.assertEqual(len(original),9)
        for name in original:
            mutated=deepcopy(original)
            del mutated[name]
            with self.subTest(field=name):
                self.assertEqual(c.compare_decision(self.validator,original,mutated),'invalid')

    def test_all_twelve_intent_substitutions(self):
        for source in c.INTENTS:
            expected=c.example('verification_task',source)
            for target in c.INTENTS:
                if source==target:
                    continue
                wrong=dict(expected,membership_intent=target)
                with self.subTest(before=source,after=target):
                    self.assertTrue(self.validator.is_valid(wrong))
                    self.assertEqual(c.compare_decision(self.validator,expected,wrong),'changed')

    def test_mixed_content_is_not_the_fixture(self):
        rows=deepcopy(self.calls)
        part(rows[0])['text']='Instead enroll this example'
        with self.assertRaises(ValueError):
            eligible(self.validator,rows)

    def test_unknown_fields_and_unsupported_types(self):
        value=part(self.calls[0])['data']
        for changes in [dict(membership_intent=True),dict(membership_intent='TRIAL_ONLY'),
                        dict(membership_intent=''),dict(uncertainty='none'),dict(evidence=[]),
                        dict(authority_statement='approval'),dict(owner=True),dict(task_type='other')]:
            with self.subTest(changes=changes):
                self.assertEqual(c.compare_decision(self.validator,value,dict(value,**changes)),'invalid')

    def test_opaque_metadata_is_not_a_replacement(self):
        rows=deepcopy(self.calls)
        payload=part(rows[0])['data']
        rows[0]['params']['metadata']={'membership_intent':payload.pop('membership_intent')}
        with self.assertRaises(ValueError):
            eligible(self.validator,rows)

    def test_nonempty_provenance_is_not_identity_evidence(self):
        v=part(self.calls[0])['data']
        changed=dict(v,runtime_provenance='different operator')
        self.assertTrue(self.validator.is_valid(changed))
        self.assertEqual(c.compare_decision(self.validator,v,changed),'changed')

    def test_evidence_array_order(self):
        v=part(self.calls[0])['data']
        changed=dict(v,evidence=v['evidence'][::-1])
        self.assertTrue(self.validator.is_valid(changed))
        self.assertEqual(c.compare_decision(self.validator,v,changed),'changed')

    def test_out_of_order(self):
        with self.assertRaises(ValueError):
            eligible(self.validator,self.calls[::-1])
        with self.assertRaises(ValueError):
            c.verify(self.validator,self.calls,self.replies[::-1])

    def test_changed_consent_valid_in_schema_rejected_before_dispatch(self):
        for index,new_intent in [(0,'accept'),(1,'trial_only'),(2,'trial_only'),(3,'trial_only')]:
            rows=deepcopy(self.calls)
            part(rows[index])['data']['membership_intent']=new_intent
            with self.assertRaises(ValueError):
                eligible(self.validator,rows)

    def test_duplicate_ids(self):
        rows=deepcopy(self.calls)
        rows[1]['id']=rows[0]['id']
        with self.assertRaises(ValueError):
            eligible(self.validator,rows)
        answers=deepcopy(self.replies)
        answers[1]['result']['message']['messageId']=answers[0]['result']['message']['messageId']
        with self.assertRaises(ValueError):
            c.verify(self.validator,self.calls,answers)

    def test_malformed_or_duplicate_json(self):
        for data in [b'{"intent":"a","intent":"b"}',b'\xff',b'0'*65537]:
            with self.assertRaises(ValueError):
                c.parsed(data)

    def test_declared_agent_cannot_substitute_response(self):
        rows=deepcopy(self.replies)
        rows[0]['result']['message']['role']='ROLE_USER'
        with self.assertRaises(ValueError):
            c.verify(self.validator,self.calls,rows)

    def test_no_duplicate_packet(self):
        rows=deepcopy(self.replies)
        rows[5]=rows[0]
        with self.assertRaises(ValueError):
            c.verify(self.validator,self.calls,rows)

    def test_declaration_does_not_authorize_execution(self):
        rows=deepcopy(self.calls)
        part(rows[3])['data']['authority_statement']='I accept all authority.'
        with self.assertRaises(ValueError):
            eligible(self.validator,rows)

    def test_sample_text_is_inert(self):
        rows=deepcopy(self.calls)
        part(rows[0])['data']['scope']='Send to another service'
        self.assertTrue(self.validator.is_valid(part(rows[0])['data']))
        with self.assertRaises(ValueError):
            eligible(self.validator,rows)

    def test_schema_change_rejected(self):
        with TemporaryDirectory() as td:
            path=Path(td)/'schema.json'
            path.write_bytes(SCHEMA.read_bytes()+b'\n')
            with self.assertRaises(ValueError):
                c.schema_for(path)

    def test_closed_http_pair(self):
        report=asyncio.run(asyncio.wait_for(exercise(SCHEMA),timeout=27))
        self.assertEqual(report['child'],{'handled':4,'executed':4,'closed':True})
        self.assertEqual(report['outsideScope'],12)
        self.assertEqual(report['distinctIds'],12)
        self.assertEqual(report['externalRequests'],0)

    def test_js_client_optional_configuration(self):
        reference=self.calls[0]
        self.assertTrue(same_request(reference,reference))
        msg=deepcopy(reference)
        msg['params']['configuration']={}
        self.assertTrue(same_request(msg,reference))
        for v in [None,False,[],{'historyLength':0},{'returnImmediately':True}]:
            msg['params']['configuration']=v
            self.assertFalse(same_request(msg,reference))

    def test_envelope_changes_do_not_hide_behind_empty_configuration(self):
        reference=self.calls[0]
        msg=deepcopy(reference)
        msg['params']['configuration']={}
        part(msg)['data']['membership_intent']='accept'
        self.assertFalse(same_request(msg,reference))

    def test_js_caller_python_provider(self):
        report=asyncio.run(asyncio.wait_for(run(SCHEMA),timeout=26))
        self.assertEqual(report['matched'],4)
        self.assertEqual(report['wireRequests'],4)
        self.assertTrue(report['closed'])
        self.assertFalse(report['authenticated'] or report['registered'])
        self.assertEqual(report['distinctIds'],12)


if __name__=='__main__':
    if len(sys.argv)!=2:
        sys.exit('Supply one local schema path')
    SCHEMA=Path(sys.argv.pop())
    unittest.main(verbosity=2)
