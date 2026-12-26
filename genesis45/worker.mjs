import {summary} from '../open44/status.mjs'
import ops from '../open44/ops.mjs'
import {ask,check,hex,now,ref,must} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
const json=(v,status)=>Response.json(v,{status,headers:{'cache-control':'no-store'}})
export async function trial(req,env){
 try{
  const url=new URL(req.url)
  must(req.method==='POST'&&req.headers.get('origin')===url.origin&&req.headers.get('content-type')==='application/json',403)
  must(['/trial/open','/trial/confirm'].includes(url.pathname)&&!url.search,404)
  must(/^[1-9]\d{0,3}$/.test(req.headers.get('content-length'))&&Number(req.headers.get('content-length'))<1700,413)
  must((await env.LIMIT.limit({key:'trial-'+req.headers.get('CF-Connecting-IP')})).success,429)
  const input=await req.json(),{q,ack}=input
  const p=ask(q,pins.east.relay,pins.west.relay,pins.link)
  must(p.service==='checksum'&&hex(p.input)&&Math.abs(now()-p.at)<=840&&p.at<=now()+60,403)
  const finish=url.pathname==='/trial/confirm'
  must(Object.keys(input).sort().join(',')===(finish?'ack,q':'q'))
  if(finish){
   const a=check(ack,p.key,'ack','answer reverse')
   must([a.answer,a.reverse].every(s=>/^[a-f0-9]{64}$/.test(s)))
  }
  const path=finish?'/v1/confirm':'/v1/open'
  const r=await env.EAST.fetch(pins.east.url+path,{method:'POST',redirect:'manual',headers:{'content-type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(30000)})
  if(!r.ok)return json({},[400,403,409,422,429].includes(r.status)?r.status:503)
  const t=await r.json()
  must(ref(t.q)===ref(q)&&t.q.sig===q.sig)
  return json(t,200)
 }catch(e){return json({},e.status||400)}
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 if(path==='/v1/network'){
  const r=await ops.fetch(new Request(new URL('/v1/sources',req.url),req),env)
  if(!r.ok)return r
  const data=await r.json(),s=summary(data)
  const latest={}
  if(s.metrics.federation)for(const key of ['east','west'])latest[key]=JSON.parse(data[key].p.data).proof
  return json({...s,version:'4.5.1',latest,samples:s.metrics.week?data.week.rows.map(r=>r.state):[]},200)
 }
 if(path.startsWith('/trial/'))return trial(req,env)
 if(path==='/v1/status'||path==='/v1/sources')return ops.fetch(req,env)
 return env.ASSETS.fetch(req)
}}
