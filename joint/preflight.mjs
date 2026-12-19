import {card} from '../station/operator.mjs'
import {must} from '../mesh/wire.mjs'
// Never visit addresses contained in inbound evidence or a contact card. Both URLs come
// from the operator's separately configured profile and were shown at review.
export async function preflight(pair,get=fetch){
 const result=await Promise.all(pair.nodes.map(async(n,i)=>{
  const {key,url}=pair.pins[n],other=pair.nodes[1-i]
  const signed=await card(url,key,get)
  must(signed.name===n,403)
  const r=await get(url+'/.well-known/agent-link.json',{redirect:'error',signal:AbortSignal.timeout(10000)})
  must(r.ok,r.status)
  const text=await r.text()
  must(text.length<16000)
  const profile=JSON.parse(text)
  must(profile.origin===url&&profile.name===n&&profile.cloud?.version==='4.1'&&
   Array.isArray(profile.cloud.engines)&&profile.cloud.engines.includes('sha256')&&profile.cloud.maxCalls===1,403)
  must(Object.hasOwn(profile.peers,other)&&profile.peers[other].url===pair.pins[other].url&&
   profile.peers[other].key===pair.pins[other].key,403)
  return {node:n,cardSigned:true,peerListed:true}
 }))
 return result
}
