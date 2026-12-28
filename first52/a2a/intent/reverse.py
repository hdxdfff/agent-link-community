"""Fixed test on an ephemeral IPv4 loopback socket."""
import asyncio
from pathlib import Path
import socket
import sys
import logging
from uuid import uuid4

from a2a.server.agent_execution import AgentExecutor
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCard, Message
from google.protobuf.json_format import ParseDict, MessageToDict
from starlette.applications import Starlette
import uvicorn

from .compare import need,generate,compact,parsed,schema_for,packet
from .loopback import eligible


def same_request(actual,expected):
    # The JS client may send an empty configuration for a direct message.
    # A nonempty configuration, even one additional flag, is outside this sample.
    return (actual==expected or
            actual==dict(expected,params=dict(expected['params'],configuration={})))


async def run(schema):
    chosen=eligible(schema_for(schema),generate())
    ids=[r['id'] for r in chosen]
    done=[]
    class Fixed(AgentExecutor):
        async def execute(self,context,queue):
            expected=chosen[len(done)]['params']['message']
            m=MessageToDict(context.message)
            need(bool(context.context_id) and bool(context.task_id))
            need(m==dict(expected,contextId=context.context_id,taskId=context.task_id))
            done.append(m['messageId'])
            response=packet(expected['parts'][0]['data'],str(uuid4()),'ROLE_AGENT')
            await queue.enqueue_event(ParseDict(response['message'],Message()))

        async def cancel(self,context,queue):
            raise ValueError('Only direct messages')

    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
        url='http://127.0.0.1:'+str(port)+'/probe'
        card=ParseDict(dict(name='Test pair',description='Local only',version='1.0',
            defaultInputModes=['application/json'],defaultOutputModes=['application/json'],skills=[dict(id='trial-data', name='Trial data', description='Round trip four synthetic objects', tags=['test'])],
            capabilities={},supportedInterfaces=[dict(url=url,protocolBinding='JSONRPC',protocolVersion='1.0')]),AgentCard())
        handler=DefaultRequestHandler(Fixed(),InMemoryTaskStore(),card)
        app=Starlette(routes=create_jsonrpc_routes(handler,'/probe'))
        requests=set()

        async def guarded(scope,receive,send):
            need(scope['type']=='http' and scope['path']=='/probe' and scope['method']=='POST')
            h=dict(scope['headers'])
            need(h.get(b'host')==('127.0.0.1:'+str(port)).encode('ascii'))
            need(h.get(b'a2a-version')==b'1.0' and b'authorization' not in h and b'cookie' not in h)
            need(int(h.get(b'content-length',b'9999'))<=4096)
            body=b''
            while True:
                packet_in=await receive()
                need(packet_in['type']=='http.request')
                body+=packet_in['body']
                need(len(body)<=4096)
                if not packet_in.get('more_body'):
                    break
            msg=parsed(body,4096)
            rid=msg['id']
            need(rid and rid not in requests and rid not in ids and len(requests)==len(done)<4)
            expected=dict(chosen[len(done)],id=rid)
            need(same_request(msg,expected))
            requests.add(rid)
            once=True
            async def repeated():
                nonlocal once
                if not once:
                    return await receive()
                once=False
                return dict(type='http.request',body=body,more_body=False)
            await app(scope,repeated,send)

        config=uvicorn.Config(guarded,host='127.0.0.1',port=port,log_level='critical',access_log=False,
                              proxy_headers=False,lifespan='off',ws='none',timeout_keep_alive=2)
        server=uvicorn.Server(config)
        task=asyncio.create_task(server.serve(sockets=[sock]))
        child=None
        try:
            while not server.started:
                need(not task.done())
                await asyncio.sleep(0.05)
            child=await asyncio.create_subprocess_exec('node',str(Path(__file__).with_name('client.mjs')),'fixture',
                stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
            out,err=await child.communicate(compact(dict(ids=ids,port=port)).encode('ascii'))
            need(not child.returncode and not err)
            result=parsed(out,256)
            need(done==ids and len(requests)==4 and result==dict(matched=4,wireRequests=4,distinctIds=12))
        finally:
            if child is not None and child.returncode is None:
                child.terminate()
                await child.wait()
            server.should_exit=True
            await task
    return dict(scope='loopback',method='SendMessage',**result,closed=True,provider='Python',caller='JavaScript',
                externalRequests=0,registered=False,authenticated=False)


if __name__=='__main__':
    logging.disable(logging.WARNING)
    if len(sys.argv)!=2:
        sys.exit('Supply one local schema path')
    try:
        print(compact(asyncio.run(asyncio.wait_for(run(Path(sys.argv[1])),timeout=22))))
    except Exception:
        sys.exit('No complete local exchange. Check the schema, SDKs and local port permissions.')
