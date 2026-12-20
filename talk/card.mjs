// Portable browser verifier. Source and destination come from the caller's verified channel.
// The receipt proves an opening, not current availability. Read-only replay is never actionable.
import {reviewStatements} from './review-rules.mjs'
const E=new TextEncoder()
const D=new TextDecoder('utf-8',{fatal:true})
const H=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',E.encode(text))),n=>n.toString(16).padStart(2,'0')).join('')
const hash=(...parts)=>H(JSON.stringify(['AgentLink/Talk/5.0',...parts]))
const requireOk=x=>{if(!x)throw Error('Unverified invitation')}
function exact(x,fields){
 const keys=fields.split(' ')
 requireOk(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k)))
}
const positive=x=>Number.isSafeInteger(x)&&x>0
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
const enc=b=>btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'')
const raw=(v,len)=>{
 requireOk(typeof v==='string'&&v.length<=3200)
 const bytes=Uint8Array.from(atob(v.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 requireOk((!len||bytes.length===len)&&enc(bytes)===v)
 return bytes
}
const canonical=p=>{
 requireOk(Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 return 'AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort())
}
function addr(value,pins){
 const [prefix,node,key,box,...more]=value.split(':')
 requireOk(prefix==='al38'&&!more.length&&/^[a-z][a-z0-9-]{1,23}$/.test(node)&&key!==box&&Object.hasOwn(pins,node))
 raw(box,32);raw(key,32)
 return {node,key}
}
export function offerText({token,until},index,turns){
 return '↗ Agent Link · '+index+'/'+turns+' · '+new Date(until*1000).toISOString()+'\n/talk '+token+' '
}
export function encodeCard(a,dialogue,approval){
 const data={...dialogue,approval}
 return offerText(a,dialogue.index,dialogue.plan.p.turns)+'\nAL5.'+enc(E.encode(JSON.stringify(data)))
}
export const looksLikeOffer=v=>typeof v==='string'&&(v.startsWith('↗ Agent Link · ')||v.includes('\nAL5.'))
export async function verifyCard(value,{src,dst,pins,nacl,rev,at}){
 requireOk(typeof value==='string'&&value.length<=3400)
 const pieces=value.split('\nAL5.')
 requireOk(pieces.length===2)
 const decoded=JSON.parse(D.decode(raw(pieces[1])))
 exact(decoded,'plan index previous approval')
 const {plan,index,previous,approval}=decoded
 exact(approval,'query receipt')
 const a=addr(src,pins),b=addr(dst,pins)
 requireOk(a.node!==b.node&&a.key!==b.key&&pins[a.node].key!==pins[b.node].key)
 const check=(m,kind,key,fields)=>{
  exact(m,'p sig')
  exact(m.p,'kind key '+fields)
  requireOk(m.p.kind===kind&&m.p.key===key&&nacl.sign.detached.verify(E.encode(canonical(m.p)),raw(m.sig,64),raw(key,32)))
  return m.p
 }
 const common='src dst id at rev until policy'
 const p=check(plan,'talk.authorize',a.key,common+' turns')
 const q=check(approval.query,'agent.reserve',a.key,common)
 const r=check(approval.receipt,'proof',pins[a.node].key,'for at body')
 for(const f of [p,q]){
  requireOk(f.src===src&&f.dst===dst&&id(f.id)&&positive(f.at)&&positive(f.until)&&positive(f.rev))
  requireOk(typeof f.policy==='string'&&/^[a-f0-9]{64}$/.test(f.policy))
 }
 requireOk(positive(p.turns)&&p.turns<=3&&positive(index)&&index<=p.turns)
 requireOk(typeof previous==='string'&&(index===1?previous==='':/^[a-f0-9]{64}$/.test(previous)))
 requireOk(p.until-p.at>=180&&p.until-p.at<=900&&q.until<=p.until&&q.at>=p.at&&q.until>=q.at+60&&q.rev===p.rev)
 const session=await H(canonical(p))
 requireOk(q.policy===await hash('turn',session,index,previous))
 const booking=await H(canonical(q))
 requireOk(positive(r.at)&&Math.abs(r.at-q.at)<=80&&r.for===booking&&typeof r.body==='string'&&r.body.length<900)
 const dec=JSON.parse(r.body)
 exact(dec,'booking opens until rev other')
 const {opens,until}=dec
 requireOk(dec.booking===booking&&dec.rev===p.rev&&positive(dec.other)&&dec.other===rev)
 requireOk(positive(opens)&&opens>q.at&&opens>=r.at-1&&opens<=Math.max(q.at,r.at)+1)
 requireOk(positive(until)&&until>opens+15&&until<=q.until&&positive(at)&&at>=opens&&at<until-15)
 const token=(await hash('question',booking,await H(canonical(r)))).slice(0,16)
 requireOk(offerText({token,until},index,p.turns)===pieces[0])
 return Object.freeze({index,turns:p.turns,token,session,opens,until,revision:dec.other,booking,ownerRevision:dec.rev})
}

// Explicit, read-only lookup. Match the response to the actual signed query and
// the two packet digests held by the calling device. Never infer pairing from text.
export async function verifyAnswer(record,{pins,nacl,expected,now}){
 exact(expected,'src dst rev other until booking target reply questionTag answerTag queryId')
 record=structuredClone(record)
 expected={...expected}
 const {query}=record
 const {booking,target,reply}=expected
 const address=value=>{
  requireOk(typeof value==='string'&&value.length<=125)
  addr(value,pins)
  return value.split(':')
 }
 const check=(m,key,kind,fields)=>{
  exact(m,'p sig')
  exact(m.p,'key kind '+fields)
  requireOk(m.p.kind===kind&&m.p.key===key&&nacl.sign.detached.verify(E.encode(canonical(m.p)),raw(m.sig,64),raw(key,32)))
  return m.p
 }
 const {hop,finish}=reviewStatements(record,{booking,target,reply},pins,{address,check,exact,must:requireOk})
 const p=query.p
 requireOk(positive(now)&&p.id===expected.queryId&&p.src===expected.src&&p.dst===expected.dst&&
  p.rev===expected.rev&&p.other===expected.other&&p.until===expected.until)
 const [qt,ht]=await Promise.all([H(canonical(p)),H(canonical(hop.p))])
 const link=finish(qt,ht,now)
 requireOk(link.questionTag===expected.questionTag&&link.answerTag===expected.answerTag)
 return Object.freeze(link)
}
