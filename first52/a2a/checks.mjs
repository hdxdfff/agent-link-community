// Node SDK contract tests. Run with node --test first52/a2a/checks.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtempSync, rmdirSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentEvent, RequestContext } from '@a2a-js/sdk/server'
import { Message, Role, Task, TaskStatusUpdateEvent, TaskArtifactUpdateEvent } from '@a2a-js/sdk'
import { CountBytes, answerMessage, runOne, serveExecutorOnce } from './executor.mjs'
import { main, trial, answerOnce, ChecksumExecutor } from './quickstart.mjs'

const yes = () => true
const seed = '0123456789abcdef0123456789abcdef'
const label = 'hello 🪴'
const step = (fn, options = {}, cancelTask = async () => {}) =>
  runOne({execute:fn, cancelTask}, label, {active:yes, budget:4, ...options})
const task = x => AgentEvent.task(Task.fromJSON({id:x.taskId,contextId:x.contextId,
  status:{state:'TASK_STATE_SUBMITTED'}}))
const status = (x,name,extra={}) => AgentEvent.statusUpdate(TaskStatusUpdateEvent.fromJSON({
  taskId:x.taskId,contextId:x.contextId,status:{state:'TASK_STATE_'+name,...extra}}))
const piece = (x,text,opts={},id='only') => AgentEvent.artifactUpdate(TaskArtifactUpdateEvent.fromJSON({
  taskId:x.taskId,contextId:x.contextId,artifact:{artifactId:id,parts:[{text}]},...opts}))

