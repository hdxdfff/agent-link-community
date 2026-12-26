// Offline, read-only A2A proposal recovery. Supply the authenticated account
// from local client state, never from an untrusted message or an artifact.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
function requireThat(ok){if(!ok)throw Error('unbound or stale recovery evidence')}
function one(items){requireThat(Array.isArray(items)&&items.length===1);return items[0]}
function pair(x,method){
 const {request:q,response:r}=x
 requireThat(q.jsonrpc==='2.0'&&r.jsonrpc==='2.0'&&q.method===method&&q.id!=null&&q.id===r.id&&r.result&&!r.error)
 return [q.params,r.result]
}
export function recover(taskId,account){
 requireThat(typeof taskId==='string'&&taskId&&typeof account==='string'&&account)
 let receipt,current
 const seen=new Set()
 return {
  getTask(x,owner){
   requireThat(owner===account&&!receipt)
   const [q,t]=pair(x,'GetTask')
   requireThat(q.id===taskId&&t.id===taskId&&t.status.state==='TASK_STATE_COMPLETED')
   const a=one(t.artifacts),d=one(a.parts).data
   requireThat(a.name==='proposal-receipt'&&typeof d.id==='string'&&d.id&&d.status==='pending_owner'&&Number.isSafeInteger(d.updated))
   receipt=structuredClone(d)
  },
  refresh(x,owner){
   requireThat(owner===account&&receipt)
   const [q,r]=pair(x,'SendMessage'),m=q.message,data=one(m.parts).data
   requireThat(m.role==='ROLE_USER'&&data.action==='get_proposal_status'&&data.proposalId===receipt.id)
   requireThat(typeof m.messageId==='string'&&m.messageId&&!seen.has(m.messageId))
   const next=one(r.message.parts).data
   requireThat(r.message.role==='ROLE_AGENT'&&next.id===receipt.id&&next.created===receipt.created&&
    ['pending_owner','approved_for_discussion','declined'].includes(next.status)&&Number.isSafeInteger(next.updated))
   requireThat(next.updated>=(current||receipt).updated&&(!current||next.updated!==current.updated||next.status===current.status&&next.reason===current.reason))
   seen.add(m.messageId)
   current=structuredClone(next)
  },
  display(){
   requireThat(receipt)
   const actions=['view_receipt','refresh_status']
   if(current?.status==='approved_for_discussion')actions.push('discuss')
   return {task:'TASK_STATE_COMPLETED',historical:receipt.status,current:current?.status??'unknown',reason:current?.reason??'',actions}
  }
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const v=JSON.parse(readFileSync(process.argv[2],'utf8'))
 const owner='fictional/local',client=recover(v.initialTaskId,owner)
 client.getTask(v.exchanges[0],owner);client.refresh(v.exchanges[1],owner)
 console.log(JSON.stringify(client.display()))
}
