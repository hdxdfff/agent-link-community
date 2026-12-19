import {resolve} from "node:path"
import {fileURLToPath} from 'node:url'
import {address,hex,must} from './wire.mjs'
import {root,local} from './local.mjs'
const [host,peer,id]=process.argv.slice(2)
try{
 const c=local()
 address(peer)
 must(c.address!==peer&&(!id||hex(id)))
 const env={AL38_HOME:root,AL38_PEER:peer,AL38_TOOLS:id?'inbox,read,reply':'inbox'}
 if(process.env.AL38_PEERS)env.AL38_PEERS=resolve(process.env.AL38_PEERS)
 if(id)env.AL38_REQUEST=id
 const agentlink={command:process.execPath,args:[fileURLToPath(new URL('./mcp.mjs',import.meta.url))],env}
 if(host==='codex'){
  console.log('[mcp_servers.agentlink]\ncommand = '+JSON.stringify(agentlink.command)+'\nargs = '+JSON.stringify(agentlink.args)+'\n[mcp_servers.agentlink.env]')
  for(const [k,v] of Object.entries(env))console.log(k+' = '+JSON.stringify(v))
 }else{
  must(['claude','gemini','openclaw'].includes(host))
  console.log(JSON.stringify(host==='openclaw'?{mcp:{servers:{agentlink}}}:{mcpServers:{agentlink}},null,2))
 }
}catch{console.error('Usage after local init: node connect.mjs codex|claude|gemini|openclaw PEER [REQUEST_ID]');process.exitCode=1}
