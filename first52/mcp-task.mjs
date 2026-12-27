// Offline, owner-selected AgentLink/Task/1 evidence only. The issuer is
// bundled at build time. No key, path or request is supplied by the assistant.
import trusted from '../beacon/task-issuer.json' with {type:'json'}
import {uri,verifyOutcome} from '../interop43/task-proof.mjs'
import {exact,must,raw} from '../federation/wire.mjs'
import {parseJSON} from './first-link.mjs'
import {readEvidence} from './mcp-closed.mjs'

function read(path,limit=32768){
 const bytes=readEvidence(path,limit,true)
 return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
}
function verify(code,path,time){
 must(typeof code==='string'&&/^[a-f0-9]{64}$/.test(code))
 exact(trusted,'uri issuer')
 must(trusted.uri===uri)
 raw(trusted.issuer)
 const doc=read(path)
 const result=verifyOutcome(doc,trusted.issuer,code,time)
 return {result,request:doc.task.metadata[uri].request.p}
}

function snapshot(outcome,count){
 // An explicit allowlist keeps caller and Task identifiers and challenge
 // strings out of the model context. Neither mode offers an exchange.
 const report=Object.freeze({scope:'a2a-task',state:'verified',outcome,verified:true,
  signatures:count*2,distinctRecords:count,codeMatched:true,historyOnly:true,
  authorization:'none',independentOwnerVerified:false,inferenceChecked:false,
  executionStopped:null,costStopped:null})
 return Object.freeze({check:()=>report})
}

export function taskEvidence(code,path){
 const {result}=verify(code,path,Date.now())
 must(['TASK_STATE_COMPLETED','TASK_STATE_CANCELED'].includes(result.state))
 return snapshot(result.state==='TASK_STATE_COMPLETED'?'completed':'canceled',1)
}

export function taskPairEvidence(codes,complete,cancel){
 const expected=read(codes,512)
 exact(expected,'complete cancel')
 must(expected.complete!==expected.cancel)
 const time=Date.now()
 const a=verify(expected.complete,complete,time)
 const b=verify(expected.cancel,cancel,time)
 must(a.result.state==='TASK_STATE_COMPLETED'&&b.result.state==='TASK_STATE_CANCELED')
 must(a.result.mode==='direct'&&b.result.mode==='deferred')
 for(const k of ['workspace','key','context'])must(a.request[k]===b.request[k])
 for(const k of ['message','input'])must(a.request[k]!==b.request[k])
 must(a.result.task!==b.result.task)
 return snapshot('completed_and_canceled',2)
}
