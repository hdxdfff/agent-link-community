import {aggregate} from './stats.mjs'
import {render} from './view.mjs'
import {controls} from './controls.mjs'
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 const response=(text,type,status=200)=>new Response(text,{status,headers:{'content-type':type+'; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none';style-src 'unsafe-inline';script-src 'self';frame-ancestors 'none';base-uri 'none';form-action 'none'",'x-content-type-options':'nosniff','referrer-policy':'no-referrer'}})
 if(req.method!=='GET')return response('GET only','text/plain',405)
 if(path==='/controls.js')return response(controls,'text/javascript')
 if(!['/','/v1/snapshot'].includes(path))return response('Not found','text/plain',404)
 const snaps={}
 await Promise.all(Object.entries(env.PINS).map(async([name,pin])=>{
  try{
   const r=await env[name.toUpperCase()].fetch(pin.url+'/v1/stats',{signal:AbortSignal.timeout(6500)})
   if(r.ok)snaps[name]=await r.json()
  }catch{}
 }))
 const d=aggregate(snaps,env.PINS)
 for(const n of d.missing)delete snaps[n]
 return path==='/'?response(render(d,snaps),'text/html'):response(JSON.stringify(snaps),'application/json',d.nodes.length?200:503)
}}
