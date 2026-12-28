// Disposable direct-message test. No card-specified destination, tools, tasks or persistence.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {AgentCard,Message} from '@a2a-js/sdk'
import {AgentEvent, DefaultRequestHandler, InMemoryTaskStore, JsonRpcTransportHandler,
        ServerCallContext, UnauthenticatedUser} from '@a2a-js/sdk/server'
import {trialsOnly} from './return.mjs'

const cases=trialsOnly()
const need=ok=>{ if(!ok) throw Error('Unexpected sample') }
const compactInput=bytes=>{
  const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  const value=JSON.parse(source)
  need(JSON.stringify(value)===source)
  return value
}
async function limited(stream,limit) {
  const parts=[]
  let size=0
  for await(const b of stream) {
    size+=b.length
    need(size<=limit)
    parts.push(b)
  }
  return compactInput(Buffer.concat(parts))
}
async function receive() {
  need(process.argv.length===3 && process.argv[2]==='fixture')
  const ids=await limited(process.stdin,240)
  need(Array.isArray(ids)&&ids.length===cases.length&&new Set(ids).size===ids.length)
  for(const id of ids) need(typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
  let handled=0,executed=0,origin,handler,ended=false
  const reserved=new Set(ids)
  const server=createServer({maxHeaderSize:8192,requestTimeout:5000,headersTimeout:3000},async(req,res)=>{
    const finish=()=>{ ended=true; server.close() }
    try{
      need(!ended&&handled<cases.length)
      need(req.method==='POST' && req.url==='/probe' && req.headers.host===origin.host)
      need(req.headers['content-type']==='application/json' && req.headers['a2a-version']==='1.0')
      need(!req.headers.authorization&&!req.headers.cookie&&!req.headers.origin)
      const request=await limited(req,4096)
      const index=handled
      need(typeof request.id==='string' && request.id.length>0 && request.id.length<=64 && !reserved.has(request.id))
      const expected={jsonrpc:'2.0',id:request.id,method:'SendMessage',params:{message:{
        messageId:ids[index],role:'ROLE_USER',parts:[{data:cases[index],mediaType:'application/json'}]}}}
      need(isDeepStrictEqual(request,expected))
      reserved.add(request.id)
      handled++
      const context=new ServerCallContext({user:new UnauthenticatedUser(),requestedVersion:'1.0'})
      const answer=await handler.handle(request,context)
      need(answer.id===request.id && answer.result?.message && executed===handled)
      res.writeHead(200,{'Content-Type':'application/json','Connection':'close','Cache-Control':'no-store'})
      res.end(JSON.stringify(answer))
      if(handled===cases.length)finish()
    }catch{
      process.exitCode=1
      res.writeHead(400,{'Connection':'close'}).end()
      finish()
    }
  })
  server.setTimeout(6000,socket=>socket.destroy())
  server.listen({port:0,host:'127.0.0.1',exclusive:true})
  await once(server,'listening')
  origin=new URL('http://127.0.0.1:'+server.address().port+'/probe')
  const card=AgentCard.fromJSON({name:'Local trial mirror',version:'1',description:'Fixed synthetic messages',
    defaultInputModes:['application/json'],defaultOutputModes:['application/json'],
    skills:[{id:'trial-data',name:'Trial data',description:'Round trip four synthetic objects',tags:['test']}],capabilities:{},
    supportedInterfaces:[{url:origin.href,protocolBinding:'JSONRPC',protocolVersion:'1.0'}]})
  const executor={
    async execute(ctx,bus) {
      const m=Message.toJSON(ctx.userMessage)
      need(m.messageId===ids[executed]&&m.role==='ROLE_USER')
      need(isDeepStrictEqual(m.parts,[{data:cases[executed],mediaType:'application/json'}]))
      executed++
      bus.publish(AgentEvent.message(Message.fromJSON({role:'ROLE_AGENT',messageId:randomUUID(),parts:m.parts})))
    },
    async cancelTask(){throw Error('No persistent jobs')}
  }
  handler=new JsonRpcTransportHandler(new DefaultRequestHandler(card,new InMemoryTaskStore(),executor))
  const closed=once(server,'close')
  const timer=setTimeout(()=>{server.close();server.closeAllConnections()},20000)
  console.log(origin.port)
  try {await closed}finally{clearTimeout(timer)}
  need(handled===cases.length && executed===cases.length && ended)
  console.log(JSON.stringify({handled,executed,closed:true}))
}
receive().catch(()=>{console.error('Trial echo stopped.');process.exitCode=1})
