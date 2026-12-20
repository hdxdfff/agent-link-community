// A transferable public identifier. No fetch, directory claim, authorization or private material.
const enc=new TextEncoder()
const lifetime=1800
const now=()=>Math.floor(Date.now()/1000)
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const fail=kind=>{throw Object.assign(Error('Contact check failed'),{kind})}
const need=(ok,kind='invalid')=>{if(!ok)fail(kind)}
function decode(s,length=32){
 need(typeof s==='string'&&s.length===(length===32?43:86)&&/^[A-Za-z0-9_-]+$/.test(s))
 const b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0))
 need(b.length===length&&b64(b)===s)
 return b
}
function parts(address){
 need(typeof address==='string'&&address.length<=100)
 const [v,h,key,box,...extra]=address.split(':')
 need(v==='al38'&&(h==='link'||h==='summit')&&!extra.length&&key!==box)
 decode(key)
 decode(box)
 return {home:h,key,box}
}
export async function cardFingerprint(address){
 parts(address)
 return hex(await crypto.subtle.digest('SHA-256',enc.encode(address)))
}
function canonical(src,key,at,id){
 const p={at,id,key,kind:'contact.card',src,until:at+lifetime,v:1}
 return enc.encode('AgentLink/Mesh/3.8\n'+JSON.stringify(p))
}
export async function createCard(src,signingKey){
 const {home,key,box}=parts(src)
 need(signingKey?.type==='private'&&signingKey.algorithm?.name==='Ed25519')
 const id=hex(crypto.getRandomValues(new Uint8Array(16))),at=now()
 const sig=await crypto.subtle.sign('Ed25519',signingKey,canonical(src,key,at,id))
 const text=['ALC1',home,key,box,at,id,b64(sig)].join('.')
 need((await inspectCard(text)).address===src)
 return text
}
export async function inspectCard(text){
 need(typeof text==='string'&&text.length>0&&text.length<=240&&!/[^A-Za-z0-9_.-]/.test(text))
 const [prefix,home,key,box,stamp,id,sig,...rest]=text.split('.')
 need(!rest.length&&prefix==='ALC1'&&typeof stamp==='string'&&/^[1-9][0-9]{9}$/.test(stamp)&&
  typeof id==='string'&&/^[a-f0-9]{32}$/.test(id))
 const address=['al38',home,key,box].join(':')
 parts(address)
 const issued=Number(stamp),expires=issued+lifetime
 try{
  const k=await crypto.subtle.importKey('raw',decode(key),'Ed25519',false,['verify'])
  need(await crypto.subtle.verify('Ed25519',k,decode(sig,64),canonical(address,key,issued,id)))
 }catch{fail('invalid')}
 const fingerprint=await cardFingerprint(address)
 const t=now()
 need(t>=issued-60&&t<expires,'expired')
 return Object.freeze({address,fingerprint,home,id,issued,expires})
}
export function checkPair(src,dst){
 const a=parts(src),b=parts(dst)
 need(a.home!==b.home&&a.key!==b.key&&a.box!==b.box,'network')
}
export async function confirmCard(src,text,expectedFingerprint){
 const card=await inspectCard(text)
 checkPair(src,card.address)
 need(typeof expectedFingerprint==='string'&&expectedFingerprint===card.fingerprint,'fingerprint')
 return card
}