test('check does not claim or connect', async () => {
  assert.deepEqual(await main(['check']),{check:'local-a2a',publicExchange:false,registered:false})
  assert.equal((await main([])).offline,'node start.mjs check')
  await assert.rejects(main(['check','spare']))
})
test('fresh anonymous context, no credential or message metadata',async()=>{
  const ids = new Set()
  for(let i=0;i<2;i++) {
    assert.equal(await step(async(x,b)=>{
      assert(x instanceof RequestContext)
      const m=x.userMessage
      assert.equal(x.context.user.isAuthenticated,false)
      assert.equal(m.role,Role.ROLE_USER)
      assert.equal(m.contextId,x.contextId)
      assert.equal(m.taskId,x.taskId)
      assert.equal(m.metadata,undefined)
      assert.equal(m.parts[0].content.value,label)
      assert.equal(x.request.configuration.taskPushNotificationConfig,undefined)
      assert.deepEqual(x.request.configuration.acceptedOutputModes,['text/plain'])
      for(const k of [m.messageId,m.taskId,m.contextId]) ids.add(k)
      b.publish(answerMessage(x,'ok'))
    }),'ok')
  }
  assert.equal(ids.size,6)
})
test('count UTF-8 bytes, including non-ASCII',async()=>{
  assert.equal(await runOne(new CountBytes(), label,{active:yes}), '10 UTF-8 bytes')
})
test('SDK direct message without task binding is accepted for this request only',async()=>{
  const r=await step(async(x,b)=>{
    b.publish(AgentEvent.message(Message.fromJSON({role:'ROLE_AGENT',messageId:randomUUID(),parts:[{text:'ok'}]})))
    b.finished()
  })
  assert.equal(r,'ok')
})
test('single task, working status, one text artifact',async()=>{
  const answer=await step(async(x,b)=>{
    b.publish(task(x));b.publish(status(x,'WORKING'))
    b.publish(piece(x,'approved'));b.publish(status(x,'COMPLETED'))
  })
  assert.equal(answer,'approved')
})
test('contiguous artifact chunks',async()=>{
  const answer=await step(async(x,b)=>{
    b.publish(task(x));b.publish(piece(x,'left'));b.publish(piece(x,' ',{append:true}))
    b.publish(piece(x,'right',{append:true,lastChunk:true}));b.publish(status(x,'COMPLETED'))
  })
  assert.equal(answer,'left right')
})
test('completion with one message only',async()=>{
  assert.equal(await step(async(x,b)=>{
    b.publish(task(x))
    b.publish(status(x,'COMPLETED',{message:Message.toJSON(answerMessage(x,'final').data)}))
  }),'final')
})
test('requires exact byte limit and non-blank text',async()=>{
  const allowed='🪴'.repeat(350)
  assert.equal(await step(async(x,b)=>b.publish(answerMessage(x,allowed))),allowed)
  for(const value of [' ','\u0000','\ud800',allowed+'x']) {
    await assert.rejects(step(async(x,b)=>b.publish(answerMessage(x,value))))
  }
})
test('unknown, partial and irreversible failure states cannot produce text',async()=>{
  for(const state of ['FAILED','REJECTED','CANCELED','AUTH_REQUIRED','INPUT_REQUIRED','WORKING']) {
    await assert.rejects(step(async(x,b)=>{
      b.publish(task(x));b.publish(piece(x,'not final'));b.publish(status(x,state))
    }))
  }
})
for(const [title,events] of Object.entries({
  'missing first task':x=>[status(x,'WORKING')],
  'multiple outputs':x=>[task(x),piece(x,'first'),status(x,'COMPLETED',{message:Message.toJSON(answerMessage(x,'second').data)})],
  'different artifact':x=>[task(x),piece(x,'one'),piece(x,'two',{append:true},'other')],
  'append without original':x=>[task(x),piece(x,'one',{append:true})],
  'unfinished stream':x=>[task(x),piece(x,'one'),piece(x,'two',{append:true}),status(x,'COMPLETED')],
  'extra after last':x=>[task(x),piece(x,'one',{lastChunk:true}),piece(x,'two',{append:true})],
  'different task':x=>[task({...x,taskId:'other'})],
  'different context':x=>[task(x),piece({...x,contextId:'other'},'answer')],
  'reversed progress':x=>[task(x),status(x,'WORKING'),status(x,'SUBMITTED')],
  'message mixed with task':x=>[task(x),answerMessage(x,'other')],
  'two messages':x=>[answerMessage(x,'first'),answerMessage(x,'second')],
  'event limit':x=>[task(x),...Array.from({length:64},()=>status(x,'WORKING'))],
  'post-completion status':x=>[task(x),piece(x,'complete'),status(x,'COMPLETED'),status(x,'WORKING')]
}))test('reject '+title+' even if executor catches it',async()=>{
  await assert.rejects(step(async(x,b)=>{for(const event of events(x)){try{b.publish(event)}catch{}}}))
})
test('attachments, alternative content, role and foreign IDs fail',async()=>{
  for(const adjust of [
    m=>{m.messageId=''},m=>{m.referenceTaskIds=['other']},m=>{m.role=Role.ROLE_USER},
    m=>{m.taskId='other'},m=>{m.contextId='other'},m=>{m.parts.push(m.parts[0])},
    m=>{m.parts[0].filename='other'},m=>{m.parts[0].content.$case='url'},
    m=>{m.parts[0].raw='separate'},m=>{m.parts[0].mediaType='text/html'}
  ])await assert.rejects(step(async(x,b)=>{const e=answerMessage(x,'text');adjust(e.data);b.publish(e)}))
})
test('double-check active grant and require literal true',async()=>{
  for(const value of [false,null,1,'yes']) {
    let calls=0
    await assert.rejects(step(async()=>{calls++},{active:()=>value}))
    assert.equal(calls,0)
  }
  let n=0
  await assert.rejects(step(async(x,b)=>b.publish(answerMessage(x,'text')),{active:()=>++n===1}))
  assert.equal(n,2)
})
test('one SDK cancel on live revocation, no late response',async()=>{
  let current,stop,started=0,checks=0,seen=0
  await assert.rejects(step(async(x,b)=>{
    current=x.taskId;started++
    b.publish(task(x))
    await new Promise(resolve=>{stop=resolve})
    b.publish(piece(x,'too late'));b.publish(status(x,'COMPLETED'))
  },{active:()=>++checks===1},async(id,b)=>{
    assert.equal(id,current);seen++;stop()
    b.publish(AgentEvent.message({messageId:'not-the-answer'}))
  }))
  assert.deepEqual([started,seen],[1,1])
})
test('local timeout invokes cancel and contains executor failure',async()=>{
  let n=0,done
  await assert.rejects(step(async()=>await new Promise(resolve=>{done=resolve}),{budget:1},async()=>{
    n++;done();throw Error('test detail')
  }),e=>!e.message.includes('test detail'))
  assert.equal(n,1)
})
test('failed preflight does not call executor',async()=>{
  let ran=false
  await assert.rejects(step(async()=>{ran=true},{active:async()=>{throw Error('private')}}))
  assert(!ran)
  for(const opts of [{timeout:1.5},{budget:0},{allow:null},{release:true}]) {
    await assert.rejects(serveExecutorOnce(new CountBytes(),{allow:yes,release:yes,...opts}),/No approved/)
  }
})
test('wrong output and repeated challenge are refused',async()=>{
  const once=answerOnce(new ChecksumExecutor())
  assert.equal(await once(seed),createHash('sha256').update(seed).digest('hex'))
  await assert.rejects(once(seed))
  await assert.rejects(answerOnce(new CountBytes())(seed))
  await assert.rejects(answerOnce(new ChecksumExecutor())('not approved text'))
})
test('attempt directory is reserved before networking and cannot be reused',async()=>{
  const base=mkdtempSync(join(tmpdir(),'al-starter-'))
  const folder=join(base,'one')
  const original=globalThis.fetch
  let contacts=0,calls=0
  globalThis.fetch=async()=>{contacts++;return Response.json({q:{},f:{},r:{},w:{}})}
  const ex={async execute(){calls++},async cancelTask(){}}
  try{
    for (const bad of [{},null,{login:'bad--login',role:'research'},{login:'test',role:'admin'}])
      await assert.rejects(trial(ex,folder,bad))
    assert.equal(existsSync(folder),false)
    assert.equal(contacts,0)
    await assert.rejects(trial(ex,folder))
    assert.deepEqual(readdirSync(folder),[])
    await assert.rejects(trial(ex,folder))
    assert.deepEqual([contacts,calls],[1,0])
  }finally{
    globalThis.fetch=original
    rmdirSync(folder)
    rmdirSync(base)
  }
})
