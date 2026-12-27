// No listener. Only this process can open the visitor's SQLite relay. Distinct
// per-profile lock and data databases let signed progress survive a hard exit.
import {DatabaseSync} from 'node:sqlite'
import {lstatSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {check,exact,id,must,now,proof,raw,stamp} from '../mesh/wire.mjs'
import {Trial} from './worker.mjs'
import {checkView} from './client.mjs'
import {localID,localVisit,validName} from './protocol.mjs'

export function checkLocal(node){
 exact(node,'local name owner key')
 must(node.local===true&&node.key!==node.owner,403)
 validName(node.name);raw(node.owner);raw(node.key)
}
function validate(path,optional=false){
 const s=lstatSync(path,{throwIfNoEntry:false})
 if(!s&&optional)return
 must(s&&s.isFile()&&s.nlink===1&&(process.platform==='win32'||!(s.mode&0o077)),403)
}
function store(dir,node,create=false){
 const path=join(dir,'visitor.sqlite')
 if(create)writeFileSync(path,'',{flag:'wx',mode:0o600})
 validate(path)
 for(const suffix of ['-journal','-shm','-wal'])validate(path+suffix,true)
 const db=new DatabaseSync(path,{allowExtension:false})
 try{
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL')
  if(!create){
   checkLocal(node)
   // Missing state must never become a different identity with a fresh ledger.
   must(db.prepare('SELECT COUNT(*) n FROM self').get().n===1,403)
   for(const table of ['cases','used'])must(db.prepare("SELECT 1 FROM sqlite_master WHERE name=? AND type='table'").get(table),403)
  }
  const storage={sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})}}
  const relay=new Trial({storage},{NAME:node.name,OWNER:node.owner,LOCAL_VISITOR:true})
  const origin=localID(relay.key.key)
  if(!create){
   must(node.key===relay.key.key,403)
   const test=stamp(relay.key,'trial.self',{id:id()})
   check(test,node.key,'trial.self','id')
  }
  return {db,relay,origin}
 }catch(e){db.close();throw e}
}
export function initializeLocal(dir,name,owner){
 const node={local:true,name,owner}
 const {db,relay}=store(dir,node,true)
 try{
  node.key=relay.key.key
  checkLocal(node)
  writeFileSync(join(dir,'visitor.lock'),'',{flag:'wx',mode:0o600})
  return node
 }finally{db.close()}
}
export function localCard(dir,node){
 const {db,relay,origin}=store(dir,node)
 try{return stamp(relay.key,'trial.local.card',{operator:node.owner,origin,name:node.name,at:now()})}
 finally{db.close()}
}
export function verifyLocalStore(dir,node){
 // Check the persisted key and ledger before slot pickup or approval.
 // A missing, uninitialized or unrelated database is never repaired here.
 store(dir,node).db.close()
}
export function visitorLock(dir){
 const path=join(dir,'visitor.lock')
 validate(path)
 const db=new DatabaseSync(path,{allowExtension:false})
 try{db.exec('BEGIN EXCLUSIVE');return db}
 catch(e){db.close();throw e}
}
export async function localControl(dir,node,deal,i,q){
 must(deal.protocol===localVisit&&i!==deal.host,403)
 const n=deal.nodes[i]
 must(n.key===node.key&&n.owner===node.owner&&n.url===localID(node.key),403)
 const p=check(q,n.owner,'trial.admin','at id op code side body')
 must(p.side===i&&p.code===deal.code,403)
 const {db,relay,origin}=store(dir,node)
 try{
  relay.expire()
  const message=await relay.control(q,origin)
  return checkView(proof(message,node.key,'proof',q),deal,i)
 }finally{db.close()}
}
