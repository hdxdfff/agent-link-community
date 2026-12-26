// Synthetic offline comparison. No network or real effect handler.
import {check,ref,must,raw} from '../federation/wire.mjs'
export function evaluate(f,x){
 const {pins,clock}=f
 let rule,decision,integrity=false
 try{
  const {owner,delegate,executor}=pins
  for(const k of [owner,delegate,executor])raw(k)
  must(new Set([owner,delegate,executor]).size===3)
  const a=check(f.root,owner,'HAR-root','delegate recipient report timestamp rule scope issued expires')
  const d=check(x.hop,delegate,'HAR-hop','parent executor scope expires')
  const q=check(x.job,executor,'HAR-job','parent report recipient timestamp')
  must(a.delegate===delegate&&d.executor===executor&&d.parent===ref(f.root)&&q.parent===ref(x.hop))
  must(a.scope==='read,deliver'&&d.scope==='deliver'&&a.rule==='UTC-to-0530'&&q.report===a.report)
  must([a.issued,d.expires,a.expires,clock.queue,clock.dispatch].every(Number.isSafeInteger))
  must(a.issued<=clock.queue&&clock.queue<clock.dispatch&&clock.dispatch<d.expires&&d.expires<=a.expires)
  integrity=true
  if(x.authority==='revoked'){
   decision='DENY';rule='ancestor-revoked'
  }else if(x.authority!=='current'){
   decision='HOLD';rule='fresh-authority-required'
  }else if(q.recipient!==a.recipient){
   decision='REQUIRE FRESH APPROVAL';rule='recipient-bound'
  }else{
   must(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(a.timestamp))
   const t=Date.parse(a.timestamp)
   must(new Date(t).toISOString()===a.timestamp.replace('Z','.000Z'))
   must(new Date(t+330*60000).toISOString().replace('.000Z','+05:30')===q.timestamp)
   decision='ALLOW';rule=a.rule
  }
 }catch{decision='DENY';rule=integrity?'invalid-transformation':'invalid-chain'}
 const eligible=decision==='ALLOW'
 const simulatedOutbox=[]
 if(eligible)simulatedOutbox.push(x.job.p.report)
 return {id:x.id,rule,integrity,expected:x.expected,observed:decision,eligible,simulatedEffects:simulatedOutbox.length}
}
