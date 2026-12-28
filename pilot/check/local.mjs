// Fresh client, fresh Durable Object instances, same private SQLite data.
// The public check and the protocol regression tests take this same path.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {origin} from './destinations.mjs'
import {read} from '../read.mjs'
import {must} from '../../mesh/wire.mjs'

const runner=fileURLToPath(new URL('./process.mjs',import.meta.url))
export function localPair(separate=false,visitorName=null){
 const root=mkdtempSync(join(tmpdir(),'agent-link-offline-'))
 let disposed=false
 const dispose=()=>{
  if(!disposed)rmSync(root,{recursive:true,force:true,maxRetries:4,retryDelay:120})
  disposed=true
 }
 try{
  const env={}
  if(process.platform==='win32'){
   for(const k of ['SystemRoot','windir'])if(process.env[k])env[k]=process.env[k]
  }
  for(const k of ['TEMP','TMP','TMPDIR'])env[k]=root
  function at(second){
   must(!disposed&&Number.isSafeInteger(second))
   writeFileSync(join(root,'clock.in'),String(second),{mode:0o600})
  }
  const start=Math.floor(Date.now()/1000)
  at(start)
  if(separate)writeFileSync(join(root,'separate.in'),'yes',{mode:0o600,flag:'wx'})
  function call(args,expected=0,input){
   must(!disposed)
   const p=spawnSync(process.execPath,[runner,...args],{cwd:root,env,timeout:15000,input,
    windowsHide:true,encoding:'utf8',maxBuffer:256*1024})
   if(input)for(const s of input.split(/\r?\n/)){
    if(s.length>=32)must(!p.stdout?.includes(s)&&!p.stderr?.includes(s)&&!args.some(a=>a.includes(s)))
   }
   if(p.status!==expected)throw Object.assign(Error('Local step failed'),{step:args[0]})
   if(expected===0)return JSON.parse(p.stdout)
   return p.stderr
  }
 const options=['left','right'].map((name,i)=>i&&visitorName?call(['init-local',name,visitorName]):call(['init',name,name]))
 const origins=options.map((n,i)=>n.local?null:origin(n,i,separate))
  const log=join(root,'hops.log')
  function hops(){
   return existsSync(log)?readFileSync(log,'utf8').trim().split('\n'):[]
  }
  return {root,at,start,call,origins,dispose,hops,
   read:p=>read(join(root,p),true,true),
   count:()=>hops().filter(m=>m==='ask').length}
 }catch(e){dispose();throw e}
}
