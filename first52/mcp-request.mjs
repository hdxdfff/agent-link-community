// Offline summaries for desktop exports. Neither the file nor the model
// supplies the expected code. Start a new binding to change any input.
import {audit,validate} from '../open48/protocol.mjs'
import {exact,hash,must,ref,now} from '../federation/wire.mjs'
import {parseJSON} from './first-link.mjs'
import {readEvidence} from './mcp-closed.mjs'

const format='AgentLink/Stop/1'
const codeFor=(caller,provider,service,job)=>hash(JSON.stringify([format,caller,provider,service,job]))
const time=(m,clock)=>must(m.p.at>0&&m.p.at<=clock+30)
function sealed(text){
 must(text.startsWith('AL49:'))
 const b=Buffer.from(text.slice(5),'base64url')
 // Only check the shape of desktop ciphertext. No key is loaded to open it.
 must(b.length>=49&&b.length<=1448&&'AL49:'+b.toString('base64url')===text)
}
function observation(doc,clock){
 exact(doc,'format intent claim noticed')
 const i=validate(doc.intent,'stop'),c=validate(doc.claim,'claim')
 const n=validate(doc.noticed,'noticed',c.key)
 must(doc.format===format&&i.key!==c.key)
 must(c.job===i.job&&n.job===i.job&&n.claim===ref(doc.claim)&&n.stop===ref(doc.intent))
 const times=[c.at,i.at,n.at]
 must(Math.max(...times)-Math.min(...times)<=86460&&n.at>=Math.max(c.at,i.at)-30)
 const records=[doc.intent,doc.claim,doc.noticed]
 for(const m of records)time(m,clock)
 return {code:codeFor(i.key,c.key,i.service,i.job),records,outcome:'provider_saw_stop'}
}
function response(doc,clock){
 exact(doc,'offer call claim answer confirm')
 const v=audit(doc,ref(doc.offer),doc.offer.p.key,doc.call.p.key)
 must(/^sealed(?:49|50)-[a-z]/.test(doc.offer.p.label))
 const records=[doc.offer,doc.call,doc.claim,doc.answer,doc.confirm]
 for(const m of records)time(m,clock)
 sealed(doc.call.p.text)
 sealed(doc.answer.p.text)
 return {code:codeFor(v.caller,v.provider,v.service,v.job),records,
  outcome:v.decision==='accept'?'caller_accepted':'caller_disputed'}
}
// Internal data for the local readers. Never return this to an MCP client.
export function checkedRequest(filename,clock){
 const bytes=readEvidence(filename,16384,true)
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const doc=parseJSON(text)
 const stopped=Object.hasOwn(doc,'format')
 const entry=stopped?observation(doc,clock):response(doc,clock)
 const caller=(stopped?doc.intent:doc.call).p
 return {code:entry.code,outcome:entry.outcome,ids:entry.records.map(ref),caller:caller.key,
  provider:doc.claim.p.key,service:caller.service,job:doc.claim.p.job,
  limit:stopped?null:doc.offer.p.limit}
}
function inspect(code,filename,clock){
 const entry=checkedRequest(filename,clock)
 must(code===entry.code)
 return entry
}
export function requestEvidence(code,first,second){
 must(typeof code==='string'&&/^[0-9a-f]{64}$/.test(code))
 const clock=now()
 const a=inspect(code,first,clock)
 const b=second===undefined?null:inspect(code,second,clock)
 const same=b&&a.ids.join()===b.ids.join()
 const multiple=Boolean(b&&!same)
 const outcome=!multiple?a.outcome:(a.outcome===b.outcome?'different_records':'conflict')
 // Matching signatures do not settle mutually exclusive signed accounts.
 // No identifiers, paths, encrypted content or supplied strings leave here.
 const report=Object.freeze({scope:'desktop-request',state:multiple?'review_required':'verified',
  verified:!multiple,signaturesVerified:true,signatures:new Set([...a.ids,...(b?.ids??[])]).size,
  codeMatched:true,distinctRecords:multiple?2:1,outcome,historyOnly:true,authorization:'none',
  inferenceChecked:false,executionStopped:null,costStopped:null})
 return Object.freeze({check:()=>report})
}
