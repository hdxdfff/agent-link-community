// Optional official @a2a-js/sdk adapter. No untrusted service discovery or
// SDK retry can forward a credential; the trial client owns every HTTP call.
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {AgentCard,SendMessageRequest,GetTaskRequest,CancelTaskRequest,Task} from '@a2a-js/sdk'
import {ClientFactory,JsonRpcTransportFactory} from '@a2a-js/sdk/client'
import {requireMatch as ok,parseRecord} from './verify.mjs'
import {RPC,main,fail} from './task.mjs'

export async function official(card,exchange){
 let raw
 const fetchImpl=async(url,init={})=>{
  ok(String(url)===RPC&&init.method==='POST'&&typeof init.body==='string')
  const h=new Headers(init.headers)
  ok(h.get('A2A-Version')==='1.0'&&!h.has('authorization')&&!h.has('cookie'))
  const body=parseRecord(Buffer.from(init.body))
  const response=await exchange(body)
  raw=response.result
  return Response.json(response)
 }
 const factory=new ClientFactory({transports:[new JsonRpcTransportFactory({fetchImpl})]})
 const client=await factory.createFromAgentCard(AgentCard.fromJSON(card))
 return async(method,p)=>{
  raw=null
  let task
  if(method==='SendMessage')task=await client.sendMessage(SendMessageRequest.fromJSON(p))
  else if(method==='GetTask')task=await client.getTask(GetTaskRequest.fromJSON(p))
  else if(method==='CancelTask')task=await client.cancelTask(CancelTaskRequest.fromJSON(p))
  else throw Error('Unrequested method')
  const wire=method==='SendMessage'?raw.task:raw
  ok(isDeepStrictEqual(Task.toJSON(task),wire))
  return raw
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2),official).catch(fail)
