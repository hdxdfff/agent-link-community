import {check,stamp,keypair,now,hex,must} from '../mesh/wire.mjs'
export const model='@cf/meta/llama-3.1-8b-instruct-fp8-fast'
export const incident='A client retries with the same message ID after a response timeout. The relay returns its stored acknowledgment. The audit shows only one committed write.'
export class Lab {
 constructor(ctx,e){this.e=e;this.sql=(q,...a)=>ctx.storage.sql.exec(q,...a).toArray()
  this.sql('CREATE TABLE IF NOT EXISTS lab(id TEXT PRIMARY KEY,result TEXT)')
  if(!this.sql("SELECT id FROM lab WHERE id='key'").length)this.sql('INSERT INTO lab VALUES(?,?)','key',JSON.stringify(keypair()))
  this.k=JSON.parse(this.sql("SELECT result FROM lab WHERE id='key'")[0].result)
 }
 async fetch(req){
  try{
   if(req.method==='GET'&&new URL(req.url).pathname==='/card')return Response.json(stamp(this.k,'model',{model,at:now()}))
   must(req.method==='POST'&&new URL(req.url).pathname==='/run'&&Number(req.headers.get('content-length')||999)>0&&Number(req.headers.get('content-length')||999)<900)
   const p=check(await req.json(),this.e.OWNER,'classify','id at')
   must(hex(p.id)&&Math.abs(p.at-now())<=75&&now()<this.e.END)
   const old=this.sql('SELECT result FROM lab WHERE id=?',p.id)[0]
   if(old){must(old.result);return Response.json(JSON.parse(old.result))}
   must(this.sql('SELECT count(*) n FROM lab')[0].n<4)
   this.sql('INSERT INTO lab VALUES(?,NULL)',p.id)
   const out=await this.e.AI.run(model,{messages:[
    {role:'system',content:'You are a delivery analyst. Classify the incident with one of RECEIPT_REUSED, DUPLICATE_WRITE or UNKNOWN. Answer only the single label.'},
    {role:'user',content:incident}],temperature:0,max_tokens:24})
   const label=out.response.trim().replace(/\.$/,'')
   must(['RECEIPT_REUSED','DUPLICATE_WRITE','UNKNOWN'].includes(label))
   const result=stamp(this.k,'finding',{model,id:p.id,at:now(),incident,label})
   this.sql('UPDATE lab SET result=? WHERE id=?',JSON.stringify(result),p.id)
   return Response.json(result)
  }catch{return Response.json({error:'rejected'}, {status:403})}
 }
}
export default {fetch(r,e){return e.LAB.get(e.LAB.idFromName('fixed')).fetch(r)}}
