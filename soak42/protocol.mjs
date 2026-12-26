import {createPublicKey,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {check,exact,hash,must,raw} from '../federation/wire.mjs'
export const hour=3600000, end=168, tolerance=120000
export const base='https://agent-link-connect.agentlink-lab.workers.dev'
export const pin='-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c'
export const marker=(run,i)=>'agent-link/42/week/'+run+'/'+i
export const nonce=(run,i)=>hash(marker(run,i)).slice(0,32)
export function validate(row,run,pins){
 const {i,at,receipt}=row
 exact(receipt,'p key signature')
 const {p,key,signature}=receipt
 exact(p,'op id digest time')
 const fresh=t=>Number.isSafeInteger(t)&&Math.abs(at-1000*t)<=30000
 must(key===pin&&p.op==='checksum'&&p.id===nonce(run,i)&&p.digest===hash(marker(run,i))&&fresh(p.time))
 const k=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:pin},format:'jwk'})
 must(verify(null,Buffer.from('agent-link-connect/2.2\n'+JSON.stringify(p,Object.keys(p).sort())),k,raw(signature,64)))
 for(const [s,b] of [['east','west'],['west','east']]){
  const c=check(row[s],pins[s].relay,'card','node at peer link active until')
  must(c.node===pins[s].node&&c.peer===pins[b].relay&&c.link===pins.link&&c.active===1&&fresh(c.at)&&c.until>c.at)
 }
}
export function assess(report,t,pins){
 const {run,start,rows,next}=report
 must(/^[a-f0-9]{32}$/.test(run)&&Number.isSafeInteger(start)&&start>0&&start<=t+5000)
 must(Array.isArray(rows)&&rows.length<=end+1)
 let valid=0
 for(const [i,row] of rows.entries()){
  const due=start+i*hour
  must(row.i===i&&Number.isSafeInteger(row.at)&&row.at>=due&&row.at<=t+5000)
  if(row.state==='ok'){
   must(row.at-due<=tolerance&&Number.isInteger(row.elapsed)&&row.elapsed>=0&&row.elapsed<=30000)
   validate(row,run,pins)
   valid++
  }else must(['missed','interrupted','failed'].includes(row.state))
 }
 const finish=start+end*hour,complete=valid===end+1&&t>=finish
 const due=start+rows.length*hour
 const broken=valid!==rows.length||(rows.length<=end&&(t>due+tolerance||next!==due))
 return {run,start:new Date(start).toISOString(),finish:new Date(finish).toISOString(),samples:rows.length,valid,
  next:next?new Date(next).toISOString():null,status:broken?'failed':complete?'passed':'running'}
}
