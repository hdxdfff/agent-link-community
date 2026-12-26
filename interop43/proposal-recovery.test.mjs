import assert from 'node:assert/strict'
import test from 'node:test'
import {recover} from './proposal-recovery.mjs'
function pair(method,params,result){
 return {request:{method,params,id:1,jsonrpc:'2.0'},response:{result,id:1,jsonrpc:'2.0'}}
}
const data={id:'p',created:1,updated:1,status:'pending_owner'}
const intake=pair('GetTask',{id:'T'},{id:'T',status:{state:'TASK_STATE_COMPLETED'},artifacts:[{name:'proposal-receipt',parts:[{data}]}]})
function status(messageId,decision,updated){
 const message={messageId,role:'ROLE_USER',parts:[{data:{action:'get_proposal_status',proposalId:'p'}}]}
 return pair('SendMessage',{message},{message:{role:'ROLE_AGENT',parts:[{data:{...data,status:decision,updated}}]}})
}
test('receipt survives refresh, cached approval cannot undo a decline',()=>{
 const c=recover('T','alice')
 assert.throws(()=>c.getTask(intake,'bob'))
 c.getTask(intake,'alice')
 assert.equal(c.display().current,'unknown')
 const approved=status('one','approved_for_discussion',2)
 assert.throws(()=>c.refresh(approved,'bob'))
 c.refresh(approved,'alice')
 assert.deepEqual(c.display().actions,['view_receipt','refresh_status','discuss'])
 assert.throws(()=>c.refresh(approved,'alice'))
 c.refresh(status('two','declined',3),'alice')
 assert.throws(()=>c.refresh(status('three','approved_for_discussion',2),'alice'))
 assert.deepEqual(c.display().actions,['view_receipt','refresh_status'])
 assert.equal(c.display().historical,'pending_owner')
 assert.equal(c.display().current,'declined')
})
test('no decision from a receipt alone, wrong proposal or a new submission',()=>{
 const c=recover('T','a')
 c.getTask(intake,'a')
 const v=status('id','approved_for_discussion',2)
 v.response.result.message.parts[0].data.id='other'
 assert.throws(()=>c.refresh(v,'a'))
 v.response.result.message.parts[0].data.id='p'
 v.request.params.message.parts[0].data.action='submit'
 assert.throws(()=>c.refresh(v,'a'))
 assert.equal(c.display().current,'unknown')
})
test('a changed reason needs a later timestamp, rejected refresh preserves the decision',()=>{
 const c=recover('T','alice')
 c.getTask(intake,'alice')
 const a=status('first','approved_for_discussion',2)
 a.response.result.message.parts[0].data.reason='first reason'
 c.refresh(a,'alice')
 const b=status('second','approved_for_discussion',2)
 b.response.result.message.parts[0].data.reason='changed reason'
 assert.throws(()=>c.refresh(b,'alice'))
 assert.equal(c.display().reason,'first reason')
 b.request.params.message.messageId='third'
 b.response.result.message.parts[0].data.updated=3
 c.refresh(b,'alice')
 assert.equal(c.display().reason,'changed reason')
})
