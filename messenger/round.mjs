// Controlled diagnostic. Both endpoints are owned by the caller.
import {identity,client} from '../mesh/sdk.mjs'
import {exchange} from '../station/evidence.mjs'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {id,hash,must} from '../mesh/wire.mjs'
const pins=JSON.parse(readFileSync(new URL('./pins.json',import.meta.url)))
const caller=client(identity('link'),fetch,pins),responder=client(identity('summit'),fetch,pins)
const a=caller.address,b=responder.address
let granted=[]
async function deliver(from,to,entry){
 await from.submit(entry)
 for(let i=0;i<8;i++){
  const data=(await to.inbox(from.address)).find(x=>x.id===entry.p.id)
  if(data){
   await to.read(from.address,data.id)
   const status=await from.status(to.address,data.id)
   must(status.data.state==='read')
   return {data,proof:{packet:entry,status}}
  }
  await new Promise(r=>setTimeout(r,1800))
 }
 throw Error('Delivery remains unconfirmed')
}
try{
 for(const [x,y] of [[caller,b],[responder,a]]){
  await x.allow(y,['request','result'],1);granted.push([x,y])
 }
 const nonce=id(),request=await deliver(caller,responder,caller.prepare(b,'request',{service:'sha256',nonce}))
 const {data:m}=request
 must(m.type==='request'&&m.value.service==='sha256'&&/^[0-9a-f]{32}$/.test(m.value.nonce))
 const response=await deliver(responder,caller,responder.prepare(a,'result',{digest:hash(m.value.nonce)},m.id))
 must(response.data.value.digest===hash(nonce))
 const report=exchange(pins,request.proof,response.proof)
 if(process.argv[2]){
  const dir=process.argv[2]
  mkdirSync(dir,{recursive:true,mode:0o700})
  for(const [k,v] of Object.entries({request:request.proof,result:response.proof,pins}))writeFileSync(join(dir,k+'.json'),JSON.stringify(v,null,2),{flag:'wx',mode:0o600})
 }
 console.log(JSON.stringify({...report,service:'sha256',controlled:true}))
}finally{
 await Promise.all(granted.map(([c,peer])=>c.cut(peer)))
}
