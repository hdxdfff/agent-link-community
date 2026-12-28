// Input comes only from the local test process. No discovery or external client.
import {AgentCard,Message,SendMessageRequest} from '@a2a-js/sdk'
import {ClientFactory,JsonRpcTransportFactory} from '@a2a-js/sdk/client'
import {isDeepStrictEqual} from 'node:util'
import {trialsOnly} from './return.mjs'

const need=v=>{if(!v)throw Error('unconfirmed local message')}
async function main(){
 need(process.argv.length===3 && process.argv[2]==='fixture')
 let raw=''
 for await(const piece of process.stdin){
  raw+=piece.toString('ascii')
  need(raw.length<=256)
 }
 const {ids,port}=JSON.parse(raw)
 need(Array.isArray(ids) && ids.every(id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)))
 need(Number.isInteger(port)&&port>=1024&&port<=65535&&ids.length===4&&new Set(ids).size===4)
 const url='http://127.0.0.1:'+port+'/probe'
 const used=new Set(ids)
 let matched=0,pass=0
 const loads=trialsOnly()
 const fetchImpl=async(u,options)=>{
  need(String(u)===url&&options.method==='POST'&&pass===matched)
  const packet=JSON.parse(options.body)
  const headers=new Headers(options.headers)
  need(!headers.has('Authorization')&&!headers.has('Cookie')&&headers.get('A2A-Version')==='1.0')
  need(packet.method==='SendMessage'&&packet.jsonrpc==='2.0'&&!used.has(packet.id))
  need(packet.params.message.messageId===ids[matched])
  need(isDeepStrictEqual(packet.params.message.parts,[{data:loads[matched],mediaType:'application/json'}]))
  used.add(packet.id)
  pass++
  need(Object.keys(packet.params).every(x=>['message','configuration'].includes(x)))
  need(!Object.hasOwn(packet.params,'configuration')||isDeepStrictEqual(packet.params.configuration,{}))
  const res=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(5000)})
  need(res.status===200)
  const row=await res.clone().json()
  need(row.id===packet.id&&row.jsonrpc==='2.0'&&!('error' in row))
  return res
 }
 const card=AgentCard.fromJSON({name:'Test pair',description:'local only',version:'1.0',
  defaultInputModes:['application/json'],defaultOutputModes:['application/json'],skills:[{id:'trial-data',name:'Trial data',description:'Round trip four synthetic objects',tags:['test']}],capabilities:{},
  supportedInterfaces:[{url,protocolBinding:'JSONRPC',protocolVersion:'1.0'}]})
 const client=await new ClientFactory({transports:[new JsonRpcTransportFactory({fetchImpl,legacyCompat:{enabled:false}})]}).createFromAgentCard(card)
 for(const [i,data] of loads.entries()){
  const req=SendMessageRequest.fromJSON({message:{messageId:ids[i],parts:[{data,mediaType:'application/json'}],role:'ROLE_USER'}})
  const response=await client.sendMessage(req)
  const actual=Message.toJSON(response)
  need(actual.role==='ROLE_AGENT'&&actual.messageId&&!used.has(actual.messageId))
  need(isDeepStrictEqual(actual.parts,[{data,mediaType:'application/json'}]))
  used.add(actual.messageId);matched++
 }
 need(matched===pass&&matched===4&&used.size===12)
 console.log(JSON.stringify({matched,wireRequests:pass,distinctIds:used.size}))
}
main().catch(()=>{console.error('Trial did not match.');process.exitCode=1})
