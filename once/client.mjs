// Run only after explicit agreement. Two outbound HTTPS calls, no listener or dependencies.
import {writeFileSync,existsSync,readFileSync} from 'node:fs'
import {id,now,keypair,ok,seal,ref,sha,offered,verifyAll} from './wire.mjs'
const root='4SM0g36J447gNC4iHPi1voKS7F5NHmMbFdBnxOiNxmM'
const origin='https://agent-link-once35.agentlink-lab.workers.dev'
async function send(path,m){
 const r=await fetch(origin+path,{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify(m),redirect:'error',signal:AbortSignal.timeout(25000)})
 ok(r.status===200)
 return r.json()
}
const [mode,file,expected]=process.argv.slice(2)
if(mode==='verify'){
 console.log(verifyAll(JSON.parse(readFileSync(file)),root,expected))
}else if(mode==='--approved-once'){
 ok(file&&!existsSync(file))
 const k=keypair(),sid=id(),time=now()-2
 const grant=seal(k,{op:'grant',sid,time,until:time+600,from:k.pub,to:root})
 const {cert,ask}=await send('/invite',grant)
 const {relay,a}=offered({grant,cert,ask},root,k.pub)
 ok(a.time<=now()+5&&now()<time+600)
 const answer=seal(k,{op:'answer',from:k.pub,to:relay,sid,time:Math.max(now()-2,a.time),prev:ref(ask),value:sha(a.text)})
 const {ack}=await send('/answer',answer)
 const record={grant,cert,ask,answer,ack}
 const summary=verifyAll(record,root,k.pub)
 writeFileSync(file,JSON.stringify(record,null,2),{flag:'wx',mode:0o600})
 console.log(summary)
}else console.log('Read README.md first. No requests sent.')
