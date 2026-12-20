import {DatabaseSync} from 'node:sqlite'
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,renameSync,linkSync,unlinkSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomInt} from 'node:crypto'
import {exact,must,raw,stamp,check,id,keypair} from '../mesh/wire.mjs'
import {identity} from '../mesh/sdk.mjs'
import {getCard,review} from './client.mjs'
import {validName,validOrigin,issueOffer,inspectOffer,checkPermit} from './protocol.mjs'

export function directory(folder){
 const d=lstatSync(folder)
 must(d.isDirectory()&&(process.platform==='win32'||!(d.mode&0o077)),403)
 return resolve(folder)
}
export function read(file,local=false,strict=false){
 const meta=lstatSync(file)
 must(meta.isFile()&&meta.size>=2&&meta.size<=32768)
 if(local)must(meta.nlink===1&&(process.platform==='win32'||!(meta.mode&0o077)),403)
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file))
 const value=JSON.parse(text)
 // Ignore JSON whitespace outside strings. Compare the remaining bytes before
 // interpreting an offer, reservation, receipt or local trial file. This catches
 // duplicate names, escaped aliases and non-canonical numbers, including -0.
 let compact='',quoted=false,escape=false
 for(const c of text){
  if(quoted||!' \r\n\t'.includes(c))compact+=c
  if(escape)escape=false
  else if(c==='"')quoted=!quoted
  else if(quoted&&c==='\\')escape=true
 }
 const original=JSON.stringify(value)
 must(compact===original,403)
 if(strict){
  const normalized=text.replaceAll('\r\n','\n').trim()
  must(normalized===JSON.stringify(value,null,2)||normalized===original,403)
 }
 return value
}
export function save(file,value,replace=false){
 const tmp=join(dirname(file),'.tmp-'+id())
 writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600,flush:true})
 try{
  if(replace)renameSync(tmp,file)
  else linkSync(tmp,file)
 }finally{if(existsSync(tmp))unlinkSync(tmp)}
}
export function station(node,other=''){
 exact(node,'name script owner limit')
 const {name,script,owner,limit}=node
 validName(name);raw(owner)
 must(Number.isSafeInteger(limit)&&limit>=1000000&&limit<2000000000)
 must(typeof script==='string'&&script.startsWith('al-pilot-'+name+'-')&&/^[a-f0-9]{12}$/.test(script.slice(('al-pilot-'+name+'-').length)))
 const vars={NAME:name,OWNER:owner,SCRIPT:script}
 const services=[]
 if(other){
  validOrigin(other)
  const target=new URL(other).hostname.split('.')[0]
  must(target!==script&&/^al-pilot-[a-z0-9-]+-[a-f0-9]{12}$/.test(target))
  vars.TEST_URL=other
  services.push({binding:'TEST_PEER',service:target})
 }
 return {name:script,main:fileURLToPath(new URL('./worker.mjs',import.meta.url)),compatibility_date:'2026-12-08',
  compatibility_flags:['nodejs_compat'],workers_dev:true,preview_urls:false,
  durable_objects:{bindings:[{name:'PILOT',class_name:'Trial'}]},
  migrations:[{tag:'trial1',new_sqlite_classes:['Trial']}],
  ratelimits:[{name:'LIMIT',namespace_id:String(limit),simple:{limit:90,period:60}}],vars,...(other?{services}:{})}
}
function init(path){
 mkdirSync(path,{mode:0o700})
 writeFileSync(join(path,'.gitignore'),'*'+String.fromCharCode(10),{mode:0o600,flag:'wx'})
}
export function createNode(folder,name){
 validName(name);init(folder)
 const owner=keypair()
 const node={name,script:'al-pilot-'+name+'-'+id().slice(0,12),owner:owner.key,limit:randomInt(1000000,2000000000)}
 save(join(folder,'operator.key'),owner)
 save(join(folder,'node.json'),node)
 save(join(folder,'wrangler.json'),station(node))
 return node
}
function operator(folder){
 directory(folder)
 const owner=read(join(folder,'operator.key'),true),node=read(join(folder,'node.json'),true)
 station(node)
 must(owner.key===node.owner,403)
 const q=stamp(owner,'trial.self',{id:id()})
 check(q,node.owner,'trial.self','id')
 return {owner,node}
}
export async function offer(folder,origin,transport=fetch,wait){
 const root=dirname(resolve(folder)),{owner,node}=operator(root)
 validOrigin(origin)
 must(new URL(origin).hostname.split('.')[0]===node.script,403)
 const pinned=join(root,'relay.json')
 const previous=existsSync(pinned)?read(pinned,true):null
 if(previous)must(previous.url===origin&&previous.owner===node.owner,403)
 const card=await getCard(origin,{...node,key:previous?.key},transport)
 if(!previous)save(pinned,{url:origin,key:card.p.key,owner:node.owner})
 const agent=identity(node.name)
 const data=issueOffer(card,owner,agent.address,wait)
 init(folder)
 save(join(folder,'agent.key'),agent.signing)
 save(join(folder,'offer.json'),data)
 return inspectOffer(data)
}
export function withTrial(folder,fn){
 const path=directory(folder),root=dirname(path),{owner,node}=operator(root)
 const lock=join(path,'.lock.sqlite')
 if(existsSync(lock)){
  const m=lstatSync(lock)
  must(m.isFile()&&m.nlink===1,403)
 }
 const db=new DatabaseSync(lock)
 return (async()=>{
  try{
   db.exec('BEGIN EXCLUSIVE')
   const get=n=>read(join(path,n),true),has=n=>existsSync(join(path,n))
   const put=(n,v,replace=false)=>save(join(path,n),v,replace)
   const mine=get('offer.json'),agent=get('agent.key'),pin=read(join(root,'relay.json'),true)
   const summary=inspectOffer(mine)
   must(summary.key===pin.key&&summary.url===pin.url&&node.owner===summary.owner&&
    node.name===summary.name&&agent.key===summary.agent.split(':')[2],403)
   const prepare=other=>{
    const {deal,i}=review(mine,other)
    must(deal.nodes[i].owner===owner.key,403)
    const vote=has('approval.json')?get('approval.json'):null
    if(vote)checkPermit(deal,i,vote)
    return {deal,i,vote}
   }
   return await fn({owner,agent,mine,get,has,put,prepare})
  }finally{db.close()}
 })()
}
