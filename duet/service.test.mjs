import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,generateKeyPairSync,verify,createPublicKey} from 'node:crypto'
import {envelope,signingPin,preimage,check,accept,inspectPair,sha256} from './codec.mjs'
import {endpoint,vault,control} from './service.mjs'
const id=()=>randomBytes(16).toString('hex')
const gen=()=>generateKeyPairSync('ed25519').privateKey
function setup(){
 const AL=gen(),AF=gen(),owner=gen()
 const t=Math.floor(Date.now()/1000)
 const c={AL:{id:id(),pin:signingPin(AL)},AF:{id:id(),pin:signingPin(AF)},owner:signingPin(owner),
   start:t-5,end:t+60,active:true,origin:'https://local.invalid'}
 const key={secret:AL.export({type:'pkcs8',format:'der'}).toString('hex'),pk:c.AL.pin}
 const store=new Map([['trial',key]])
 const storage={get:k=>store.get(k),put:(k,v)=>store.set(k,v),delete:k=>store.delete(k)}
 let time=t,q=Promise.resolve(),hits=0
 const Worker=vault(c,()=>time)
 const stub=new Worker({storage,blockConcurrencyWhile:f=>(q=q.then(f))})
 const env={TRIAL:{idFromName:n=>n,get:k=>({fetch:(url,init)=>{hits++;return stub.fetch(new Request(url,init))}})}}
 const post=(body,path='/v1/check',type='text/plain')=>endpoint(c).fetch(new Request(c.origin+path,
   {method:'POST',body,headers:{'content-type':type}}),env)
 const auth=(op,k=owner,at=t)=>post(control(c,k,op,at,id()),'/owner')
 return {AL,AF,c,t,post,auth,req:envelope(AF,'AF',c.AF.id),move:n=>time=n,store,hits:()=>hits}
}
test('equal response after each verified retry in two directions',async()=>{
 const {AF,AL,c,auth,post,req,t}=setup()
 const original=Buffer.from(await (await auth('out')).arrayBuffer())
 assert.equal((await auth('out')).status,409)
 const one=accept(c,'AF',AF,original,null,t),two=accept(c,'AF',AF,original,one,t)
 assert.equal(one.runs,1)
 assert.equal(two.calls,2)
 assert.equal(two.runs,1)
 assert.equal(inspectPair(c,'AL',original,Buffer.from(one.body),Buffer.from(two.body)).resultHash,one.resultHash)
 const [a,b]=await Promise.all([post(req),post(req)])
 const left=Buffer.from(await a.arrayBuffer()),right=Buffer.from(await b.arrayBuffer())
 const inspected=inspectPair(c,'AF',req,left,right)
 assert.equal((await post(req)).status,429)
 const {report,sig}=await (await auth('status')).json()
 assert.equal(report.resultHash,inspected.resultHash)
 assert.deepEqual([report.runs,report.calls,report.out],[1,2,sha256(original)])
 assert.ok(verify(null,Buffer.from('AL-Trial-Log-1\n'+JSON.stringify(report)),createPublicKey(AL),Buffer.from(sig,'hex')))
})
test('reject any byte change, including high-bit, alternate LF or key',async()=>{
 const {req,c,post,AF,AL,hits}=setup()
 for(let i=0;i<req.length;i++){
  const b=Buffer.from(req);b[i]^=128
  assert.throws(()=>check(b,c.AF.pin,'AF',c.AF.id))
 }
 for(const b of [Buffer.concat([req,Buffer.from('\n')]),req.toString().replaceAll('\n','\r\n'),
   req.toString().replace('af-to-al-01','al-to-af-01'),envelope(AF,'AF',id()),envelope(AF,'AL',c.AF.id),
   envelope(AF,'AF',c.AF.id,true),envelope(AL,'AF',c.AF.id),Buffer.alloc(514)]){
  assert.ok((await post(b)).status>=400)
 }
 assert.equal((await post(req,'/v1/check','application/json')).status,415)
 assert.equal((await post(req,'/v1/check?x=1')).status,404)
 assert.equal(hits(),0)
 assert.equal((await post(req)).status,200)
 assert.equal((await post(envelope(gen(),'AF',c.AF.id))).status,403)
 assert.equal((await post(req)).status,200)
})
test('operator controls, end-exclusive time and durable stop',async()=>{
 const {AF,t,c,req,move,post,auth,hits,store}=setup()
 assert.equal((await auth('out',AF)).status,403)
 assert.equal((await auth('stop',undefined,t-250)).status,403)
 c.active=false
 assert.equal((await post(req)).status,403)
 assert.equal((await auth('out')).status,403)
 assert.equal(hits(),0)
 c.active=true
 move(c.start-1)
 assert.equal((await post(req)).status,410)
 move(c.end-1)
 assert.equal((await post(req)).status,200)
 move(c.end)
 assert.equal((await post(req)).status,410)
 move(t)
 assert.equal((await auth('stop')).status,200)
 assert.ok(!store.has('trial'))
 assert.equal((await post(req)).status,410)
 assert.equal((await auth('out')).status,410)
})
test('reply binds exact request ID, direction, independent key and SHA-256',()=>{
 const {AL,AF,req,c,t}=setup()
 const result=envelope(AL,'AF',c.AF.id,true)
 assert.ok(preimage('AF',c.AF.id,true).toString().endsWith(sha256('af-to-al-01')+'\n'))
 for(const x of [envelope(AF,'AF',c.AF.id,true),req,envelope(AL,'AF',id(),true),envelope(AL,'AL',c.AF.id,true)])
  assert.throws(()=>inspectPair(c,'AF',req,result,x))
 assert.throws(()=>accept(c,'AL',AF,req,null,t))
 assert.throws(()=>accept(c,'AL',AL,req,null,c.end))
 assert.throws(()=>accept({...c,AL:c.AF},'AL',AL,req,null,t))
})
