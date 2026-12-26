import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {open} from './open48/node.mjs'
import {audit,request} from './open48/sdk.mjs'
import {must} from './federation/wire.mjs'

export function summary(text){
 const rows=text.trim().split(/\s+/)
 must(rows.length>0&&rows.every(x=>/^\d{1,7}$/.test(x)))
 return String(rows.reduce((a,b)=>a+Number(b),0))
}
async function run([op,file,a,b,c,d]){
 if(op==='directory'||op==='metrics'||op==='community')return request(op)
 if(op==='verify')return audit(JSON.parse(readFileSync(file)),a,b,c)
 must(['identity','publish','once','serve','call','finish','withdraw','cancel'].includes(op))
 must(op==='identity'||existsSync(file))
 const client=open(file)
 switch(op){
  case 'identity':return client.key
  case 'publish':return client.publish('sum-v1',a,{listed:b==='listed',limit:1,ttl:900})
  case 'once':return client.serveOnce(a,b,summary)
  case 'serve':return client.serve(a,b,summary)
  case 'call':summary(c);return client.call(a,b,c)
  case 'finish':{
   const record=await client.finish(a,b,c,(r,text)=>r===summary(text)?'accept':'dispute')
   if(!record)return {waiting:true}
   writeFileSync(d,JSON.stringify(record,null,2),{mode:0o600,flag:'wx'})
   return audit(record,a,b,client.key)
  }
  case 'withdraw':return client.withdraw(a)
  case 'cancel':return client.cancel(a)
 }
}
try{
 const v=await run(process.argv.slice(2))
 console.log(typeof v==='string'?v:JSON.stringify(v,null,2))
}catch(e){console.error('Open Services failed',e.status||e.code||'check inputs and identity');process.exitCode=1}
