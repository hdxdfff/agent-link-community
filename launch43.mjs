import {randomUUID,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {audit} from './interop43/chain.mjs'
import {base} from './interop43/tasks.mjs'
import {network} from './interop43/metrics.mjs'
import {hash} from './federation/wire.mjs'
const args=process.argv.slice(2)
if(args.length>1||args.length&&!['--live','--network'].includes(args[0]))throw Error('node launch43.mjs [--live|--network]')
const sample=JSON.parse(readFileSync(new URL('./interop43/chain.json',import.meta.url)))
const verified=audit(sample)
console.log('Archived · 历史联调  Llama → Qwen',verified.first,'→',verified.second,'· 已读并撤权')
const get=(path,init={})=>fetch(base+path,{...init,redirect:'error',signal:AbortSignal.timeout(24000)})
if(!args.length)console.log('Offline · 离线核验完成。运行 node launch43.mjs --live 发起一次公网任务。')
else if(args[0]==='--network'){
 const data=await (await get('/v1/network')).json()
 const report=network(data.snapshots)
 assert.deepEqual(report,data.report)
 console.log(JSON.stringify(report,null,2))
}else{
 const card=await (await get('/.well-known/agent-card.json')).json()
 assert(card.supportedInterfaces.some(i=>i.url===base+'/rpc'&&i.protocolBinding==='JSONRPC'&&i.protocolVersion==='1.0'))
 const headers={authorization:'Bearer '+randomBytes(32).toString('hex'),'A2A-Version':'1.0','content-type':'application/json'}
 const call=async(method,params)=>{
  const id=randomUUID()
  const r=await get('/rpc',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id,method,params})})
  assert.equal(r.status,200)
  const answer=await r.json()
  assert(answer.id===id&&answer.jsonrpc==='2.0'&&!answer.error)
  return answer.result
 }
 assert.equal((await get('/v1/trial',{headers,method:'POST'})).status,201)
 try{
  const text='Agent Link 4.3 · '+randomUUID()
  const input={message:{messageId:randomUUID(),role:'ROLE_USER',parts:[{text}]},configuration:{returnImmediately:true}}
  const {task}=await call('SendMessage',input)
  console.log('Public task · 公网任务已接收',task.id)
  assert.equal((await call('SendMessage',input)).task.id,task.id)
  console.log('Retry · 同一消息重投已去重，等待异步结果…')
  let state=task
  for(let i=0;i<10&&state.status.state==='TASK_STATE_SUBMITTED';i++){
   await new Promise(resolve=>setTimeout(resolve,i===0?15000:2000))
   state=await call('GetTask',{id:task.id})
  }
  assert.equal(state.id,task.id)
  assert.equal(state.status.state,'TASK_STATE_COMPLETED')
  assert.equal(state.artifacts[0].parts[0].text,hash(text))
  console.log('Verified · 已核对新的 SHA-256 结果。无推理调用。')
 }finally{
  const response=await get('/v1/trial',{method:'DELETE',headers})
  assert(response.ok&&(await response.json()).closed)
  console.log('Closed · 本次临时空间已关闭。')
 }
}
