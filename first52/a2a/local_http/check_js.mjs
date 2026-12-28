// Interoperability control for the Python connector, with a real JS SDK handler.
// From the repository root: npm ci --ignore-scripts --prefix first52/a2a
// Then: node first52/a2a/local_http/check_js.mjs
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {AgentCard,Message,Task} from '@a2a-js/sdk'
import {AgentEvent,DefaultRequestHandler,InMemoryTaskStore,JsonRpcTransportHandler,
  ServerCallContext,UnauthenticatedUser} from '@a2a-js/sdk/server'

const here=dirname(fileURLToPath(import.meta.url))
async function cli(...args){
  const p=spawn(process.platform==='win32'?'python':'python3',
    ['-IB',join(here,'connect.py'),...args],{stdio:['ignore','pipe','pipe'],windowsHide:true,timeout:15000})
  let out='',err=''
  p.stdout.on('data',b=>out+=b)
  p.stderr.on('data',b=>err+=b)
  const [status]=await once(p,'close')
  assert(status===0&&!err)
  return JSON.parse(out)
}
async function check(){
  let posts=0,cards=0,executions=0,rejections=0,handler,location,description
  const seen=new Set()
  const srv=createServer({requestTimeout:5000,headersTimeout:3000,maxHeaderSize:4096},async(req,res)=>{
    try {
      assert.equal(req.headers.host,location.host)
      assert.equal(req.headers['a2a-version'],'1.0')
      for(const k of ['authorization','cookie','origin','x-local'])assert.equal(req.headers[k],undefined)
      const json=obj=>res.writeHead(200,{'Content-Type':'application/json','Connection':'close'})
                         .end(JSON.stringify(obj))
      if(req.method==='GET'){
        assert.equal(req.url,'/.well-known/agent-card.json')
        cards++
        return json(AgentCard.toJSON(description))
      }
      assert(req.method==='POST'&&req.url==='/rpc'&&posts<2)
      let s=''
      for await(const chunk of req){
        s+=chunk
        assert(s.length<=4096)
      }
      const q=JSON.parse(s)
      const m=q.params.message
      assert.equal(q.method,'SendMessage')
      assert.equal(q.jsonrpc,'2.0')
      assert.deepEqual(Object.keys(q.params).sort(),['configuration','message'])
      for(const id of [q.id,m.messageId]){
        assert(typeof id==='string'&&id&&!seen.has(id))
        seen.add(id)
      }
      assert.deepEqual(q.params.configuration,{acceptedOutputModes:['text/plain'],returnImmediately:false,historyLength:0})
      assert.deepEqual(m,{role:'ROLE_USER',messageId:m.messageId,parts:[{text:m.parts[0].text,mediaType:'text/plain'}]})
      posts++
      const result=await handler.handle(q,new ServerCallContext({user:new UnauthenticatedUser(),requestedVersion:'1.0'}))
      assert(result.id===q.id&&executions===posts&&!result.error)
      json(result)
    }catch{
      rejections++
      res.writeHead(400,{'Connection':'close'}).end()
    }
  })
  const tmp=await mkdtemp(join(tmpdir(),'local-a2a-'))
  try{
    srv.listen({host:'127.0.0.1',port:0,exclusive:true})
    await once(srv,'listening')
    location=new URL('http://127.0.0.1:'+srv.address().port+'/rpc')
    description=AgentCard.fromJSON({name:'Local ticket desk',description:'Two fixed examples',version:'1',
      defaultInputModes:['text/plain'],defaultOutputModes:['text/plain'],capabilities:{},
      skills:[{id:'tickets',name:'Examples',description:'Fixed samples',tags:['local']}],
      supportedInterfaces:[{url:location.href,protocolBinding:'JSONRPC',protocolVersion:'1.0'}]})
    const executor={
      async execute(ctx,bus){
        const m=Message.toJSON(ctx.userMessage)
        const value=m.parts[0].text
        executions++
        if(executions===1){
          assert.match(value,/^[a-f0-9]{32}$/)
          const text=createHash('sha256').update(value).digest('hex')
          bus.publish(AgentEvent.message(Message.fromJSON({messageId:randomUUID(),role:'ROLE_AGENT',parts:[{text}]})))
        }else{
          assert.equal(value,'I was charged twice for my subscription.')
          bus.publish(AgentEvent.task(Task.fromJSON({
            id:ctx.taskId,contextId:ctx.contextId,status:{state:'TASK_STATE_COMPLETED'},
            artifacts:[{artifactId:randomUUID(),parts:[{text:'billing'}]}]})))
        }
      },
      async cancelTask(){throw Error('No retained tasks')}
    }
    handler=new JsonRpcTransportHandler(new DefaultRequestHandler(description,new InMemoryTaskStore(),executor))
    for(const [name,expected] of [['checksum','message'],['tickets','task']]){
      const config=JSON.parse(await readFile(join(here,name+'.json'),'utf8'))
      config.port=srv.address().port
      const dest=join(tmp,name+'.json')
      await writeFile(dest,JSON.stringify(config),{flag:'wx',mode:0o600})
      const a=await cli('inspect',dest)
      assert.equal(a.state,'ready')
      assert.equal(a.attempts,0)
      const b=await cli('test',dest,a.check)
      assert.equal(b.checkedResponse,expected)
      assert.equal(b.attempts,1)
      assert.equal(b.registered,false)
    }
    assert.equal(cards,6)
    assert.equal(executions,2)
    assert.equal(posts,2)
    assert.equal(rejections,0)
    assert.equal(seen.size,4)
    console.log(JSON.stringify({cards,posts,executions,rejections,method:'SendMessage',types:['message','task']}))
  }finally{
    srv.close()
    srv.closeAllConnections()
    await rm(tmp,{force:true,recursive:true})
  }
}
check().catch(e=>{
  console.error('Local Python to JS check failed.',String(e.stack).split('\n').map(s=>s.match(/check_js\.mjs:\d+/)?.[0]).filter(Boolean))
  process.exitCode=1
})
