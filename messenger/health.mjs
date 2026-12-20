import {readFileSync} from 'node:fs'
import {limits as official} from '../quick/protocol.mjs'
import {model} from '../resident/protocol.mjs'
import {card} from '../station/operator.mjs'
import {must} from '../mesh/wire.mjs'
const pins=JSON.parse(readFileSync(new URL('./pins.json',import.meta.url)))
const probe=async ([name,{url,key}])=>{
 const c=await card(url,key)
 must(c.name===name)
 const r=await fetch(url+'/.well-known/agent-link.json',{redirect:'error',signal:AbortSignal.timeout(12000)})
 must(r.ok)
 const profile=await r.json()
 must(profile.version==='4.0'&&profile.name===name&&profile.origin===url)
 const readback=profile.readback
 must(readback?.version===1&&readback.textOnly===true&&readback.firstRead===true)
 const checked=profile.checked
 must(checked?.version===1&&checked.inbox===true&&checked.maxItems===4)
 const review=profile.review
 must(review?.version===1&&review.scope==='booking'&&review.textOnly===true)
 const listener=profile.listen
 must(listener?.version===1&&listener.protocol==='agentlink.inbox.v1'&&
  listener.maxSeconds===900&&listener.maxHints===32)
 for(const [other,pin] of Object.entries(pins))if(other!==name)must(profile.peers[other]?.key===pin.key&&profile.peers[other]?.url===pin.url)
 must(profile.cloud?.version==='4.1'&&profile.cloud.maxCalls===1&&profile.cloud.engines.includes('sha256')&&profile.cloud.engines.includes(model))
 must(profile.assistant?.version==='4.2'&&profile.assistant.single===true&&profile.assistant.window===180&&profile.assistant.maxDaily===16)
 const h=profile.history
 must(h?.version==='4.4'&&h.pageSize===8&&h.maxSeconds===86400&&h.defaultOn===false&&h.readOnly===true)
 const v=profile.reader
 must(v?.version==='4.5'&&v.offerSeconds===180&&v.seconds===900&&v.maxScreens===3&&v.maxItems===8&&v.refreshSeconds===20)
 const b=profile.later
 must(b?.version==='4.7'&&b.maxSeconds===3600&&b.daily===16&&b.maxOpen===3&&b.uses===1)
 const x=profile.exchange
 must(x?.version==='4.6'&&x.resultReadRecovery===true)
 if(name==='summit')for(const [k,v] of Object.entries(official))must(profile.official?.[k]===v)
 else must(!profile.official)
 return {...c,readback:readback.version,checked:checked.version,review:review.version,official:profile.official?.version||null,cloud:profile.cloud.version,assistant:profile.assistant.version,history:h.version,viewer:v.version,exchange:x.version,later:b.version}
}
console.log(JSON.stringify({time:new Date(),operator:'shared',cards:await Promise.all(Object.entries(pins).map(probe))},null,2))
