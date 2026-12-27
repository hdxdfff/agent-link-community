// Disposable test relay. The supervisor connects two private IPC pipes.
// There is no listener, DNS lookup, public service or imported key file.
import {DatabaseSync} from 'node:sqlite'
import {Trial} from '../worker.mjs'
import {must} from '../../mesh/wire.mjs'

const [name,owner,peer,fault]=process.argv.slice(2)
must(process.send&&['cedar','pine'].includes(name)&&['cedar','pine'].includes(peer)&&peer!==name)
const url=n=>'https://lab-'+n+'.case27.workers.dev'
globalThis.fetch=()=>{throw Error('Network disabled')}
process.umask(0o077)
const db=new DatabaseSync(name+'.sqlite')
db.exec('PRAGMA synchronous=FULL')
const storage={sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})}}
let seq=0
const waiting=new Map()
const relay=new Trial({storage},{
 NAME:name,SCRIPT:'lab-'+name,OWNER:owner,TEST_URL:url(peer),
 TEST_PEER:{fetch:async(path,init)=>{
  must(path===url(peer)+'/v1/pilot/hop'&&init.method==='POST')
  const id=++seq
  return new Promise(resolve=>{
   waiting.set(id,resolve)
   process.send({type:'hop',id,body:init.body})
  })
 }}
})
process.on('disconnect',()=>{db.close();process.exit(0)})
process.on('message',async m=>{
 if(m.type==='reply'){
  const done=waiting.get(m.id)
  must(done)
  waiting.delete(m.id)
  done(new Response(m.body,{status:m.status}))
  return
 }
 must(m.type==='request'&&['card','admin','hop'].includes(m.route))
 const reply=await relay.fetch(new Request(url(name)+'/v1/pilot/'+m.route,m.route==='card'?{}:{
  method:'POST',headers:{'content-type':'application/json'},body:m.body
 }))
 if(fault==='stop-after-ack'&&m.route==='hop'&&JSON.parse(m.body).p.mode==='ack'&&reply.ok){
  const rows=db.prepare("SELECT phase FROM cases").all()
  must(rows.length===1&&rows[0].phase==='complete')
  // SQLite has committed the visitor's completion. Intentionally lose the
  // response, without db.close() and without sending the HTTP body on IPC.
  process.exit(72)
 }
 process.send({type:'answer',id:m.id,status:reply.status,body:await reply.text()})
})
process.send({type:'ready'})
