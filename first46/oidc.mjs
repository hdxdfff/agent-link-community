import {hash,must,now} from '../federation/wire.mjs'
import {publicRun} from './freshness.mjs'
const root='https://token.actions.githubusercontent.com'
export const audience=body=>'https://agent-link-first.agentlink-lab.workers.dev/sync/'+hash(body)
const repo='hdxdfff/agent-link-community'
export function claims(p,body,t=now()){
 must(p.iss===root&&p.aud===audience(body)&&p.repository===repo&&String(p.repository_id)==='1503274249'&&String(p.repository_owner_id)==='99325681',403)
 must(p.ref==='refs/heads/main'&&p.workflow_ref===repo+'/.github/workflows/directory46.yml@refs/heads/main',403)
 must(['issues','schedule','workflow_dispatch'].includes(p.event_name),403)
 must([p.iat,p.exp,p.nbf].every(Number.isSafeInteger)&&p.nbf<=t+20&&p.iat>=t-360&&p.iat<=t+20&&p.exp>t,403)
}
export async function authenticate(token,body){
 must(token?.length<14000&&token.startsWith('Bearer '),403)
 const parts=token.slice(7).split('.')
 must(parts.length===3&&parts.every(k=>/^[A-Za-z0-9_-]+$/.test(k)),403)
 const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0))
 const json=s=>JSON.parse(new TextDecoder().decode(decode(s)))
 const h=json(parts[0]),p=json(parts[1])
 must(h.alg==='RS256'&&typeof h.kid==='string'&&!h.crit,403)
 claims(p,body)
 const r=await fetch(root+'/.well-known/jwks',{redirect:'manual',signal:AbortSignal.timeout(8000)})
 must(r.ok,503)
 const keys=(await r.json()).keys.filter(k=>k.kty==='RSA'&&k.kid===h.kid&&k.use==='sig')
 must(keys.length===1,403)
 const key=await crypto.subtle.importKey('jwk',keys[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify'])
 must(await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])),403)
 claims(p,body)
 return publicRun(p)
}
