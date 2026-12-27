import {DatabaseSync} from 'node:sqlite'
import {existsSync,lstatSync,mkdirSync,writeFileSync,renameSync,linkSync,unlinkSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomInt} from 'node:crypto'
import {exact,must,raw,stamp,check,id,keypair} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'
import {getCard,review} from './client.mjs'
import {localID,localVisit,validName,validOrigin,issueOffer,inspectOffer,checkPermit} from './protocol.mjs'
import {initializeLocal,checkLocal,localCard,localControl,visitorLock,verifyLocalStore} from './visitor.mjs'
import {read} from './read.mjs'
import {ownLink} from './meet.mjs'
export {read}

export function directory(folder){
 const d=lstatSync(folder)
 must(d.isDirectory()&&(process.platform==='win32'||!(d.mode&0o077)),403)
 return resolve(folder)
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
export function createVisitor(folder,name){
 validName(name);init(folder)
 const owner=keypair()
 const node=initializeLocal(folder,name,owner.key)
 save(join(folder,'operator.key'),owner)
 save(join(folder,'node.json'),node)
 save(join(folder,'relay.json'),{url:localID(node.key),key:node.key,owner:node.owner})
 return node
}
function operator(folder){
 directory(folder)
 const owner=read(join(folder,'operator.key'),true),node=read(join(folder,'node.json'),true)
 if(node.local===true)checkLocal(node)
 else station(node)
 must(owner.key===node.owner,403)
 const q=stamp(owner,'trial.self',{id:id()})
 check(q,node.owner,'trial.self','id')
 return {owner,node}
}
function localPin(root,node){
 const pin=read(join(root,'relay.json'),true)
 exact(pin,'url key owner')
 must(pin.url===localID(node.key)&&pin.key===node.key&&pin.owner===node.owner,403)
 return pin
}
export function offerFromLocal(folder,hostOrigin){
 const root=dirname(resolve(folder)),{owner,node}=operator(root)
 checkLocal(node);validOrigin(hostOrigin)
 const lock=visitorLock(root)
 try{
  localPin(root,node)
  const card=localCard(root,node)
  return saveOffer(folder,node,owner,card,0,hostOrigin)
 }finally{lock.close()}
}
export async function offer(folder,origin,transport=fetch,wait,forLocal=false){
 const root=dirname(resolve(folder)),{owner,node}=operator(root)
 must(!node.local&&(!forLocal||wait>0),403)
 validOrigin(origin)
 must(new URL(origin).hostname.split('.')[0]===node.script,403)
 const pinned=join(root,'relay.json')
 const previous=existsSync(pinned)?read(pinned,true):null
 if(previous)must(previous.url===origin&&previous.owner===node.owner,403)
 const card=await getCard(origin,{...node,key:previous?.key},transport)
 if(!previous)save(pinned,{url:origin,key:card.p.key,owner:node.owner})
 return saveOffer(folder,node,owner,card,wait,forLocal?origin:undefined)
}
function saveOffer(folder,node,owner,card,wait,hostEndpoint){
 const agent=identity(node.name)
 const data=issueOffer(card,owner,agent.address,wait,hostEndpoint)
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
 const db=node.local?visitorLock(root):new DatabaseSync(lock)
 return (async()=>{
  try{
   if(!node.local)db.exec('BEGIN EXCLUSIVE')
   const get=n=>read(join(path,n),true),has=n=>existsSync(join(path,n))
   const put=(n,v,replace=false)=>save(join(path,n),v,replace)
   const mine=get('offer.json'),agent=get('agent.key')
   const pin=node.local?localPin(root,node):read(join(root,'relay.json'),true)
   if(node.local)verifyLocalStore(root,node)
   const summary=inspectOffer(mine)
   must(summary.key===pin.key&&summary.url===pin.url&&node.owner===summary.owner&&
    node.name===summary.name&&agent.key===summary.agent.split(':')[2],403)
   const prepare=other=>{
    if(has('meeting.json')){
     const selected=get('meeting.json')
     exact(selected,'from to')
     must(ownLink(mine).line===selected.from&&ownLink(other).line===selected.to,403)
    }
    const {deal,i}=review(mine,other)
    must(deal.nodes[i].owner===owner.key,403)
    must((node.local===true)===(deal.protocol===localVisit&&i!==deal.host),403)
    const vote=has('approval.json')?get('approval.json'):null
    if(vote)checkPermit(deal,i,vote)
    return {deal,i,vote}
   }
   const control=node.local?(deal,i,q)=>localControl(root,node,deal,i,q):undefined
   return await fn({owner,agent,mine,get,has,put,prepare,control})
  }finally{db.close()}
 })()
}
