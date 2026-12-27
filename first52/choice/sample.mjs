// A deterministic client, not an AI model. Only the two bundled menus and Q2.
// It cannot open rooms, exchange cards, approve, grant or alter the peer.
import {spawn} from 'node:child_process'
import {realpathSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {config,openRoom} from './agent-link-choice.mjs'
import english from './receipt.json' with {type:'json'}
import chinese from './receipt-zh.json' with {type:'json'}
import {createHash} from 'node:crypto'

const known=new Map([
 ['21b7bf2eb18882b8642646d41d702b23a5719aa811b8d053ccb18e19ee1a4c44',english],
 ['7dc798ce8418f68c161a6f83d892c6aa2fdb9530d05f3a6a95d064e8481a6045',chinese]
])
function need(value){if(!value)throw Error()}
export function recipe(room){
 const menu=known.get(room.policy)
 need(menu&&createHash('sha256').update(JSON.stringify(menu)).digest('hex')===room.policy)
 need(room.questions.length===1&&room.questions[0]===2)
 need(['requester','responder'].includes(room.role))
 const chosen=menu.questions[1],asking=room.role==='requester'
 return {
  number:asking?2:3,
  matches(v){
   const list=asking?[{number:2,text:chosen.text}]:chosen.answers.map((text,i)=>({number:i+1,text}))
   return v.role===room.role&&v.state==='ready'&&v.service===menu.name&&
    v.question===(asking?null:chosen.text)&&list.length===v.options?.length&&
    list.every((o,i)=>o.number===v.options[i]?.number&&o.text===v.options[i]?.text)
  },
  done(v){
   return v.role===room.role&&v.state==='local-confirmation'&&v.confirmed===1&&
    v.localQuestion===chosen.text&&v.localAnswer===chosen.answers[2]&&v.signatures===(asking?7:10)
  }
 }
}

async function run(path){
 need(path&&process.argv.length===3)
 const room=openRoom(path),plan=recipe(room)
 const {command,args}=JSON.parse(config('claude',path)).mcpServers.agent_choice
 need(command===process.execPath&&args.at(-1)===room.anchor)
 console.log('Sample client • '+room.role+' • Q2 / A3 • no model')
 const child=spawn(command,args,{stdio:['pipe','pipe','ignore'],windowsHide:true})
 const reader=createInterface({input:child.stdout,crlfDelay:Infinity})
 const lines=reader[Symbol.asyncIterator]()
 child.on('error',()=>reader.close())
 child.stdin.on('error',()=>reader.close())
 let n=0
 const write=data=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n')
 async function rpc(method,params){
  const id=++n
  write({id,method,params})
  const timer=setTimeout(()=>child.kill(),60000)
  try{
   const line=await lines.next()
   need(!line.done)
   const response=JSON.parse(line.value)
   need(response.id===id&&response.jsonrpc==='2.0'&&response.result&&!response.result.isError)
   return response.result
  }finally{clearTimeout(timer)}
 }
 const call=async(name,args)=>(await rpc('tools/call',{name,arguments:args})).structuredContent
 try{
  const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},
   clientInfo:{name:'agent-link-deterministic-sample',version:'1.2.0'}})
  need(init.serverInfo.name==='agent-link-choice'&&init.protocolVersion==='2025-11-25')
  write({method:'notifications/initialized'})
  const {tools}=await rpc('tools/list',{})
  need(tools.map(t=>t.name).join(' ')==='agent_link_check agent_link_choose')
  let submitted=false,last='',limit=performance.now()+900000
  while(performance.now()<limit){
   const v=await call('agent_link_check',{waitSeconds:last?15:0})
   if(last!==v.state){console.log(v.state);last=v.state}
   if(v.state==='ready'){
    need(!submitted&&plan.matches(v))
    submitted=true
    const r=await call('agent_link_choose',{number:plan.number})
    need(r.state==='choice-recorded'&&r.number===plan.number&&!r.confirmed)
    console.log('One choice recorded. Waiting for signed evidence.')
   }else if(v.state==='local-confirmation'){
    need(submitted&&plan.done(v))
    console.log(v.localQuestion)
    console.log(v.localAnswer)
    console.log('Local signatures:',v.signatures,'• Check withdrawal in the owner console.')
    return
   }else{
    need(['waiting-for-owner','grant-pending','waiting-for-peer'].includes(v.state)||
     (submitted&&['choice-recorded','in-progress'].includes(v.state)))
   }
  }
  throw Error()
 }finally{
  child.stdin.end()
  reader.close()
 }
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 try{await run(process.argv[2])}
 catch{
  console.error('Sample stopped. Use a new room with the bundled menu and --question 2. Check the owner console before any new session.')
  process.exitCode=1
 }
}
