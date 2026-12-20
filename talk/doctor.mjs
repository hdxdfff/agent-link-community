// Registration-free preflight. Two read-only relay cards and a loopback manifest.
// No signing profile, conversation history or model request is sent.
import {check,now,must} from '../mesh/wire.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {localTalk} from './runtime.mjs'

async function endpoint(name,pin,transport){
 const r=await transport(pin.url+'/v1/card',{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000)})
 must(r.ok,r.status)
 const text=await r.text()
 must(text.length<2048)
 const p=check(JSON.parse(text),pin.key,'card','name at')
 must(p.name===name&&Number.isSafeInteger(p.at)&&Math.abs(now()-p.at)<120,403)
}
export async function doctor(model,{profile=messengerPins,transport=fetch,loopback}={}){
 const versions=process.versions.node.split('.').map(Number)
 let storage=false
 try{storage=typeof (await import('node:sqlite')).DatabaseSync==='function'}catch{}
 const node=storage&&(versions[0]>22||versions[0]===22&&versions[1]>=13)
 const tasks=[
  endpoint('link',profile.link,transport),
  endpoint('summit',profile.summit,transport),
  localTalk(model,'0'.repeat(32),loopback)
 ]
 const [link,summit,installed]=(await Promise.allSettled(tasks)).map(x=>x.status==='fulfilled')
 const next=[]
 if(!node)next.push('Use Node.js 22.13+ with node:sqlite enabled. 请使用支持内置 SQLite 的 Node.js 22.13 或以上版本。')
 if(!link||!summit)next.push('Check network and system time. Do not replace pinned relay keys. 请检查网络与系统时钟，保留原节点公钥。')
 if(!installed)next.push('Check the local Ollama service at 127.0.0.1:11434 and the exact installed model:tag. 检查本机 Ollama 与已安装的完整模型标签。')
 if(!next.length)next.push('Check the two fingerprints before allowing text. 允许文字前请先核对双方的完整指纹。')
 return {ready:node&&link&&summit&&installed,node,link,summit,installed,
  createdIdentity:false,granted:false,inference:false,next}
}
