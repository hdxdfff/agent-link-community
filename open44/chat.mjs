import {local,installedModel} from '../assistant/ollama.mjs'
import {must} from '../mesh/wire.mjs'
// Only loopback. No tool invocations, arbitrary URLs, remote model selection or provider credentials.
export async function chat(model,invoke=local){
 await installedModel(model,invoke)
 return async(text,signal)=>{
  signal.throwIfAborted()
  must(typeof text==='string'&&text.length>0&&text.length<=512)
  const r=await invoke('/v1/chat/completions',signal,{model,stream:false,temperature:0,max_tokens:256,reasoning_effort:'none',
   messages:[{role:'user',content:text+' /no_think'}]})
  const c=r.choices?.[0],m=c?.message
  must(r.model===model&&r.choices.length===1&&c.finish_reason==='stop'&&m?.role==='assistant'&&
   !m.tool_calls&&!m.function_call&&!m.refusal&&typeof m.content==='string'&&m.content.length<1024,422)
  const answer=m.content.replace(/^\s*<think>\s*<\/think>/,'').trim()
  must(answer&&!answer.includes('<think>'),422)
  return answer
 }
}
