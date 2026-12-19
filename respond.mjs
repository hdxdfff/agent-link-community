// Opt-in only. Fresh in-memory identity. No inbound network port or private key file.
import {createPublicKey,verify} from 'node:crypto'
import {writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {now,must,random,scope,generate,stamp,accept,finish,verifyTranscript,hash,wire} from './pair.mjs'
export const pin='aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE'
export async function respond(send,k=generate(),server=pin){
 const time=now()
 const grant=stamp(k,{op:'consent',scope,id:random(),from:k.pub,to:server,time,until:time+600,limit:1})
 const ask=await send('/v1/pull',grant)
 must(ask.key===server&&ask.p.id===grant.p.id&&ask.p.time<=grant.p.until&&now()<grant.p.until)
 const reverse=accept(k,ask)
 const result=await send('/v1/reply',reverse)
 const ack=finish(k,reverse,result)
 const transcript={ask,reverse,result,ack}
 verifyTranscript(transcript,server,k.pub)
 must(now()<grant.p.until)
 const bound=await send('/v1/receipt',ack)
 const pub=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:server}})
 const p=bound.p
 must(bound.key===server&&p.peer===k.pub&&p.id===grant.p.id&&p.ack===hash(ack.signature)&&p.op==='pull-closed'&&p.mode==='guest'&&Math.abs(p.time-now())<60)
 must(verify(null,wire(p),pub,Buffer.from(bound.signature,'base64url')))
 return {grant,transcript,bound}
}
async function send(path,m){
 const res=await fetch('https://agent-link-pair34.agentlink-lab.workers.dev'+path,{method:'POST',redirect:'error',
  headers:{'content-type':'application/json','user-agent':'AgentLink-Responder/3.5'},body:JSON.stringify(m),signal:AbortSignal.timeout(30000)})
 if(!res.ok)throw Error('HTTP '+res.status)
 return res.json()
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [flag,file]=process.argv.slice(2)
 must(flag==='--one-checksum'&&file&&!existsSync(file))
 const r=await respond(send)
 writeFileSync(file,JSON.stringify(r,null,2),{mode:0o600,flag:'wx'})
 console.log('One synthetic round complete. Exchange',r.grant.p.id,'Public responder key',r.grant.key)
}
