import {sources,summary} from './status.mjs'
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 if(req.method!=='GET')return json({},405)
 if(!['/','/v1/status','/v1/sources'].includes(path))return json({},404)
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'service'})).success)return json({},429)
 const data={}
 await Promise.all(Object.entries(sources).map(async([name,url])=>{
  try{
   const r=await env[name.toUpperCase()].fetch(url,{redirect:'manual',signal:AbortSignal.timeout(11000)})
   if(!r.ok)return
   const s=await r.text()
   if(s.length<(name==='week'?650000:24000))data[name]=JSON.parse(s)
  }catch{}
 }))
 if(path==='/v1/sources')return json(data)
 return json({...summary(data),verification:'node launch44.mjs status',source:'/v1/sources',
  operators:'https://github.com/hdxdfff/agent-link-community/tree/main/open44'})
}}
