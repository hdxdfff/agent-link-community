"""Four preselected public fixtures through the SDKs over an ephemeral loopback socket."""
from argparse import ArgumentParser
import asyncio
from pathlib import Path
import sys
from uuid import UUID

import httpx
from a2a.client.transports import JsonRpcTransport
from a2a.types import AgentCard, SendMessageRequest
from google.protobuf.json_format import MessageToDict, ParseDict

from .compare import (INTENTS, TASKS, compare_decision, compact, example, generate,
                      need, packet, parsed, schema_for)


def eligible(validator, calls):
    need(len(calls) == len(TASKS)*len(INTENTS))
    need(len({item['id'] for item in calls}) == len(calls))
    selected = []
    for ordinal,item in enumerate(calls):
        data = item['params']['message']['parts'][0]['data']
        need(validator.is_valid(data))
        i,j = divmod(ordinal,len(INTENTS))
        expected = example(TASKS[i], INTENTS[j])
        mid = item['id']
        need(type(mid) is str and str(UUID(mid)) == mid)
        need(compact(item)==compact(dict(jsonrpc='2.0', id=mid, method='SendMessage',
                                        params=packet(expected, mid, 'ROLE_USER'))))
        if data['membership_intent'] != 'trial_only':
            continue
        selected.append(item)
    need(len(selected)==len({c['id'] for c in selected})==len(TASKS))
    return selected


async def exercise(schema):
    validator = schema_for(schema)
    calls = generate()
    selected = eligible(validator,calls)
    ids = [item['id'] for item in selected]
    child = await asyncio.create_subprocess_exec('node', str(Path(__file__).with_name('loop.mjs')),
                                                'fixture', stdin=asyncio.subprocess.PIPE,
                                                stdout=asyncio.subprocess.PIPE,
                                                stderr=asyncio.subprocess.PIPE)
    try:
        child.stdin.write(compact(ids).encode('ascii'))
        await child.stdin.drain()
        child.stdin.close()
        port = int(await asyncio.wait_for(child.stdout.readline(), timeout=7))
        need(1024 <= port <= 65535)
        url='http://127.0.0.1:'+str(port)+'/probe'
        card=ParseDict(dict(name='Local trial mirror',description='Fixed synthetic messages',
                            version='1',defaultInputModes=['application/json'],
                            defaultOutputModes=['application/json'],capabilities={},
                            skills=[dict(id='trial-data', name='Trial data', description='Round trip four synthetic objects', tags=['test'])],
                            supportedInterfaces=[dict(url=url,protocolBinding='JSONRPC',
                                                      protocolVersion='1.0')]),AgentCard())
        seen=set(ids)
        observed=[]
        request_ids=[]

        async def capture(req):
            need(str(req.url)==url and req.method=='POST' and len(request_ids)==len(observed))
            raw=parsed(req.content,4096)
            rid=raw['id']
            need(type(rid) is str and rid and rid not in seen)
            need(compact(raw)==compact({**selected[len(observed)], 'id':rid}))
            seen.add(rid)
            request_ids.append(rid)

        async def returned(response):
            need(response.status_code==200 and len(observed)+1==len(request_ids))
            row=parsed(await response.aread(),4096)
            need(set(row)=={'jsonrpc','id','result'} and row['id']==request_ids[-1] and row['jsonrpc']=='2.0')
            mid=row['result']['message']['messageId']
            need(type(mid) is str and mid and mid not in seen)
            seen.add(mid)
            expected=example(TASKS[len(observed)],'trial_only')
            need(compact(row['result'])==compact(packet(expected,mid,'ROLE_AGENT')))
            observed.append(row['result'])

        async with httpx.AsyncClient(timeout=5,trust_env=False,follow_redirects=False,
                                     headers={'A2A-Version':'1.0'},
                                     event_hooks={'request':[capture], 'response':[returned]}) as http:
            peer=JsonRpcTransport(http,card,url,is_shared_httpx=True)
            for i,item in enumerate(selected):
                reply=await peer.send_message(ParseDict(item['params'],SendMessageRequest()))
                need(compact(MessageToDict(reply))==compact(observed[i]))
                sent=item['params']['message']['parts'][0]['data']
                got=observed[i]['message']['parts'][0]['data']
                need(compare_decision(validator,sent,got)=='matched_trial_only')
        tail=await asyncio.wait_for(child.stdout.read(),timeout=7)
        need(await asyncio.wait_for(child.wait(),timeout=5)==0)
        need(not await child.stderr.read())
        summary=parsed(tail,256)
        need(summary=={'handled':4,'executed':4,'closed':True})
        need(len(request_ids)==len(observed)==len(TASKS) and len(seen)==3*len(TASKS))
        return dict(scope='loopback',method='SendMessage',dataParts=len(observed),
                    distinctIds=len(seen),outsideScope=len(calls)-len(selected),child=summary,
                    discovery=False,authenticated=False,registered=False,externalRequests=0)
    finally:
        if child.returncode is None:
            try:
                child.terminate()
            except ProcessLookupError:
                pass
            await child.wait()


def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('schema',type=Path)
    args=cli.parse_args()
    try:
        print(compact(asyncio.run(asyncio.wait_for(exercise(args.schema),timeout=27))))
    except Exception:
        sys.exit('No complete local round trip. Check the pinned schema, loopback access and SDK versions.')


if __name__=='__main__':
    main()
