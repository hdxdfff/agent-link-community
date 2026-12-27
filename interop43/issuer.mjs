// One role in the existing namespace. Public trial names are always 64 hex
// characters; no request path, trial credential or query can select this name.
import {keypair,must,raw,exact} from '../federation/wire.mjs'
import {uri,committed,sealOutcome} from './task-proof.mjs'

const name='private-task-receipt-issuer-v1'
const internal='https://issuer.invalid'
const binding=env=>env.TRIAL
const id=env=>binding(env).idFromName(name)
export const isIssuer=(ctx,env)=>ctx.id.equals(id(env))
const endpoint=env=>binding(env).get(id(env))
const reply=(value,code=200)=>Response.json(value,{status:code,headers:{'cache-control':'no-store'}})

export async function issue(ctx,req){
 const url=new URL(req.url)
 const publish=req.method==='GET'&&url.pathname==='/identity'
 const sign=req.method==='POST'&&url.pathname==='/outcome'
 if(url.origin!==internal||url.search||(!publish&&!sign))return reply({},404)
 return ctx.blockConcurrencyWhile(async()=>{
  try{
   let pair=await ctx.storage.get('task-key-v1')
   if(!pair){
    // Losing an established key must not silently re-sign an older task.
    if(!publish)return reply({},503)
    pair=keypair()
    await ctx.storage.put('task-key-v1',pair)
   }
   if(publish)return reply({uri,issuer:pair.key})
   const input=await req.json()
   exact(input,'row until')
   return reply(sealOutcome(pair,input.row,input.until))
  }catch{return reply({},503)}
 })
}

export async function publicIdentity(env){
 const r=await endpoint(env).fetch(internal+'/identity')
 must(r.ok)
 const v=await r.json()
 exact(v,'uri issuer')
 must(v.uri===uri)
 raw(v.issuer)
 return v
}

// Call only after persisting the terminal row. Only the authenticated GetTask
// response is decorated. No side channel in list, push, SSE or another trial.
export async function receipt(env,db,row){
 const body=JSON.stringify({row:committed(db,row),until:String(db.until)})
 const r=await endpoint(env).fetch(internal+'/outcome',{method:'POST',body})
 must(r.ok)
 const terminal=await r.json()
 must(terminal.p?.key===db.receipts.issuer)
 return {request:row.evidence.request,terminal}
}

export function enabled(req){
 const value=req.headers.get('a2a-extensions')||''
 return value.split(',').some(s=>s.trim()===uri)
}
