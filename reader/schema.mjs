// Shared reader wire constraints. Only the owner authorizes a particular immutable selection.
export const profile=Object.freeze({version:'4.5',offerSeconds:180,seconds:900,maxItems:8,maxScreens:3,refreshSeconds:20})
export const positive=x=>Number.isSafeInteger(x)&&x>0
export const id32=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
export const tag=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export function must(x,status=400){
 if(!x)throw Object.assign(Error('Reader check failed ('+status+')'),{status})
}
export function shape(obj,fields){
 const keys=fields.split(' ')
 must(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)))
}
export function code(hash){
 must(tag(hash))
 const n=BigInt('0x'+hash.slice(0,20))
 return Array.from({length:16},(_,i)=>alphabet[Number(n>>BigInt(5*(15-i))&31n)]).join('')
}
export function input(s){
 must(typeof s==='string'&&s.length<48&&/^[a-zA-Z0-9 -]+$/.test(s))
 const plain=s.toUpperCase().replace(/[ -]/g,'').replaceAll('O','0').replace(/[IL]/g,'1')
 must(plain.length===16&&[...plain].every(x=>alphabet.includes(x)))
 return plain
}
export function display(s){
 return input(s).match(/.{4}/g).join(' ')
}
export function compare(hash){
 must(tag(hash))
 return (parseInt(hash.slice(-10),16)%1000000).toString().padStart(6,'0')
}
const addr=/^[a-z][a-z0-9-]{1,23}$/
const owner='src dst id at rev marker'
export const fields=Object.freeze({
 'reader.offer':'home id at until box',
 'reader.lookup':owner+' code',
 'reader.give':owner+' other offer targets until box digest',
 'reader.list':owner,
 'reader.close':'src dst id at offer grant',
 'reader.wait':'home id at offer',
 'reader.view':'home id at offer grant',
 'reader.renew':'home id at offer grant',
 'reader.stop':'home id at offer',
 'reader.probe':'from to id at activation request rev',
 'reader.subscribe':'at challenge offer'
})
export function targets(s){
 must(typeof s==='string'&&s.length<=profile.maxItems*33-1)
 const ids=s.split(',')
 must(ids.length>=1&&ids.every(id32)&&new Set(ids).size===ids.length)
 return ids
}
export function schema(p){
 must(p&&Object.hasOwn(fields,p.kind))
 shape(p,'kind key '+fields[p.kind])
 must(positive(p.at))
 if('id' in p)must(id32(p.id))
 if('home' in p)must(typeof p.home==='string'&&addr.test(p.home))
 if('rev' in p)must(positive(p.rev))
 if('marker' in p)must(id32(p.marker))
 if('offer' in p)must(tag(p.offer))
 if('grant' in p)must(tag(p.grant))
 if('box' in p)must(p.key!==p.box)
 switch(p.kind){
  case 'reader.offer':
   must(positive(p.until)&&p.until===p.at+profile.offerSeconds)
   break
  case 'reader.give':
   must(positive(p.other)&&positive(p.until)&&p.until>p.at&&p.until<=p.at+profile.seconds&&tag(p.digest))
   targets(p.targets)
   break
  case 'reader.lookup':must(input(p.code)===p.code);break
  case 'reader.probe':must(tag(p.activation)&&tag(p.request)&&p.from!==p.to);break
  case 'reader.subscribe':must(id32(p.challenge));break
 }
 return p
}
export function context(p){
 // GCM additional data and HKDF context are bound to this one owner decision.
 const {src,dst,id,at,rev,other,marker,offer,targets,until,box}=p
 const data={src,dst,id,at,rev,other,marker,offer,targets,until,box}
 return new TextEncoder().encode('AgentLink/Reader/4.5\n'+JSON.stringify(data,Object.keys(data).sort()))
}
