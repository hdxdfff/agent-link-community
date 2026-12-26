import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {id,must,check,now} from './federation/wire.mjs'
import {other,sides,selected} from './first46/service.mjs'
import * as legacy from './first46/service.mjs'
import * as v48 from './open48/plan.mjs'
import {verifyRecord} from './first46/directory.mjs'
const queue=process.argv[2]==='queue'
const {digest,consent,verifyPlan}=queue?v48:legacy
const audit=queue?v48.inspect:legacy.audit
const state=queue?'service48.json':'service46.json'
const [op,...args]=process.argv.slice(queue?3:2)
function read(f){
 const s=lstatSync(f)
 must(s.isFile()&&s.size<65536&&s.nlink===1)
 return JSON.parse(readFileSync(f))
}
function save(f,v){writeFileSync(f,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600})}
function keys(dir){
 const s=lstatSync(dir)
 must(s.isDirectory())
 for(const x of [s,...['key','agent'].map(k=>lstatSync(join(dir,k)))])
  must(process.platform==='win32'||(!(x.mode&0o077)&&x.uid===process.getuid()))
 return [read(join(dir,'key')),read(join(dir,'agent'))]
}
function config(name,side){
 must(sides.includes(side)&&/^al46-[a-z0-9-]{5,38}$/.test(name))
 return {name,main:fileURLToPath(new URL(queue?'./open48/runtime.mjs':'./first46/runtime.mjs',import.meta.url)),workers_dev:true,preview_urls:false,compatibility_date:'2026-12-08',
  compatibility_flags:['nodejs_compat'],durable_objects:{bindings:[{name:'SERVICE',class_name:'Runtime'}]},
  migrations:[{tag:'trial46',new_sqlite_classes:['Runtime']}],
  ratelimits:[{name:'LIMIT',namespace_id:side==='left'?'424611':'424612',simple:{limit:25,period:60}}],vars:{SIDE:side}}
}
function site(dir,card,pin,side){
 const [operator,agent]=keys(dir)
 const v=check(read(card),pin,'runtime46','origin active at side')
 const name=read(join(dir,state))
 must(name.side===side&&v.side===side&&v.origin.startsWith('https://'+name.name+'.')&&v.active===0&&Math.abs(v.at-now())<600)
 return {url:v.origin,owner:operator.key,runtime:pin,agent:agent.key}
}
function run(){
 const [a,b,c,d,e,f,g]=args
 if(!op)return 'https://agent-link-first.agentlink-lab.workers.dev/ · see first46/README.md'
 if(op==='audit'&&args.length===2){
  const {bundle,rows}=read(a)
  return audit(bundle,rows,b)
 }
 if(op==='directory'&&args.length===2)return verifyRecord(read(a),b,now())
 if(op==='init'&&args.length===3){
  keys(a)
  const name='al46-'+id().slice(0,18)
  const cfg=config(name,b)
  save(join(a,state),{name,side:b})
  save(c,cfg)
  return {name,side:b,mode:'paused'}
 }
 if(op==='pause'&&args.length===2){
  keys(a)
  const {name,side}=read(join(a,state))
  save(b,config(name,side))
  return {name,side,mode:'paused'}
 }
 if(op==='site'&&args.length===5){
  const x=site(a,b,c,d);save(e,x);return x
 }
 if(op==='plan'&&[3,4].includes(args.length)){
  const start=now(),p={left:read(a),right:read(b),id:id(),start,until:start+900}
  if(d)p.pair=d
  const hash=digest(p);save(c,p);return {digest:hash,plan:p,models:selected(p)}
 }
 if(op==='review'&&args.length===1){
  const p=read(a)
  return {digest:digest(p),plan:p,models:selected(p),scope:queue?'Public signed listing and receipts via agent-link-open, two synthetic calls per side.':'Two synthetic calls on each side. Public signed results.'}
 }
 if(op==='sign'&&args.length===5){
  const p=read(b),s=read(join(a,state))
  must(s.side===c&&p[c].url.startsWith('https://'+s.name+'.'))
  const [owner,agent]=keys(a)
  const approval=consent(p,c,owner,agent,d)
  save(e,approval)
  return {digest:d,side:c}
 }
 if(op==='enable'&&args.length===7){
  const bundle={plan:read(b),left:read(c),right:read(d)}
  const {d:hash,ready}=verifyPlan(bundle)
  const [owner,agent]=keys(a)
  const {name,side}=read(join(a,state))
  must(side===e&&hash===f&&ready<=now()&&bundle.plan.until>now()+120)
  const own=bundle.plan[e],peer=bundle.plan[other(e)]
  must(own.owner===owner.key&&own.agent===agent.key&&own.url.startsWith('https://'+name+'.'))
  const cfg=config(name,side)
  cfg.ai={binding:'AI'}
  cfg.vars.PLAN=bundle;cfg.vars.EXPECT=hash
  if(!queue&&new URL(own.url).hostname.split('.')[1]===new URL(peer.url).hostname.split('.')[1])
   cfg.services=[{binding:'PEER',service:new URL(peer.url).hostname.split('.')[0]}]
  if(queue&&new URL(own.url).hostname.split('.')[1]==='agentlink-lab')
   cfg.services=[{binding:'DESK',service:'agent-link-open'}]
  save(join(a,bundle.plan.id+'-activation.json'),{digest:f,at:now()})
  save(g,cfg)
  return {name,side,until:bundle.plan.until}
 }
 if(op==='collect'&&args.length===7){
  const bundle={plan:read(a),left:read(b),right:read(c)}
  const rows={left:read(d),right:read(e)}
  const result=audit(bundle,rows,f);save(g,{bundle,rows,result});return result
 }
 throw Error()
}
try{console.log(JSON.stringify(run(),null,2))}catch{
 console.error('Stopped. Verify signed inputs, file permissions, output names, side, pins and consent deadlines in first46/README.md.')
 process.exitCode=1
}
