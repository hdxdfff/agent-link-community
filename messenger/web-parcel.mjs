// Fixed origin browser facade. The Link relay remains authoritative for
// project pins, consent, revocation, request IDs, quotas and expiration.
import pins from './pins.json' with {type:'json'}
import {checkIntent,checkQuery,transferLimit} from './parcel-wire.mjs'
import {readPacket} from './parcel-worker.mjs'
import {exact,must} from '../mesh/wire.mjs'
import {json} from '../mesh/worker.mjs'

export async function webParcel(req,e){
 const h=req.headers,self=e.SELF,u=new URL(req.url)
 if(self!=='link'&&!(self==='summit'&&e.SUMMIT_WEB))return json({},404)
 const origin=pins[self].url,endpoint=pins.link.url+'/v1/parcel'
 if(u.origin!==origin)return json({},404)
 if(u.href!==origin+'/v1/web-parcel'||req.method!=='POST'||h.get('Origin')!==origin||
    (h.has('Sec-Fetch-Site')&&h.get('Sec-Fetch-Site')!=='same-origin')||
    h.get('X-Agent-Link-Receipt')!=='folio-pair-1'||h.get('Content-Type')!=='application/json'||
    ['Content-Encoding','Cookie','Authorization','Range'].some(k=>h.has(k)))return json({},403)
 const n=h.get('content-length'),ip=h.get('CF-Connecting-IP')||'local'
 if(!/^[1-9][0-9]{0,5}$/.test(n)||Number(n)>transferLimit)return json({},400)
 if(!(await e.LIMIT.limit({key:'parcel:'+ip})).success)return json({},429)
 const headers={'Content-Type':'application/json','Content-Length':n}
 let body
 try{
  // Do not forward the original request, its cookies, headers, or URL.
  const packet=await readPacket(new Request(endpoint,{method:'POST',body:req.body,headers,duplex:'half'}))
  exact(packet,'q offer parcel match cut')
  const {q,offer}=packet
  must(checkIntent(offer)===self&&offer.p.role===(self==='link'?'owner':'requester'),403)
  checkQuery(q,offer)
  body=JSON.stringify(packet)
  must(!/[^\x20-\x7e]/.test(body)&&body.length===Number(n))
 }catch(ex){return json({},[403,410].includes(ex.status)?ex.status:400)}
 try{
  let target
  if(self==='link'){
   target=e.MESH.get(e.MESH.idFromName('mail'))
   if(ip!=='local')headers['CF-Connecting-IP']=ip
  }else{
   const home=e.PEERS?.link
   if(!home||home.binding!=='P0'||home.url!==pins.link.url||home.key!==pins.link.key||!e.P0)
    return json({},503)
   target=e.P0
  }
  const res=await target.fetch(new Request(endpoint,{method:'POST',headers,body,redirect:'manual'}))
  if(res.status!==200||res.redirected)return json({},[400,403,404,409,410,429].includes(res.status)?res.status:502)
  const data=await res.text()
  if(data.length>transferLimit||/[^\x20-\x7e]/.test(data))return json({},502)
  return new Response(data,{headers:{'content-type':'application/json','cache-control':'no-store',
   'cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff'}})
 }catch{return json({},503)}
}
