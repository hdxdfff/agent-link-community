import {response} from './registry.mjs'
export {Registry} from './registry.mjs'
export {PilotNode,Study} from './study.mjs'
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return response({},429)
 if(req.method==='GET'&&path==='/v1/study')return env.CLOCK.get(env.CLOCK.idFromName('week36')).fetch(req)
 if((req.method==='GET'&&path==='/v1/directory')||(req.method==='POST'&&path==='/v1/packet'&&
   /^application\/json$/.test(req.headers.get('content-type')||'')&&/^[1-9][0-9]{1,3}$/.test(req.headers.get('content-length')||'')&&Number(req.headers.get('content-length'))<=2048)){
  return env.REG.get(env.REG.idFromName('registry')).fetch(req)
 }
 return response({},404)
}}
