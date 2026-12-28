// MCP stdio, local only. No dynamic path, message, URL or permission input.
import {realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {allow,revoke,receipt,session,history} from './mcp-grant.mjs'
import {browserEvidence,directoryEvidence} from './mcp-evidence.mjs'
import {requestEvidence} from './mcp-request.mjs'
import {serviceEvidence} from './mcp-services.mjs'
import {taskEvidence,taskPairEvidence} from './mcp-task.mjs'
import {closed} from './mcp-closed.mjs'
import {runStdio,stdioProtocol} from './mcp-stdio.mjs'

const empty={type:'object',properties:{},required:[],additionalProperties:false}
const checkTool={name:'agent_link_check',description:'Check the single local Agent Link record or trial status selected by the owner. Offline only. A status does not grant permission to act.',
 inputSchema:empty,annotations:{readOnlyHint:true,openWorldHint:false}}
const exchangeTool={name:'agent_link_exchange',description:'Spend the one local trial approval to exchange a synthetic checksum and four fixed event labels with the public Agent Link test relays. No user text or model calls. Once only, never retry. Check the stored receipt with agent_link_check.',
 inputSchema:empty,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}}
const failed=()=>({isError:true,content:[{type:'text',text:'No verified result. Inspect the local status. Do not retry automatically.'}]})

function definitions(binding){
 return {info:{name:'agent-link-first',version:'1.4.0'},
  tools:binding.exchange?[checkTool,exchangeTool]:[checkTool],failed,
  bind(name,args){
   if(Object.keys(args).length)return
   return name===checkTool.name?binding.check:name===exchangeTool.name?binding.exchange:undefined
  }}
}
export const protocol=(binding,write)=>stdioProtocol(definitions(binding),write)
export const serve=(binding,input,output)=>runStdio(definitions(binding),input,output)

async function bind(args){
 const [mode,first,second,third]=args
 if(first&&args.length===2){
  if(mode==='serve')return session(first)
  if(mode==='review')return receipt(first)
 }
 if(mode==='browser'&&[2,3].includes(args.length))return browserEvidence(first,second)
 if(mode==='request'&&[3,4].includes(args.length))return requestEvidence(first,second,third)
 if(mode==='services'&&args.length>=3)return serviceEvidence(first,args.slice(2))
 if(mode==='services-pinned'&&args.length>=4)return serviceEvidence(second,args.slice(3),first)
 if(mode==='task'&&args.length===3)return taskEvidence(first,second)
 if(mode==='tasks'&&args.length===4)return taskPairEvidence(first,second,third)
 if(mode==='directory'&&[2,4].includes(args.length))return directoryEvidence(first,second,third)
 if(mode==='history'&&[3,4].includes(args.length))return history(first,second,third)
 if(mode==='pair'&&args.length===6)return closed(...args.slice(1))
 throw Error('usage')
}

// Print a local snippet, never edit client settings. Validate the binding first.
// JSON strings are also TOML basic strings for these printable path characters.
async function config(client,args){
 if(!['claude','codex'].includes(client))throw Error('client')
 const selected=await bind(args)
 const commandArgs=args[0]==='services'?['services-pinned',selected.pin,...args.slice(1)]:args
 const [mode,...paths]=commandArgs
 const anchor=['history','pair','request','task','services-pinned'].includes(mode)?[paths.shift()]:[]
 const suffix=mode==='directory'&&paths.length===3?[paths.pop()]:[]
 const command=process.execPath
 const argv=[realpathSync(fileURLToPath(import.meta.url)),mode,...anchor,...paths.map(path=>resolve(path)),...suffix]
 if([command,...argv].some(s=>!s.isWellFormed()||/[\x00-\x1f\x7f]/u.test(s)))throw Error('path')
 if(client==='claude')return JSON.stringify({mcpServers:{agent_link:{command,args:argv}}},null,2)
 return ['[mcp_servers.agent_link]','command = '+JSON.stringify(command),'args = '+JSON.stringify(argv),
  'startup_timeout_sec = 24','tool_timeout_sec = 140'].join('\n')
}

const help=[
 'Agent Link • Local MCP 1.4.0 (Node.js 22.23+)',
 'Run from the extracted folder. No settings are changed.',
 '  node agent-link-mcp.mjs check review example.json',
 '  node agent-link-mcp.mjs config codex review example.json',
 '  node agent-link-mcp.mjs config claude review example.json',
 '  node agent-link-mcp.mjs check browser first-receipt.json [receipt47.json]',
 '  node agent-link-mcp.mjs check directory directory-sample.json [DRAFT EXPECTED_LOGIN]',
 '  node agent-link-mcp.mjs check request CODE RECORD [SECOND_RECORD]',
 '  node agent-link-mcp.mjs check services CODES_FILE RECORD [MORE_RECORDS...]',
 '  node agent-link-mcp.mjs check services services/codes.txt services/first.json services/return.json',
 '  node agent-link-mcp.mjs check task ORIGINAL_CODE RECORD',
 '  node agent-link-mcp.mjs check tasks ORIGINAL_JSON COMPLETE_JSON CANCEL_JSON',
 '  node agent-link-mcp.mjs check tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json',
 'Historical checks never grant permission. Review conflicts with both operators.',
 'Offline bindings: review SERVICE | history CODE RECORD [CLOSURE] | pair CODE OWNER REQUESTER CUT1 CUT2',
 'MCP stdio: node agent-link-mcp.mjs BINDING',
 'Public trial: allow NEW_DIR, then serve DIR. Only the fixed counts exchange is authorized.',
 'Inspect with status DIR. End the permission with close DIR. See MCP.md for limits.'
].join('\n')

export async function main(args){
 if(!args.length||args.length===1&&['--help','help','-h'].includes(args[0]))return console.log(help)
 if(args[0]==='config')return console.log(await config(args[1],args.slice(2)))
 const [mode,first]=args
 if(first&&args.length===2){
  if(mode==='allow')return allow(first)
  if(mode==='close')return revoke(first)
  if(mode==='status')return session(first).check()
 }
 if(mode==='check')return (await bind(args.slice(1))).check()
 return serve(await bind(args))
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 try{
  const value=await main(process.argv.slice(2))
  if(value)console.log(JSON.stringify(value))
 }catch(e){
  console.error(e.code==='EEXIST'?'Use a new private folder. Existing approvals are never overwritten.':
   'Stopped. Check the selected mode, protected folder, record and independent code. See the MCP guide.')
  process.exitCode=1
 }
}
