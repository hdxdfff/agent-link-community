import {installedModel,local,ollama} from '../assistant/ollama.mjs'
import {must} from '../mesh/wire.mjs'
import {chat} from '../open44/chat.mjs'
export async function messages(model,invoke=local){
 await installedModel(model,invoke)
 return async(text,signal)=>{
  signal.throwIfAborted()
  must(text.length<=512&&typeof text==='string'&&text.trim())
  const r=await invoke('/v1/messages',signal,{model,max_tokens:512,stream:false,temperature:0,
    thinking:{type:'disabled'},messages:[{role:'user',content:text+' /no_think'}]})
  must(r.type==='message'&&r.role==='assistant'&&r.model===model&&r.stop_reason==='end_turn'&&
   Array.isArray(r.content)&&[1,2].includes(r.content.length)&&(r.content.length===1||r.content[0].type==='thinking')&&r.content.at(-1).type==='text'&&typeof r.content.at(-1).text==='string',422)
  const t=r.content.at(-1).text.trim()
  must(t&&t.length<512&&!t.includes('<think>'),422)
  return t
 }
}
export const adapters=Object.freeze({ollama,messages,chat})
