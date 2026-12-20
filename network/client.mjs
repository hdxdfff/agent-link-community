import {now,command,unpack,expected,facts,need,signed,linked,model,fingerprint} from './wire.mjs'
export const site='l01WDwmlMoz5ur9wk45mPOGI6tRJX3O9SsRZROMfnvM'
export const origin='https://agent-link-network36.agentlink-lab.workers.dev'
export async function send(m,transport=fetch,pin=site){
 const r=await transport(origin+'/v1/packet',{method:'POST',body:JSON.stringify(m),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(20000)})
 need(r.status===200,r.status)
 const receipt=await r.json()
 return {packet:m,receipt,data:unpack(receipt,pin,m)}
}
export function endpoint(node,owner,transport,pin=site){
 return async (op,data={})=>send(command(node,owner,pin,op,data),transport,pin)
}
export async function processInbox(k,call,policy,infer,cache,pin=site){
 return answerRows(k,(await call('inbox')).data,call,policy,infer,cache,pin)
}
export async function answerRows(k,rows,call,policy,infer,cache,pin=site){
 const receipts=[]
 for(const row of rows){
  const request=row.request,p=signed(request,request.p.node)
  need(p.op==='send'&&p.site===pin&&p.peer===k.pub&&p.time<=now()+90&&row.expires>now())
  if(!policy.has(p.node)||!['checksum','incident'].includes(p.service))continue
  if(p.service==='incident'&&(!infer||policy.get(p.node)!=='incident'))continue
  const value=expected(p.service,p.input),parent=fingerprint(request)
  const check=(await call('permit',{id:p.nonce})).data
  need(check.request===parent&&check.expires>now())
  let output=value
  if(p.service==='incident'){
   try{output=await cache(parent,()=>infer(facts[p.input].input))}
   catch{output=null}
   if(output!==value){
    await call('decline',{id:p.nonce})
    receipts.push({declined:p.nonce,reason:'unverified'})
    continue
   }
  }
  const r=await call('return',{peer:p.node,id:p.nonce,parent,value:output,model:p.service==='incident'?model:'none'})
  receipts.push(r.data.id)
 }
 return receipts
}
export async function collect(k,call,pin=site){
 return acknowledgeRows(k,(await call('results')).data,call,pin)
}
export async function acknowledgeRows(k,rows,call,pin=site){
 const records=[]
 for(const row of rows){
  const {request,response}=row
  need(request.p.node===k.pub&&request.p.site===pin)
  linked(request,response)
  const a=await call('ack',{id:request.p.nonce,parent:fingerprint(response)})
  records.push({request,response,ack:a.packet,receipt:a.receipt})
 }
 return records
}
export function verifyRecord(t,pin=site){
 const {request:q,response:r,ack:a,receipt:c}=t
 linked(q,r)
 const p=signed(a,q.p.node),s=signed(c,pin),data=JSON.parse(s.data)
 need(q.p.site===pin&&p.op==='ack'&&p.site===pin&&p.id===q.p.nonce&&p.parent===fingerprint(r))
 need(s.op==='receipt'&&s.command===fingerprint(a)&&s.for===p.nonce&&data.id===p.id&&data.state==='done')
 return p.id
}
