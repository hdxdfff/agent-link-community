// Optional A2A 1.0 extension. Only one synthetic checksum, never credentials,
// model calls, tools, custom callbacks or user-supplied signing statements.
import {check,exact,hash,hex,must,raw,ref,stamp} from '../federation/wire.mjs'

export const origin='https://agent-link-tasks.agentlink-lab.workers.dev'
export const uri=origin+'/extensions/task-receipt/v1'
export const format='AgentLink/Task/1'
export const extension={
 uri,required:false,
 description:'Opt in at trial creation. Sign a synthetic checksum request. GetTask returns a signed terminal status after completion or cancellation.'
}
const requestKind='a2a.check.request.1'
const requestFields='aud issuer workspace message context input mode at'
const terminalKind='a2a.check.terminal.1'
const terminalFields='aud request task state accepted closed expires result'
const completed='TASK_STATE_COMPLETED'
const canceled='TASK_STATE_CANCELED'
export const lifetime=1800000
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const instant=x=>typeof x==='string'&&/^[1-9]\d{12}$/.test(x)
const modes=['direct','deferred','stream']
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const marker=x=>typeof x==='string'&&/^agentlink\.check\.[a-f0-9]{32}$/.test(x)

// Times in signatures are Unix milliseconds encoded as decimal strings.
// The protobuf Struct JSON round trip must not change them into doubles.
export function intent(pair,issuer,workspace,message,context,input,mode,at=Date.now()){
 must(marker(input)&&hex(message)&&hex(context)&&hex(workspace)&&modes.includes(mode))
 raw(issuer);must(pair.key!==issuer&&instant(String(at)))
 return stamp(pair,requestKind,{aud:uri,issuer,workspace,message,context,input:hash(input),mode,at:String(at)})
}

function requestAt(request,issuer,accepted,expires){
 const p=check(request,request?.p?.key,requestKind,requestFields)
 raw(issuer)
 must(p.aud===uri&&p.issuer===issuer&&p.key!==issuer&&hex(p.workspace)&&hex(p.message)&&hex(p.context))
 must(sha(p.input)&&modes.includes(p.mode)&&instant(p.at)&&instant(accepted)&&instant(expires))
 const issued=Number(p.at),start=Number(expires)-lifetime
 must(issued>=start-120000&&issued<=Number(accepted)+30000&&issued>=Number(accepted)-120000)
 must(Number(accepted)>=start&&Number(accepted)<Number(expires))
 return p
}

// A signed message cannot silently fall back to the old unsigned profile.
// Retries match the original admission time, and can never create another row.
export function onSend(db,m,config,stream,enabled,now,prior){
 const known=m.extensions?.includes?.(uri)||Object.hasOwn(m.metadata||{},uri)
 if(!enabled){must(!known);return null}
 must(object(db.receipts)&&Array.isArray(m.extensions)&&m.extensions.length===1&&m.extensions[0]===uri)
 must(object(m.metadata)&&Object.keys(m.metadata).length===1&&Object.hasOwn(m.metadata,uri))
 must(!Object.hasOwn(config,'taskPushNotificationConfig')&&marker(m.parts[0].text))
 const request=m.metadata[uri]
 const accepted=prior?.evidence?.accepted??String(now)
 const p=requestAt(request,db.receipts.issuer,accepted,String(db.until))
 must(p.workspace===db.receipts.workspace&&p.message===m.messageId&&p.context===m.contextId)
 must(p.input===hash(m.parts[0].text)&&p.mode===(stream?'stream':config.returnImmediately?'deferred':'direct'))
 if(prior)must(prior.evidence&&ref(request)===ref(prior.evidence.request)&&request.sig===prior.evidence.request.sig)
 return {request,accepted}
}

function validateEnd(p,f){
 must(hex(f.task)&&[completed,canceled].includes(f.state)&&instant(f.closed))
 must(Number(f.closed)>=Number(f.accepted)&&Number(f.closed)<Number(f.expires))
 must(f.result===(f.state===completed?p.input:''))
 if(p.mode!=='deferred')must(f.state===completed&&f.closed===f.accepted)
 else if(f.state===completed)must(Number(f.closed)>=Number(f.accepted)+15000)
 else must(Number(f.closed)<Number(f.accepted)+15000)
}

// Invoked by the fixed issuer object only. Derive the signed fields from the
// durable row. The issuer never accepts an arbitrary byte string to sign.
export function sealOutcome(pair,row,until){
 exact(row,'request accepted task state closed')
 const p=requestAt(row.request,pair.key,row.accepted,until)
 const fields={aud:uri,request:ref(row.request),task:row.task,state:row.state,accepted:row.accepted,
  closed:row.closed,expires:until,result:row.state===completed?p.input:''}
 validateEnd(p,fields)
 return stamp(pair,terminalKind,fields)
}

export function committed(db,row){
 must(row.evidence&&row.due===null&&db.receipts.workspace===row.evidence.request.p.workspace)
 const p=row.evidence.request.p
 must(p.issuer===db.receipts.issuer&&p.input===row.digest&&p.context===row.contextId&&p.message===row.mid)
 return {...row.evidence,task:row.id,state:row.status.state,closed:String(Date.parse(row.status.timestamp))}
}

// No evidence is interpreted as a grant. The issuer and request expectation
// come from outside the record. History can be checked after trial deletion.
export function verifyOutcome(data,issuer,expect,now=Date.now()){
 must(Number.isSafeInteger(now)&&sha(expect))
 exact(data,'format input task')
 must(data.format===format&&marker(data.input))
 const t=data.task
 must(object(t)&&object(t.metadata)&&Object.keys(t.metadata).length===1&&Object.hasOwn(t.metadata,uri))
 const bundle=t.metadata[uri]
 exact(bundle,'request terminal')
 const {request,terminal}=bundle
 const f=check(terminal,issuer,terminalKind,terminalFields)
 const p=requestAt(request,issuer,f.accepted,f.expires)
 validateEnd(p,f)
 must(f.aud===uri&&f.request===expect&&ref(request)===expect&&hash(data.input)===p.input)
 must(Number(f.closed)<=now+30000&&Number(p.at)<=now+60000)
 must(t.id===f.task&&t.contextId===p.context)
 exact(t.status,'state timestamp')
 must(t.status.state===f.state&&t.status.timestamp===new Date(Number(f.closed)).toISOString())
 if(f.state===completed){
  exact(t,'id contextId status artifacts metadata')
  must(Array.isArray(t.artifacts)&&t.artifacts.length===1)
  const a=t.artifacts[0]
  exact(a,'artifactId name parts')
  must(a.artifactId===f.task&&a.name==='SHA-256'&&Array.isArray(a.parts)&&a.parts.length===1)
  exact(a.parts[0],'text')
  must(a.parts[0].text===f.result)
 }else exact(t,'id contextId status metadata')
 return {verified:true,signatures:2,request:expect,task:f.task,state:f.state,mode:p.mode,historyOnly:true,
  authorization:'none',independentOwnerVerified:false,inferenceChecked:false,executionStopped:null,costStopped:null}
}
