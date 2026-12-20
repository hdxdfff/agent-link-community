import {hash,hex,must} from '../mesh/wire.mjs'
import {digest} from '../assistant/later-protocol.mjs'
import {installedModel,local} from '../assistant/ollama.mjs'
import {asTurn} from '../assistant/sdk.mjs'
import {limits} from './protocol.mjs'

export async function localTalk(model,salt,invoke=local){
 must(hex(salt))
 const check=async()=>{
  const item=await installedModel(model,invoke)
  must(digest(item.digest),403)
  return hash(JSON.stringify(['AgentLink/TalkOllama/5.0',model,item.digest,4096,192,0,salt]))
 }
 const policy=await check()
 const answer=async(messages,signal)=>{
  signal.throwIfAborted()
  must(Array.isArray(messages)&&messages.length%2===1&&messages.length<=limits.maxTurns*2-1)
  const clean=messages.map(({role,content},index)=>{
   must(typeof content==='string'&&content.trim()&&role===(index%2?'assistant':'user'))
   if(index%2===0)must(asTurn('/talk 0000000000000000 '+content,'0000000000000000')===content,422)
   else must(Buffer.byteLength(content)<=limits.answerBytes,422)
   return {role,content}
  })
  must(await check()===policy,403)
  signal.throwIfAborted()
  const r=await invoke('/api/chat',signal,{model,stream:false,think:false,messages:clean,
   options:{num_ctx:4096,num_predict:192,temperature:0}})
  signal.throwIfAborted()
  const m=r.message
  must(r.model===model&&r.done===true&&r.done_reason!=='length'&&m?.role==='assistant'&&
   typeof m.content==='string'&&m.content.trim()&&m.tool_calls===undefined&&!r.remote_host&&!r.remote_model,422)
  must(await check()===policy,403)
  signal.throwIfAborted()
  return m.content
 }
 return {policy,answer}
}
