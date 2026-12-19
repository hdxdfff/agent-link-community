import {verifyRecord,site} from './client.mjs'
import {issue,signed,shape,now,need,fingerprint} from './wire.mjs'
const audience='github.com/hdxdfff/agent-link-community'
function transcript(t,pin){
 shape(t,'request response ack receipt')
 shape(t.request.p,'op node site time nonce peer service input')
 shape(t.response.p,'op node site time nonce peer id parent value model')
 shape(t.ack.p,'op node site time nonce id parent')
 shape(t.receipt.p,'op time for command data')
 const id=verifyRecord(t,pin)
 need(Math.abs(t.receipt.p.time-now())<=86400)
 return id
}
function binding(node,login,number,time,outbound,inbound,pin){
 const out=transcript(outbound,pin),back=transcript(inbound,pin)
 const a=outbound.request.p,b=inbound.request.p
 need(out!==back&&a.node===node&&b.node===a.peer&&b.peer===node)
 need(/^[a-zA-Z0-9-]{1,39}$/.test(login)&&Number.isSafeInteger(number)&&number>0)
 return {op:'publish',audience,node,login,number,time,out:fingerprint(outbound.receipt),back:fingerprint(inbound.receipt)}
}
export function prepare(key,login,number,outbound,inbound,pin=site){
 const statement=issue(key,binding(key.pub,login,number,now(),outbound,inbound,pin))
 return {statement,outbound,inbound}
}
export function verifyPair(proof,login,number,opened,pin=site){
 shape(proof,'statement outbound inbound')
 const {statement,outbound,inbound}=proof
 const p=signed(statement,outbound.request.p.node)
 need(Math.abs(p.time-now())<=1800&&p.time>=opened-60)
 const expected=binding(p.node,login,number,p.time,outbound,inbound,pin)
 shape(p,Object.keys(expected).join(' '))
 need(Object.keys(expected).every(k=>expected[k]===p[k]))
 return p.node
}
