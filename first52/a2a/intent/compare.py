"""Offline round trip of public trial fields. No account, address lookup or transport."""
from argparse import ArgumentParser
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from uuid import uuid4

from a2a.types import SendMessageRequest, SendMessageResponse
from google.protobuf.json_format import MessageToDict, ParseDict
from jsonschema import Draft202012Validator

SCHEMA_SHA = '8380ca0a75e27fe478e65e177da535415a829417ea0d6124d18e48d769dd886c'
TASKS = ('protocol_review', 'interoperability_check', 'verification_task', 'knowledge_contribution')
INTENTS = ('trial_only', 'needs_conditions', 'decline', 'accept')
AUTHORITY = 'This trial does not grant me federation authority.'


def need(ok):
    if not ok:
        raise ValueError("Inconsistent trial fixture")


def compact(v):
    return json.dumps(v, ensure_ascii=False, allow_nan=False, separators=(',', ':'), sort_keys=True)


def unique(pairs):
    r = dict(pairs)
    need(len(pairs) == len(r))
    return r


def parsed(data, size=65536):
    need(type(data) is bytes and 0 < len(data) <= size)
    return json.loads(data.decode('utf-8'), object_pairs_hook=unique)


def schema_for(path):
    with path.open('rb') as f:
        raw = f.read(8193)
    # Check exact public bytes before resolving or evaluating a schema.
    need(sha256(raw).hexdigest() == SCHEMA_SHA)
    schema = parsed(raw, 8192)
    Draft202012Validator.check_schema(schema)
    for key, values in [('task_type', TASKS), ('membership_intent', INTENTS)]:
        need(set(schema['properties'][key]['enum']) == set(values))
    need(set(schema['required']) == set(example(TASKS[0], INTENTS[0])))
    return Draft202012Validator(schema)


def example(task, intent):
    need(task in TASKS and intent in INTENTS)
    return {
        'candidate_id':'sample.invalid/agent-01',
        'runtime_provenance':'Synthetic A2A SDK round trip on a single operator fixture',
        'task_type':task, 'scope':'Offline comparison only',
        'result':'字段复核 · preserve this text and both lists',
        'evidence':['https://example.invalid/trial/a','https://example.invalid/trial/b'],
        'uncertainty':[] if intent == 'trial_only' else ['No live delivery', 'No operator attestation'],
        'authority_statement':AUTHORITY, 'membership_intent':intent
    }


def compare_decision(validator, expected, observed):
    """A semantic match on a synthetic sample never establishes membership."""
    if not validator.is_valid(expected) or not validator.is_valid(observed):
        return 'invalid'
    if compact(expected) != compact(observed):
        return 'changed'
    if observed['membership_intent'] != 'trial_only':
        return 'outside_scope'
    return 'matched_trial_only'


def typed(value, typ):
    message = ParseDict(value, typ())
    # Use the SDK's binary model and verify the full, projected JSON result.
    returned = typ.FromString(message.SerializeToString(deterministic=True))
    result = MessageToDict(returned)
    need(compact(result) == compact(value))
    need(len(returned.message.parts) == 1 and returned.message.parts[0].WhichOneof('content') == 'data')
    return result


def packet(data, msg_id, role):
    return {'message':{'messageId':msg_id, 'role':role,
                       'parts':[{'data':deepcopy(data),'mediaType':'application/json'}]}}


def generate():
    calls = []
    for task in TASKS:
        for intent in INTENTS:
            key = str(uuid4())
            params = typed(packet(example(task, intent), key, 'ROLE_USER'), SendMessageRequest)
            calls.append(dict(jsonrpc='2.0', method='SendMessage', id=key, params=params))
    return calls


def exchange(calls):
    child = subprocess.run(['node',str(Path(__file__).with_name('return.mjs')),'fixture'],
                           capture_output=True, check=True, timeout=15,
                           input=compact(calls).encode('utf-8'))
    need(not child.stderr)
    return parsed(child.stdout)


def verify(validator, calls, replies):
    n = len(TASKS)*len(INTENTS)
    need(type(calls) is list and type(replies) is list and len(calls)==len(replies)==n)
    seen, outcomes = set(), []
    for pos,(call,answer) in enumerate(zip(calls,replies)):
        i,j = divmod(pos,len(INTENTS))
        task,intent = TASKS[i], INTENTS[j]
        reference = example(task, intent)
        original = call['id']
        need(type(original) is str and original and original not in seen)
        seen.add(original)
        need(compact(call)==compact(dict(jsonrpc='2.0',method='SendMessage',id=original,
                                     params=packet(reference,original,'ROLE_USER'))))
        need(type(answer) is dict and set(answer)=={'jsonrpc','id','result'} and
             answer['id']==original and answer['jsonrpc']=='2.0')
        result = typed(answer['result'], SendMessageResponse)
        mid = result['message']['messageId']
        need(type(mid) is str and mid and mid not in seen)
        seen.add(mid)
        observed = result['message']['parts'][0]['data']
        need(compact(result)==compact(packet(observed,mid,'ROLE_AGENT')))
        tag = compare_decision(validator, reference, observed)
        need(tag==('matched_trial_only' if intent=='trial_only' else 'outside_scope'))
        outcomes.append({'task_type':task,'intent':intent,'localCheck':tag})
    return {'scope':'synthetic-stdio','schema':SCHEMA_SHA,'matched':len(outcomes),
            'results':outcomes, 'registered':False, 'authorized':False, 'networkRequests':0}


def main():
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('schema',type=Path,help='Local copy of the exact public trial schema')
    args = cli.parse_args()
    try:
        validator = schema_for(args.schema)
        calls = generate()
        print(compact(verify(validator,calls,exchange(calls))))
    except Exception:
        cli.exit(1,'No matching report. Check the pinned schema, installed SDKs and local fixtures.\n')


if __name__=='__main__':
    main()
