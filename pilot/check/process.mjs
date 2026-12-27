// Entry point for one disposable local CLI process. The two HTTPS labels
// below are identifiers for the existing signed protocol, never destinations.
import {DatabaseSync} from 'node:sqlite'
import {appendFileSync,existsSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {origin} from './destinations.mjs'
import worker,{Trial} from '../worker.mjs'
import {must} from '../../mesh/wire.mjs'
import {read} from '../read.mjs'

if(process.platform!=='win32')process.umask(0o077)
globalThis.fetch=()=>{throw Error('Offline routine')}
const tick=Number(readFileSync('clock.in','utf8'))
must(Number.isSafeInteger(tick)&&tick>0)
Date.now=()=>1000*tick
const databases=[]
if(!['init','init-local','history'].includes(process.argv[2])){
 const names=['left','right']
 const pair=names.map(p=>read(p+'/node.json',true))
 const separate=existsSync('separate.in')
 const origins=pair.map((n,i)=>n.local?null:origin(n,i,separate))
 const relays=pair.map((n,i)=>{
  if(n.local)return null
  const db=new DatabaseSync(names[i]+'.sqlite')
  databases.push(db)
  const storage={sql:{exec:(s,...a)=>({toArray:()=>db.prepare(s).all(...a)})}}
  storage.transactionSync=fn=>{
   db.exec('BEGIN IMMEDIATE')
   try{const v=fn();must(!v?.then);db.exec('COMMIT');return v}
   catch(e){db.exec('ROLLBACK');throw e}
  }
  const env={NAME:n.name,SCRIPT:n.script,OWNER:n.owner}
  if(!separate)Object.assign(env,{TEST_URL:origins[1-i],TEST_PEER:{fetch:deliver}})
  const trial=new Trial({storage},env)
  // Exercise the Worker request filter as well as the Durable Object.
  // Rate limiting and HTTP framing are supplied by this local adapter.
  env.LIMIT={limit:async()=>({success:true})}
  env.PILOT={idFromName:k=>k,get:key=>{must(key==='consent');return trial}}
  return env
 })
 function deliver(url,init){
  const i=origins.indexOf(new URL(url).origin)
  must((i===0||i===1)&&relays[i])
  const mode=url.endsWith('/hop')?JSON.parse(init.body).p.mode:null
  if(mode)appendFileSync('hops.log',mode+'\n',{mode:0o600})
  if(mode&&existsSync('drop-before.in')&&mode===readFileSync('drop-before.in','utf8'))throw Error('Offline before delivery')
  const request=new Request(url,init)
  if(init?.body)request.headers.set('content-length',String(Buffer.byteLength(init.body)))
  const result=worker.fetch(request,relays[i])
  if(url.endsWith('/meet')&&existsSync('drop-meet.in')&&JSON.parse(init.body).ask.p.op===readFileSync('drop-meet.in','utf8')){
   return result.then(r=>{must(r.ok);process.exit(75)})
  }
  if(mode&&existsSync('drop-hop.in')&&mode===readFileSync('drop-hop.in','utf8')){
   return result.then(r=>{must(r.ok);process.exit(74)})
  }
  if(url.endsWith('/slot')&&existsSync('drop-slot.in')){
   // Lose a successful answer before any local copy has been persisted.
   return result.then(r=>{must(r.ok);process.exit(73)})
  }
  if(i===1&&mode==='ack'&&existsSync('crash.in')){
   // Commit the visitor's last acknowledgement, lose its HTTP response
   // and end the client before any of the nested calls can make progress.
   return result.then(r=>{must(r.ok);process.exit(72)})
  }
  return result
 }
 globalThis.fetch=deliver
}
const meeting=process.argv[2]==='meet'
if(meeting)process.argv.splice(2,1)
const cli=new URL(meeting?'../meet-cli.mjs':'../cli.mjs',import.meta.url)
process.argv[1]=fileURLToPath(cli)
try{await import(cli.href)}finally{for(const db of databases)db.close()}
