import {randomInt,randomBytes} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync,unlinkSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {access,checkAccess} from './access.mjs'
import {check,raw,must,now} from '../mesh/wire.mjs'

const main=fileURLToPath(new URL('../mesh/worker.mjs',import.meta.url))
const root=resolve(process.env.AL39_ROOT||join(homedir(),'.agent-link39'))
const read=f=>JSON.parse(readFileSync(f,'utf8'))
const save=(f,d)=>{writeFileSync(f+'.new',JSON.stringify(d,null,2),{mode:0o600});renameSync(f+'.new',f)}
const name=n=>must(typeof n==='string'&&/^[a-z][a-z0-9-]{1,23}$/.test(n)&&!['constructor','prototype'].includes(n))
const origin=url=>must(typeof url==='string'&&/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev$/.test(url))
export async function card(url,key,get=fetch){
 origin(url)
 if(key)raw(key)
 let r
 for(let i=0;i<3;i++){
  try{r=await get(url+'/v1/card',{redirect:'error',signal:AbortSignal.timeout(10000)})
   if(r.status<500)break
  }catch(e){if(i===2)throw e}
 }
 must(r.ok)
 const text=await r.text();must(text.length<2048)
 const d=JSON.parse(text)
 const p=check(d,key||d.p.key,'card','name at')
 name(p.name);must(Number.isSafeInteger(p.at)&&Math.abs(now()-p.at)<120)
 return {name:p.name,key:p.key,url}
}
export function config(s){
 name(s.name)
 const services=[],peers={}
 const mode=process.env.AL41_RESIDENT||s.resident
 must(!mode||s.names&&['llama','digest','off'].includes(mode))
 const enabled=mode&&mode!=='off'
 must(!Object.hasOwn(s,'private')||s.private===true)
 must(!Object.hasOwn(s,'access')||s.private===true)
 if(s.private)must(s.names===true&&!enabled&&Object.keys(s.peers).length<=1&&!s.tests?.length)
 for(const [n,t] of Object.entries(s.peers)){
  name(n);origin(t.url);raw(t.key)
  must(n!==s.name&&t.key!==s.key&&t.url!==s.url)
  const binding='P'+services.length
  peers[n]={key:t.key,url:t.url}
  if(t.same){
   must(t.url.split('.').slice(1).join('.')===s.url.split('.').slice(1).join('.'))
   services.push({binding,service:new URL(t.url).hostname.split('.')[0]})
   peers[n].binding=binding
  }
 }
 if(s.access)checkAccess({[s.name]:{url:s.url,key:s.key},...Object.fromEntries(Object.entries(peers).map(([n,{url,key}])=>[n,{url,key}]))},s.access)
 return {name:s.worker,main:s.names?fileURLToPath(new URL('./worker.mjs',import.meta.url)):main,compatibility_date:'2026-12-08',compatibility_flags:['nodejs_compat'],
  workers_dev:true,preview_urls:false,durable_objects:{bindings:[{name:'MESH',class_name:'Relay'}]},
  migrations:[{tag:'mesh1',new_sqlite_classes:['Relay']}],
  ratelimits:[{name:'LIMIT',namespace_id:s.limit,simple:{limit:90,period:60}}],
  services,...(mode==='llama'?{ai:{binding:'AI'}}:{}),vars:{...(s.private?{PRIVATE_STATION:'1',ACCESS:s.access||{}}:{}),...(enabled?{RESIDENT:mode}:{}),SELF:s.name,PEERS:peers,TEST:s.tests||[]}}
}
function cli(args){
 const w=process.env.AL39_WRANGLER||(process.platform==='win32'?join(process.env.APPDATA,'npm','node_modules','wrangler','bin','wrangler.js'):null)
 const r=spawnSync(w?process.execPath:'wrangler',w?[w,...args]:args,{encoding:'utf8',shell:false,cwd:root,timeout:150000})
 if(r.error)throw r.error
 if(r.status!==0){console.error((r.stderr||r.stdout).slice(-1200));throw Error('Wrangler failed')}
 return r.stdout
}
async function change([op,n,url,key,option]){
 if(!op){console.log('node station/operator.mjs launch NAME [private] | admit NAME REQUEST.json CONFIRMED_CODE | block NAME | link NAME HTTPS_ORIGIN EXPECTED_KEY [same-account] | unlink NAME PEER_NAME | inspect NAME | apply NAME');return}
 name(n)
 const dir=join(root,n),state=join(dir,'station.json'),cfg=join(dir,'wrangler.json')
 mkdirSync(dir,{recursive:true,mode:0o700})
 if(op==='launch'&&!existsSync(state)){
  must(!key&&!option&&(!url||url==='private'))
  const s={name:n,...(url==='private'?{private:true}:{}),names:url==='private'||process.env.AL40_NAMES==='1',worker:'al-'+n+'-'+randomBytes(6).toString('hex'),limit:String(randomInt(1000000,2000000000)),peers:{},removed:[]}
  writeFileSync(state,JSON.stringify(s),{flag:'wx',mode:0o600})
 }
 const s=read(state)
 must(s.name===n&&['launch','link','unlink','inspect','apply','admit','block'].includes(op))
 if(op==='launch')must(!key&&!option&&(url==='private'?s.private===true:!url&&!s.private))
 // A restart with an incomplete state file must not reopen a private relay.
 if(existsSync(cfg)&&read(cfg).vars?.PRIVATE_STATION)must(s.private===true,403)
 if(s.private)must(!process.env.AL41_RESIDENT||process.env.AL41_RESIDENT==='off')
 if(s.url)must((await card(s.url,s.key)).name===n)
 else must(op==='launch')
 let next=false
 if(op==='admit'){
  must(s.private&&url&&key&&!option&&Object.keys(s.peers).length===1)
  must(!s.access||s.access.until<=now(),409)
  const pair={[n]:{url:s.url,key:s.key}}
  for(const [home,pin] of Object.entries(s.peers))pair[home]={url:pin.url,key:pin.key}
  const {read:readPublic}=await import('../pilot/files.mjs')
  const acl=access(pair,readPublic(resolve(url)))
  must(acl.code===key,403)
  s.access=acl
  next=true
 }
 if(op==='block'){
  must(s.private&&s.access&&!url&&!key&&!option,403)
  s.access.blocked=true
  next=true
 }
 if(op==='link'){
  must(!s.private||!Object.keys(s.peers).length&&(!s.access||s.access.until<=now()))
  raw(key);must(!option||option==='same-account')
  const p=await card(url,key)
  must(!Object.hasOwn(s.peers,p.name)&&!s.removed.includes(p.name))
  must(!Object.values(s.peers).some(x=>x.key===key||x.url===url))
  s.peers[p.name]={url,key,same:!!option}
  next=true
 }
 if(op==='unlink'){
  must(!s.private||!s.access||s.access.until<=now(),403)
  if(s.private)delete s.access
  name(url);must(Object.hasOwn(s.peers,url));delete s.peers[url];s.removed.push(url);next=true
 }
 if(next||op==='apply'||!s.url){
  if(process.env.AL41_RESIDENT)s.resident=process.env.AL41_RESIDENT
  save(cfg,config(s))
  const output=cli(['deploy','--config',cfg])
  const u=output.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/g)?.find(x=>new URL(x).hostname.startsWith(s.worker+'.'))
  must(u&&(!s.url||u===s.url))
  let c
  for(let i=0;i<7;i++){try{c=await card(u,s.key);break}catch{await new Promise(r=>setTimeout(r,1800))}}
  must(c&&c.name===n)
  s.url=u;s.key=c.key;s.version=output.match(/Current Version ID: ([a-f0-9-]+)/i)?.[1]
  save(state,s)
 }
 const self={url:s.url,key:s.key}
 const pins={[n]:self}
 for(const [id,{url,key}] of Object.entries(s.peers))pins[id]={url,key}
 save(join(dir,'pins.json'),pins)
 const admission=s.private?(!s.access||s.access.blocked?'blocked':s.access.until>now()?'eligible':'expired'):undefined
 console.log(JSON.stringify({name:n,...self,peers:Object.keys(s.peers),version:s.version,admission}))
}
async function run(args){
 must(args.length<=5)
 if(!args[0])return change(args)
 const n=args[1];name(n)
 mkdirSync(root,{recursive:true,mode:0o700})
 const lock=join(root,n+'.lock')
 writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})
 try{return await change(args)}finally{unlinkSync(lock)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 run(process.argv.slice(2)).catch(e=>{console.error('Station configuration failed.',e.message);process.exitCode=1})
