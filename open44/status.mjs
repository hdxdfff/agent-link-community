import {network} from '../interop43/metrics.mjs'
import {aggregate} from '../mesh/stats.mjs'
import peers from '../mesh/peers.json' with {type:'json'}
import chat from '../messenger/pins.json' with {type:'json'}
import station from '../station/trial-pins.json' with {type:'json'}
import pins from '../federation/pins.json' with {type:'json'}
import {must,now} from '../federation/wire.mjs'
import {assess,validate,hour,tolerance,end} from '../soak42/protocol.mjs'
import first from '../soak42/first.json' with {type:'json'}

const api='https://agent-link-open.agentlink-lab.workers.dev'
const task='https://agent-link-tasks.agentlink-lab.workers.dev'
const week='https://agent-link-42-week.agentlink-lab.workers.dev/v1/study'
const groups={mesh:peers,messenger:chat,station}
export const sources=Object.fromEntries(Object.entries({...peers,...chat,...station,east:pins.east,west:pins.west})
 .map(([k,v])=>[k,v.url+'/v1/stats']))
sources.tasks=task+'/.well-known/agent-card.json'
sources.week=week
function messages(samples,group){
 const m=aggregate(samples,group)
 must(m.missing.length===0)
 for(const n of m.nodes){
  const r=JSON.parse(samples[n.name].p.body)
  for(const f of ['lab','results','unreviewed','senders','total'])must(Number.isSafeInteger(r[f])&&r[f]>=0&&r[f]<=r.total)
  must(r.unreviewed<=r.senders&&r.unreviewed<=r.total-r.lab&&Number.isSafeInteger(n.at))
  must(r.results<=m.edges.filter(e=>e.from===n.name).reduce((s,x)=>s+x.read,0))
 }
 return {sources:m.nodes.map(n=>[n.name,n.at]),sent:m.total,read:m.read,stopped:m.stopped,pending:m.pending,
  resultsRead:m.results,taggedTestMessages:m.lab,unclassifiedSenderKeys:m.unknown}
}
export function study(report,full=false){
 const {run,start,rows,next}=report,t=Date.now()
 must(run===first.run&&start===first.start&&rows.length>0&&rows.length<=end+1)
 if(full)return assess(report,t,pins)
 const last=rows.at(-1)
 const ok=rows.every((r,i)=>r.i===i&&r.state==='ok'&&r.at>=start+i*hour&&r.at<=Math.min(t+5000,start+i*hour+tolerance))
 const due=start+rows.length*hour
 const onTime=rows.length===end+1||next===due&&t<=due+tolerance
 must(last.state==='ok')
 validate(last,run,pins)
 return {run,reportedSamples:rows.length,lastVerifiedSlot:last.i,next,
  status:ok&&onTime?(rows.length===end+1?'audit-required':'running'):'interrupted',verification:'latest slot only'}
}
export function summary(s,full=false){
 const missing=[]
 const section=(name,fn)=>{try{return fn()}catch{missing.push(name);return null}}
 const metrics={}
 for(const [key,g] of Object.entries(groups))metrics[key]=section(key,()=>messages(s,g))
 metrics.federation=section('federation',()=>network(s))
 metrics.a2a=section('a2a',()=>{
  const a=s.tasks.supportedInterfaces
  for(const [type,path] of [['JSONRPC','/rpc'],['HTTP+JSON','/rest']])
   must(a.some(x=>x.protocolBinding===type&&x.protocolVersion==='1.0'&&x.url===task+path))
  return {discovery:'available',bindings:['JSONRPC','HTTP+JSON'],executions:null}
 })
 metrics.week=section('week',()=>study(s.week,full))
 return {version:'4.4.1',at:now(),coverage:missing.length?'partial':'complete',missing,
  scope:'11 pinned service locations. Rolling 24h by origin for messages and federation. Includes controlled traffic. No unique user estimate.',
  independentlyVerifiedOperators:null,metrics}
}
export async function live(){
 const r=await fetch(api+'/v1/sources',{redirect:'error',signal:AbortSignal.timeout(30000)})
 must(r.ok,r.status)
 const s=await r.text()
 must(s.length<1000000)
 const result=summary(JSON.parse(s),true)
 if(result.missing.length||result.metrics.week.status==='failed')process.exitCode=1
 return result
}
