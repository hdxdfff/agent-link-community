// Local process only. The test never opens a listener or contacts the Internet.
import {createInterface} from 'node:readline'
import {world} from '../../joint/fixture.mjs'
import {listenProfile,authorizeListener} from '../../messenger/listen.mjs'
import {claim} from '../../messenger/names.mjs'
import {checkReceipt} from '../../delivery/node.mjs'
const cleanup=[]
const w=world({mock:{timers:{enable(){},tick(){}}},after:f=>cleanup.push(f)})
const output=value=>process.stdout.write(JSON.stringify(value)+'\n')
const streams=[]
function bind(h){
 h.ctx.getWebSockets=()=>streams.filter(w=>w.h===h&&!w.ended)
}
for(const h of Object.values(w.nodes))bind(h)
function startListener(h,base,data){
 const request=new Request(base+'/v1/listen',{headers:{'Upgrade':'websocket',
  'Sec-WebSocket-Protocol':listenProfile.protocol,'X-Agent-Link-Listen':data}})
 const sub=authorizeListener(h,request)
 const ws={h,attachment:sub.attachment,frames:[sub.ready],
  deserializeAttachment(){return structuredClone(this.attachment)},
  serializeAttachment(a){this.attachment=structuredClone(a)},
  send(text){this.frames.push(text)},close(code){this.ended=code}}
 streams.push(ws)
 return streams.length-1
}
const node=w.mailbox[1]
output({pins:w.pins,peer:w.addresses[1]})
async function run({op,base,path,data,peer,id,value,scopes,kind,parent}){
 if(op==='start-listener'){
  const name=Object.keys(w.pins).find(name=>w.pins[name].url===base)
  return startListener(w.nodes[name],base,data)
 }
 if(op==='next-event'){
  const ws=streams[id]
  return {text:ws.frames.shift()||null,closed:ws.ended||null}
 }
 if(op==='end-listener'){streams[id].close(1000);return true}
 if(op==='post'){
  const entry=Object.entries(w.pins).find(([,h])=>h.url===base)
  if(!entry||!/^\/v1\/(cmd|alias(?:\?id=[a-z0-9-]+)?)$/.test(path))throw Error('unexpected route')
  const res=await w.nodes[entry[0]].fetch(new Request(base+path,data===null?{}:{
   method:'POST',body:data,headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(data))}}))
  return {status:res.status,response:await res.text()}
 }
 if(op==='node-name')return w.nodes.pine.claim(claim(w.agents[1],value))
 if(op==='node-grant')return node.allow(peer,scopes,1)
 if(op==='node-cut')return node.cut(peer)
 if(op==='node-read')return node.read(peer,id)
 if(op==='node-inbox')return node.inbox(peer)
 if(op==='node-send')return (await node.submit(node.prepare(peer,kind,value,parent||''))).data
 if(op==='node-status'){
  const {q:query,receipt}=await node.status(peer,id)
  return {query,receipt}
 }
 if(op==='node-verify')return checkReceipt(value,w.pins)
 if(op==='inferences')return w.providers.length
 throw Error('unknown test action')
}
try{
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  try{output({value:await run(JSON.parse(line))})}
  catch(e){output({error:e.status||'fixture failure'})}
 }
}finally{for(const f of cleanup)f()}
