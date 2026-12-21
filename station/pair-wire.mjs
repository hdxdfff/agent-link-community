// Provisioning data only. No URL is ever discovered from a signed message.
import {exact,hash,must,raw} from '../mesh/wire.mjs'
import official from '../messenger/pins.json' with {type:'json'}

const blocked=new Set([official.link.key,official.summit.key])
export const features='contact.inbox,contact.readback,contact.exchange,contact.service.readback'
export function stationPin(name,pin){
 must(typeof name==='string'&&/^[a-z][a-z0-9-]{1,23}$/.test(name)&&
   !['link','summit','constructor','prototype'].includes(name))
 exact(pin,'url key')
 const {url,key}=pin
 must(typeof url==='string'&&url.length<=158)
 const m=/^https:\/\/al-([a-z][a-z0-9-]{1,23})-([0-9a-f]{12})\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.workers\.dev$/.exec(url)
 must(m&&m[1]===name&&!blocked.has(key))
 raw(key)
 return {name,url,key,namespace:m[3]}
}

export function reviewPair(pins){
 must(pins&&typeof pins==='object'&&!Array.isArray(pins)&&Object.keys(pins).length===2)
 const relays=Object.keys(pins).sort().map(n=>stationPin(n,pins[n]))
 const [a,b]=relays
 must(a.key!==b.key&&a.url!==b.url)
 const code=hash(JSON.stringify(['AgentLink/RelayPair/1',...relays.map(r=>[r.name,r.url,r.key])]))
 return {relays,code,shared_namespace:a.namespace===b.namespace}
}
