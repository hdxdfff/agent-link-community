// Local-only broker fixture. node --test first52/a2a/session-checks.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { serveExecutorSession, CountBytes, answerMessage } from './executor.mjs'
import { main } from './quickstart.mjs'

const rnd=()=>randomBytes(32).toString('hex')
const hello='Hello, Agent Link!', answer='18 UTF-8 bytes'
const options={maxJobs:2,seconds:30,budget:4,
  allow:text=>text===hello, release:(text,result)=>text===hello&&result===answer}
const fresh=()=>new CountBytes()

async function broker(t,mode='normal'){
  const dir=mkdtempSync(join(tmpdir(),'agent-link-sessions-'))
  const fname=join(dir,'service52.json'),prior=process.env.AL49_HOME
  const now=()=>Math.floor(Date.now()/1000)
  const cfg={port:0,token:rnd(),grant:rnd(),until:now()+120}
  const listener=rnd(), jobs=[rnd(),rnd(),rnd()]
  const s={starts:0,answers:0,next:0,active:0,closes:0,leases:0,revoked:false,failed:false}
  const server=createServer(async(req,res)=>{
    const send=v=>res.end(JSON.stringify(v))
    try{
      assert.ok(req.url==='/v1/agent'&&req.method==='POST'&&req.headers.authorization==='Bearer '+cfg.token)
      let bytes=''
      for await (const chunk of req)bytes+=chunk
      const q=JSON.parse(bytes)
      if(q.op==='listen'){
        assert.ok(q.grant===cfg.grant&&++s.leases===1&&q.limit===2&&q.seconds===30)
        s.until=now()+27
        return send({listener,limit:mode==='cap'?1:2,until:s.until})
      }
      assert.ok(q.listener===listener)
      if(q.op==='finish'){s.closes++;return send({closed:true})}
      if(q.op==='next'){
        s.next++
        assert.ok(q.slot===s.answers+1)
        return send({job:jobs[mode==='duplicate'?0:s.answers],until:s.until,text:mode==='denied'?'unapproved':hello})
      }
      assert.ok(q.job===jobs[s.answers])
      if(q.op==='start'){
        s.starts++
        if(mode==='lost-start')return req.socket.destroy()
        return send({active:true,until:s.until})
      }
      if(q.op==='active'){
        s.active++
        return send({active:!s.revoked,until:s.until})
      }
      assert.ok(q.op==='answer'&&!s.revoked&&q.text===answer)
      s.answers++
      return send({answered:true})
    }catch{
      s.failed=true
      res.writeHead(400).end()
    }
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  cfg.port=server.address().port
  writeFileSync(fname,JSON.stringify(cfg),{flag:'wx',mode:0o600})
  process.env.AL49_HOME=dir
  t.after(async()=>{
    if(prior===undefined)delete process.env.AL49_HOME
    else process.env.AL49_HOME=prior
    await new Promise(resolve=>server.close(resolve))
    unlinkSync(fname)
    rmdirSync(dir)
    assert.equal(s.failed,false)
  })
  return s
}

test('two isolated contexts, two explicit approvals, two relay confirmations and no lingering grant callback',async t=>{
  const s=await broker(t)
  const ids=new Set(),guards=[]
  let allowed=0,released=0
  const summary=await serveExecutorSession(async active=>{
    if(guards.length)assert.equal(await guards.at(-1)(),false)
    guards.push(active)
    return {
      async execute(ctx,bus){
        assert.ok(await active())
        for(const id of [ctx.taskId,ctx.contextId,ctx.userMessage.messageId]){
          assert.ok(id&&!ids.has(id))
          ids.add(id)
        }
        await new CountBytes().execute(ctx,bus)
      },async cancelTask(){}
    }
  },{...options,allow:async x=>{allowed++;return options.allow(x)},
    release:async (x,y)=>{released++;return options.release(x,y)}})
  assert.deepEqual(summary,{answered:2,limit:2,offlineWaits:0,recoveredPolls:0,reason:'limit'})
  assert.deepEqual([s.leases,s.next,s.starts,s.answers,s.closes,allowed,released,ids.size],[1,2,2,2,1,2,2,6])
  const calls=s.active
  for(const guard of guards)assert.equal(await guard(),false)
  assert.equal(s.active,calls)
})

test('the broker can narrow the caller limit and the CLI never assumes acceptance',async t=>{
  const s=await broker(t,'cap')
  assert.deepEqual(await main(['listen','2','30']),{
    answered:1,limit:1,offlineWaits:0,recoveredPolls:0,reason:'limit',acceptedByCustomer:null})
  assert.deepEqual([s.starts,s.answers,s.closes],[1,1,1])
})

test('refuse missing or widened policy before reading the grant',async t=>{
  const s=await broker(t)
  for(const delta of [{maxJobs:0},{maxJobs:4},{maxJobs:1.5},{maxJobs:undefined},{budget:0},{budget:121},
    {seconds:3601},{seconds:true},{release:null},{allow:0},{extra:true}]){
    await assert.rejects(serveExecutorSession(fresh,{...options,...delta}),/No approved/)
  }
  for(const args of [[],['1'],['01','12'],['3','0'],['4','2'],['1','4.0'],['1','3601'],['1','1','2']])
    await assert.rejects(main(['listen',...args]))
  assert.equal(s.leases,0)
})

for(const mode of ['denied','lost-start','duplicate','reused','factory-error','policy-type',
                    'revoke-during-allow','revoke-during-factory','revoke-during-release','reject-output']){
  test('session stops without advancing an uncertain slot: '+mode,async t=>{
    const s=await broker(t,mode)
    const shared=fresh()
    let created=0,ran=0
    const factory=()=>{
      created++
      if(mode==='factory-error')throw Error('private factory detail')
      if(mode==='revoke-during-factory')s.revoked=true
      const executor=mode==='reused'?shared:fresh()
      executor.execute=async (ctx,bus)=>{
        ran++
        await new CountBytes().execute(ctx,bus)
      }
      return executor
    }
    await assert.rejects(serveExecutorSession(factory,{
      ...options,allow:x=>{
        if(mode==='revoke-during-allow')s.revoked=true
        return mode==='policy-type'?1:options.allow(x)
      },release:(x,y)=>{
        if(mode==='revoke-during-release')s.revoked=true
        return mode==='reject-output'?false:options.release(x,y)
      }}),error=>!error.message.includes('private factory detail'))
    const once=['duplicate','reused'].includes(mode)
    assert.deepEqual([s.leases,s.next,s.closes,s.answers],[1,once?2:1,1,once?1:0])
    if(['denied','lost-start','policy-type','revoke-during-allow'].includes(mode))assert.equal(created,0)
    assert.equal(ran,once||['revoke-during-release','reject-output'].includes(mode)?1:0)
  })
}

for(const mode of ['budget','revoked']){
  test('cancel in-flight executor, discard late answer and never start slot two: '+mode,async t=>{
    const s=await broker(t)
    let resolve,guard,task,cancels=0,after=0
    await assert.rejects(serveExecutorSession(active=>{
      guard=active
      return {
        async execute(ctx,bus){
          task=ctx.taskId
          if(mode==='revoked')s.revoked=true
          await new Promise(r=>{resolve=r})
          after++
          bus.publish(answerMessage(ctx,answer))
        },
        async cancelTask(id){
          if(id===task)cancels++
          resolve()
        }
      }
    },{...options,budget:mode==='budget'?1:4}),/No approved/)
    await delay(20)
    assert.equal(await guard(),false)
    assert.deepEqual([cancels,after,s.starts,s.answers,s.closes],[1,1,1,0,1])
  })
}

test('an unresolved owner hook consumes its deadline and cannot start work later',async t=>{
  const s=await broker(t)
  let created=0,resolve
  await assert.rejects(serveExecutorSession(()=>{created++;return fresh()},{
    ...options,budget:1,allow:()=>new Promise(done=>{resolve=done})
  }),/No approved/)
  resolve(true)
  await delay(20)
  assert.deepEqual([created,s.starts,s.answers,s.closes],[0,1,0,1])
})
