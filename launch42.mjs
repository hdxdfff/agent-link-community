// Public, no accounts, no installed dependencies. Only --live makes requests.
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {evidence} from './federation/agreement-proof.mjs'
import {check,must} from './federation/wire.mjs'
import {beacon} from './check.mjs'
import {base} from './soak42/protocol.mjs'
import {model,inspect} from './resident/protocol.mjs'
const read=f=>JSON.parse(fs.readFileSync(new URL(f,import.meta.url)))
const expected='b6ef3e49d641a3425a381a2a441e4fa6b96bc31d1d77d7b11a903f320b23152c'
const {agreement,stats,stopped,answers}=read('federation/round42.json')
const r=evidence(agreement,expected,stats.left,stats.right)
for(const side of ['left','right']){
 const site=agreement.plan[side]
 const c=check(stopped[side],site.relay,'card','node at peer link active until')
 must(c.active===0&&c.node===site.node&&c.at>=stats[side].p.at)
}
console.log('1/2  Two operator approvals, 2 directions, signed pause cards · 同一方控制，双向联邦与停用回执通过',r.service)
const pins=read('messenger/pins.json')
const [a,b]=answers
must(a.job.p.src===b.job.p.dst&&a.job.p.dst===b.job.p.src)
for(const x of answers)must(inspect(x,pins,x.job.p.ticket).engine===model)
console.log('2/2  Two archived model jobs · 已验签两份历史模型结果',a.answer.p.output,b.answer.p.output)
const args=process.argv.slice(2)
if(args.length===0)console.log('Offline. Run node launch42.mjs --live for one fresh public checksum. 离线完成。')
else if(args.length===1&&args[0]==='--live'){
 const get=async(url,init={})=>{
  const res=await fetch(base+url,{redirect:'error',signal:AbortSignal.timeout(18000),...init})
  must(res.ok,res.status)
  return res
 }
 const card=await (await get('/.well-known/agent-card.json')).json()
 must(card.capabilities.streaming&&card.supportedInterfaces.some(i=>i.protocolVersion==='1.0'&&i.protocolBinding==='JSONRPC'&&i.url===base+'/a2a'))
 const messageId=randomUUID(),text='Agent Link · '+randomUUID(),contextId=randomUUID()
 const post=(method,params,id)=>get('/a2a',{method:'POST',
  headers:{'content-type':'application/json','a2a-version':'1.0',accept:'text/event-stream, application/json'},
  body:JSON.stringify({jsonrpc:'2.0',method,id,params})})
 const id=randomUUID()
 const s=await post('SendStreamingMessage',{message:{messageId,contextId,role:'ROLE_USER',parts:[{text}]}},id)
 must(s.headers.get('content-type')?.startsWith('text/event-stream'))
 const frame=(await s.text()).replaceAll('\r\n','\n')
 must(frame.length<12000&&/^data: [^\n]+\n\n$/.test(frame))
 const rpc=JSON.parse(frame.slice(6))
 must(rpc.jsonrpc==='2.0'&&rpc.id===id&&!rpc.error&&!rpc.result.task)
 const msg=rpc.result.message
 must(msg.role==='ROLE_AGENT'&&msg.contextId===contextId&&msg.parts.length===1)
 const receipt=JSON.parse(msg.parts[0].text)
 beacon(receipt,messageId,text,true)
 const list=await (await post('ListTasks',{contextId,pageSize:5},0)).json()
 must(list.jsonrpc==='2.0'&&list.id===0&&!list.error&&Array.isArray(list.result.tasks)&&!list.result.tasks.length&&
  list.result.nextPageToken===''&&list.result.pageSize===5&&list.result.totalSize===0)
 console.log('LIVE  A2A 1.0 SSE · 流式签名验证成功，任务列表为空，未触发推理。')
 console.log(JSON.stringify({marker:text,inputId:messageId,receipt}))
}else throw Error('node launch42.mjs [--live]')
