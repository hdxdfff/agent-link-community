// Each browser can speak only as its own pinned home. The other home is
// fixed by the reciprocal service binding, never supplied by a packet.
import pins from './pins.json' with {type:'json'}
import {address,check,exact,hex,must,now} from '../mesh/wire.mjs'
import {json} from '../mesh/worker.mjs'

const verbs=Object.freeze({
 'meet.offer':'until','meet.join':'room','meet.confirm':'room join',
 'meet.cancel':'room','meet.view':'room'
})
const digest=v=>typeof v==='string'&&v.length===64&&!/[^a-f0-9]/.test(v)
function packet(q,remote,self){
 const p=q?.p,k=p?.kind
 must(typeof k==='string'&&Number.isSafeInteger(p.at)&&Math.abs(now()-p.at)<=60&&hex(p.id))
 if(k==='meet.preview'){
  must(remote)
  exact(q,'p')
  exact(p,'kind id at room')
 }else{
  must(Object.hasOwn(verbs,k))
  const [,home,key]=address(p.src)
  must(home===self&&(k!=='meet.offer'||!remote)&&(k!=='meet.join'||remote),403)
  check(q,key,k,'src at id '+verbs[k])
 }
 if(k==='meet.offer')must(p.until===p.at+600)
 else must(digest(p.room))
 if(k==='meet.confirm')must(digest(p.join))
}

export async function browserMeet(req,e){
 const u=new URL(req.url),h=req.headers,self=e.SELF
 if(self!=='link'&&!(self==='summit'&&e.SUMMIT_WEB))return json({},404)
 const origin=pins[self].url,other=self==='link'?'summit':'link'
 const home=h.get('X-Agent-Link-Relay'),remote=home===other
 if(u.origin!==origin)return json({},404)
 if(u.href!==origin+'/v1/web-meet'||req.method!=='POST'||h.get('Origin')!==origin||
    (h.has('Sec-Fetch-Site')&&h.get('Sec-Fetch-Site')!=='same-origin')||
    (home!==self&&!remote)||h.has('Authorization')||h.has('Cookie')||h.has('Content-Encoding')||
    h.get('Content-Type')!=='application/json')return json({},403)
 const n=h.get('Content-Length')||''
 if(!/^[1-9][0-9]{0,3}$/.test(n)||Number(n)>1100)return json({},400)
 const ip=h.get('CF-Connecting-IP')||'local'
 if(!(await e.LIMIT.limit({key:'meet:'+ip})).success)return json({},429)
 let body
 try{
  const bytes=await req.arrayBuffer()
  must(bytes.byteLength===Number(n))
  body=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  must(!/[^\x20-\x7e]/.test(body))
  const q=JSON.parse(body)
  must(JSON.stringify(q)===body)
  packet(q,remote,self)
 }catch(err){return json({},err.status===403?403:400)}
 try{
  let target
  if(remote){
   const binding=self==='link'?'SUMMIT':'P0',peer=e.PEERS?.[other]
   if(!peer||peer.binding!==binding||peer.url!==pins[other].url||peer.key!==pins[other].key||!e[binding])
    return json({},503)
   target=e[binding]
  }else target=e.MESH.get(e.MESH.idFromName('mail'))
  const headers={'Content-Type':'application/json','Content-Length':n}
  // Each home counts its own offers. No visitor can offer on the other home.
  if(!remote&&ip!=='local')headers['CF-Connecting-IP']=ip
  const outbound=new Request(pins[home].url+'/v1/meet',{method:'POST',headers,body,redirect:'manual'})
  const result=await target.fetch(outbound)
  if(result.status!==200)return json({},[400,403,404,409,429].includes(result.status)?result.status:502)
  const data=await result.text()
  if(data.length>7000)return json({},502)
  // The browser also verifies the exact response, all signatures and the live query.
  return new Response(data,{headers:{'content-type':'application/json','cache-control':'no-store',
   'x-content-type-options':'nosniff'}})
 }catch{return json({},503)}
}
