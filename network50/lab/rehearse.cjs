// A bounded, non-network rehearsal. Only loopback and an in-process .invalid
// peer are used. No operator credentials or public probes.
const {Miniflare,Response:WorkerResponse,convertV4MiniflareOptions}=require('miniflare')
const {buildSync}=require('esbuild')
const {createHash,sign,verify,createPublicKey,generateKeyPairSync,randomUUID}=require('node:crypto')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const keys=()=>{
 const k=generateKeyPairSync('ed25519')
 return {key:k.privateKey,pub:k.publicKey.export({format:'jwk'}).x}
}
const bytes=values=>Buffer.from(JSON.stringify(values),'utf8')
const signature=(k,v)=>sign(null,bytes(v),k).toString('base64url')
const test=(pub,v,sig)=>assert(verify(null,bytes(v),createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:pub},format:'jwk'}),Buffer.from(sig,'base64url')))
const digest=v=>createHash('sha256').update(bytes(v)).digest('hex')
const request=(r,i,s,t)=>['receipt_probe',r,i,s,t]
const receipt=q=>['receipt',...q.slice(1),digest(q)]
function frame(k,parts,reply=false){
 const [action,runId,requestId,sender,recipient]=parts
 const data={action,runId,requestId,sender,recipient,signature:signature(k,parts)}
 if(reply)data.digest=parts[5]
 const inner={message:{role:reply?'ROLE_AGENT':'ROLE_USER',messageId:(reply?'receipt-':'')+requestId,parts:[{data}]}}
 return {jsonrpc:'2.0',id:requestId,...(reply?{result:inner}:{method:'SendMessage',params:inner})}
}
async function runTrial(redirect){
 const {run,handoffRule,returnGrant}=await import('../probe/protocol.mjs')
 const {auditRecord}=await import('../probe/verify.mjs')
 const source=join(__dirname,'../probe/worker.mjs')
 const script=buildSync({entryPoints:[source],bundle:true,format:'esm',platform:'node',write:false}).outputFiles[0].text
 const external=keys(),operator=keys(),start=Math.floor(Date.now()/1000)-5
 const bindings={START:String(start),END:String(start+1800),URL:'https://lab.invalid/a2a',CONTROL:operator.pub,PEER:external.pub}
 let sent=0,attempts=0,local
 const outboundService=async req=>{
  attempts++
  assert.equal(req.url,bindings.URL)
  assert.equal(req.method,'POST')
  assert.equal(req.headers.get('A2A-Version'),'1.0')
  const body=await req.json()
  const q=request(run,body.id,'agent-link','ipvx')
  const data=body.params.message.parts[0].data
  test(local,q,data.signature)
  assert.equal(data.requestId,body.id)
  assert.equal(data.runId,run)
  assert.equal(data.sender,q[3])
  assert.equal(data.recipient,q[4])
  assert.equal(sent++,0)
  if(redirect)return new WorkerResponse(null,{status:307,headers:{Location:'https://redirect.invalid/a2a'}})
  return WorkerResponse.json(frame(external.key,receipt(q),true))
 }
 const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,script,bindings,compatibilityDate:'2026-12-08',compatibilityFlags:['nodejs_compat'],
  host:'127.0.0.1',port:0,logRequests:false,cf:false,durableObjects:{BOX:{className:'Probe',useSQLite:true}},outboundService
 }))
 try{
  const url=await mf.ready
  assert.equal(url.hostname,'127.0.0.1')
  const status=async()=>await (await fetch(new URL('/status',url),{redirect:'error'})).json()
  const post=(path,data)=>fetch(new URL(path,url),{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8','A2A-Version':'1.0'},body:JSON.stringify(data),redirect:'error',signal:AbortSignal.timeout(15000)})
  const initial=await status()
  local=initial.pub
  assert.equal(initial.active,true)
  const scope={...bindings,local,run}
  const control=path=>post(path,{signature:signature(operator.key,[run,path,local,bindings.PEER,bindings.URL,bindings.START,bindings.END])})
  assert.equal((await control('/send')).status,403)
  const id=randomUUID(),q=request(run,id,'ipvx','agent-link'),first=frame(external.key,q)
  const res=await post('/a2a',first)
  assert.equal(res.status,200)
  const body=await res.json()
  test(local,receipt(q),body.result.message.parts[0].data.signature)
  assert.equal(body.result.message.parts[0].data.digest,digest(q))
  assert.equal((await post('/a2a',first)).status,403)
  const inbound=await (await control('/record')).json()
  assert.equal(auditRecord(inbound,scope).directions,1)
  const reference=handoffRule
  const signal={operator:'ipvx',run,pub:external.pub,action:'receipt_probe',firstRequestId:id,active:true,firstVerified:true,returnReady:true,observedAt:Math.floor(Date.now()/1000)}
  const permit={reference,signal,signature:signature(operator.key,returnGrant(bindings,local,inbound.incoming,reference,signal))}
  assert.equal((await post('/send',{...permit,signal:{...signal,firstVerified:false}})).status,403)
  assert.equal((await post('/send',{...permit,reference:reference+'1'})).status,403)
  assert.equal(sent,0)
  const second=await post('/send',permit)
  if(redirect){
   assert.equal(second.status,502)
   const ended=await status()
   assert.equal(ended.sent,'attempted')
   assert.equal(ended.halt,true)
   assert.equal(ended.active,false)
   assert.equal((await post('/send',permit)).status,403)
   assert.equal(attempts,1)
   assert.equal(sent,1)
   console.log('Loopback Worker rejected HTTP 307 without following or retrying. No verified return was recorded.')
   return
  }
  assert.equal(second.status,200)
  assert.equal((await second.json()).verified,true)
  assert.equal((await post('/send',permit)).status,403)
  assert.equal(sent,1)
  const final=await (await control('/record')).json()
  assert.equal(auditRecord(final,scope).directions,2)
  assert.throws(()=>auditRecord(final))
  assert.equal((await control('/stop')).status,200)
  assert.equal((await status()).active,false)
  console.log('Loopback Worker passed. Two signed directions, one approval. Early send, changed reference, duplicate actions and real-pin substitution rejected. Zero public probes.')
 }finally{await mf.dispose()}
}
runTrial(false).then(()=>runTrial(true)).catch(e=>{console.error(e.name,e.message.slice(0,145),e.stack.split('\n').filter(x=>x.includes('rehearse.cjs'))[0]);process.exitCode=1})
