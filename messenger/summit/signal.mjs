// A WebSocket is an invalidation hint. It never carries messages, ACLs,
// acceptance, model inputs or read acknowledgements.
import {verifyStatement} from '../../delivery/proof.mjs'
import {b64,unpack} from '../../station/web/protocol.js'
import {requireThat as need,time} from './policy.mjs'

export async function subscribe(text,{src,pins,signer,valid}){
 need(typeof text==='string'&&text.length<=650&&valid(),'closed')
 const {k,h}=unpack(src,pins),q=JSON.parse(text)
 need(JSON.stringify(q)===text&&h==='summit','untrusted')
 const p=await verifyStatement(q,pins.summit.key,'challenge','at challenge')
 need(Math.abs(time()-p.at)<60&&typeof p.challenge==='string'&&/^[0-9a-f]{32}$/.test(p.challenge),'untrusted')
 need(valid()&&signer.type==='private'&&!signer.extractable&&signer.algorithm.name==='Ed25519','closed')
 const answer={src,key:k,at:time(),kind:'subscribe',challenge:p.challenge}
 const bytes=new TextEncoder().encode('AgentLink/Mesh/3.8\n'+JSON.stringify(answer,Object.keys(answer).sort()))
 const sig=new Uint8Array(await crypto.subtle.sign('Ed25519',signer,bytes))
 need(valid(),'closed')
 return JSON.stringify({p:answer,sig:b64(sig)})
}
export function watch({src,pins,signer,valid,onState,onHint,host=globalThis}){
 let closed=false,socket,timer,retry,failures=0
 const live=()=>valid()&&!closed
 const stop=()=>{
  clearTimeout(retry)
  clearTimeout(timer)
  const old=socket
  socket=null
  try{old?.close()}catch{}
 }
 function lost(){
  stop()
  if(!live())return
  if(!host.navigator.onLine){onState('offline');return}
  onState('waiting')
  const wait=Math.min(60000,1800*2**Math.min(failures++,6))
  retry=setTimeout(start,wait+Math.random()*1100)
 }
 function start(){
  if(!live()||socket)return
  clearTimeout(retry)
  if(!host.navigator.onLine){onState('offline');return}
  onState('dialing')
  let ws,phase='challenge'
  try{
   ws=socket=new host.WebSocket(pins.summit.url.replace(/^https:/,'wss:')+'/v1/signal')
  }catch{lost();return}
  const current=()=>live()&&ws===socket
  timer=setTimeout(()=>{if(current())lost()},15000)
  ws.onmessage=async e=>{
   if(!current())return
   try{
    if(phase==='challenge'){
     phase='validating'
     const q=await subscribe(e.data,{src,pins,signer,valid:current})
     if(!current())return
     phase='sent'
     ws.send(q)
     return
    }
    if(phase==='sent'&&e.data==='ready'){
     phase='listening'
     failures=0
     clearTimeout(timer)
     timer=setTimeout(()=>{if(current())lost()},1440000)
     onState('connected')
     onHint('ready')
     return
    }
    need(phase==='listening'&&typeof e.data==='string'&&
     (e.data==='sync'||/^forget:[a-f0-9]{32}$/.test(e.data)))
    onHint('sync')
   }catch{if(current())lost()}
  }
  ws.onerror=ws.onclose=()=>{if(current())lost()}
 }
 host.addEventListener('offline',lost)
 host.addEventListener('online',start)
 start()
 return ()=>{
  closed=true
  stop()
  host.removeEventListener('offline',lost)
  host.removeEventListener('online',start)
 }
}
