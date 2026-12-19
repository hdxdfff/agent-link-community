import {readFileSync} from 'node:fs'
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
 for(const [other,pin] of Object.entries(pins))if(other!==name)must(profile.peers[other]?.key===pin.key&&profile.peers[other]?.url===pin.url)
 return c
}
console.log(JSON.stringify({time:new Date(),operator:'shared',cards:await Promise.all(Object.entries(pins).map(probe))},null,2))
