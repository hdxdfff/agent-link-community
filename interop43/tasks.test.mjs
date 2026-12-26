import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,tick,callback} from './tasks.mjs'
import {hash} from '../federation/wire.mjs'
import {rest} from './routes.mjs'
const input=(n=1)=>({message:{messageId:String(n),role:'ROLE_USER',parts:[{text:'Synthetic 📨'}]},configuration:{returnImmediately:true}})
function setup(){
 const db={rows:[]}
 const call=(method,p={},at=1000)=>apply(db,method,p,at)
 const {id}=call('SendMessage',input()).result.task
 return {call,id,db}
}
const fails=(fn,code)=>assert.throws(fn,e=>e.code===code)
test('deduplication, delayed completion, hidden payload and cross-trial isolation',()=>{
 const {call,id,db}=setup()
 assert.equal(call('SendMessage',input()).result.task.id,id)
 assert(!JSON.stringify(db).includes('Synthetic'))
 const changed=input();changed.message.parts[0].text='changed'
 fails(()=>call('SendMessage',changed),-32602)
 fails(()=>setup().call('GetTask',{id}),-32001)
 tick(db,15999)
 assert(!call('GetTask',{id}).result.artifacts)
 tick(db,16000)
 const t=call('GetTask',{id}).result
 assert.equal(t.artifacts[0].parts[0].text,hash('Synthetic 📨'))
 assert.deepEqual(t,call('SendMessage',input()).result.task)
 fails(()=>call('SubscribeToTask',{id}),-32004)
 fails(()=>call('CancelTask',{id}),-32002)
})
test('task stream follows subscription and cancellation cannot resurrect a job',()=>{
 const {id,call,db}=setup()
 assert.equal(call('SubscribeToTask',{id}).follow,id)
 const response=call('SendStreamingMessage',input(2))
 assert.deepEqual(response.frames.map(e=>Object.keys(e)[0]),['task','artifactUpdate','statusUpdate'])
 const stop=call('CancelTask',{id}).result
 tick(db,30000)
 assert.equal(stop.status.state,'TASK_STATE_CANCELED')
 assert.deepEqual(stop,call('GetTask',{id}).result)
})
test('one controlled callback per task, no credentials, no third party URL or cross-trial delete',()=>{
 const {id,call,db}=setup()
 const create=p=>call('CreateTaskPushNotificationConfig',{taskId:id,url:callback,...p}).result
 for(const patch of [{url:'https://example.org/'},{authentication:{}},{token:'unknown'},{id:'a/b'}])
  fails(()=>create(patch),-32602)
 const config=create({})
 fails(()=>create({}),-32004)
 assert.deepEqual(call('GetTaskPushNotificationConfig',config).result,config)
 assert.deepEqual(call('ListTaskPushNotificationConfigs',{taskId:id}).result.configs,[config])
 fails(()=>setup().call('DeleteTaskPushNotificationConfig',config),-32001)
 call('CancelTask',{id})
 assert.equal(db.rows[0].outbox.task.status.state,'TASK_STATE_CANCELED')
 call('DeleteTaskPushNotificationConfig',config)
 assert.equal(db.rows[0].outbox,null)
 fails(()=>call('GetTaskPushNotificationConfig',config),-32001)
})
test('bounded trial and pagination, no raw history, no unknown method fallback',()=>{
 const {call}=setup()
 for(let n=2;n<=16;n++)call('SendMessage',input(n))
 fails(()=>call('SendMessage',input(17)),-32004)
 const list=p=>call('ListTasks',p).result
 const a=list({pageSize:9}),b=list({pageSize:9,pageToken:a.nextPageToken})
 assert.equal(a.totalSize,16)
 assert.equal(b.nextPageToken,'')
 assert.equal(new Set([...a.tasks,...b.tasks].map(x=>x.id)).size,16)
 for(const p of [{pageSize:0},{pageSize:101},{pageToken:'stale'},{historyLength:-1},{status:'invalid'}])
  fails(()=>list(p),-32602)
 fails(()=>call('constructor'),-32601)
})
test('REST route conflicts and ambiguous receipt media fail before task creation',()=>{
 const q=new URLSearchParams('pageSize=2&includeArtifacts=true')
 assert.deepEqual(rest('/tasks','GET',q,{}),{method:'ListTasks',params:{pageSize:2,includeArtifacts:true}})
 fails(()=>rest('/tasks/abc:cancel','POST',[],{id:'def'}),-32602)
 const {call}=setup(),v=input(3)
 v.message.parts[0].data={}
 fails(()=>call('SendMessage',v),-32005)
})
