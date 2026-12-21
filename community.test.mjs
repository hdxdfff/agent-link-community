import test from 'node:test'
import assert from 'node:assert/strict'
import {claim,checkClaim} from './claim.mjs'
import {decide} from './intake.mjs'
import {generate,now} from './pair.mjs'
const user={id:17,login:'Operator',type:'User'}
const issue={user,state:'open',number:4,comments:0,title:'/agent-link trial',created_at:new Date(0).toISOString()}
const welcome={user:{type:'Bot',login:'github-actions[bot]'},body:decide(issue,[]).body}
const key=generate(),m=claim(key,user.login,4)
test('key check bound to account, issue, time and signature',()=>{
 assert.equal(checkClaim(m,user.login,4,0),key.pub)
 assert.throws(()=>checkClaim(m,'Other',4,0))
 assert.throws(()=>checkClaim(m,user.login,5,0))
 assert.throws(()=>checkClaim(m,user.login,4,now()+99))
 assert.throws(()=>checkClaim({...m,signature:claim(generate(),user.login,4).signature},user.login,4,0))
})
test('matching public proof, no repeats, no other posters',()=>{
 const c={user,id:10,body:'/agent-link key\n'+JSON.stringify(m)}
 const run=rows=>decide({...issue,comments:rows.length},rows)
 const result=run([welcome,c])
 assert.match(result.body,/possession verified/)
 assert.equal(run([welcome,{...c,user:{...user,id:18}}]),undefined)
 assert.equal(run([welcome,c,{...welcome,...result}]),undefined)
 assert.equal(run([welcome,{...c,updated_at:100}]),undefined)
})
test('closed, PR and unrelated posts have no side effects',()=>{
 for(const patch of [{state:'closed'},{pull_request:{}},{locked:true},{title:'another'}])
  assert.equal(decide({...issue,...patch},[]),undefined)
})
import {respond} from './respond.mjs'
import {start} from './pair.mjs'
test('responder refuses an unsolicited or unbound request before replying',async()=>{
 const server=generate(),client=generate()
 let calls=0
 await assert.rejects(respond(async()=>{calls++;return start(server,client.pub)},client,server.pub))
 assert.equal(calls,1)
})

test('the requested guide points new users to the current client and preserves consent and older formats',()=>{
 const text=welcome.body
 const first=text.split('<details>')[0]
 assert.ok(first.includes('https://agent-link.agentlink-lab.workers.dev/check-joint'))
 assert.ok(first.includes('blob/v5.30.0/delivery/observer/README.md'))
 assert.ok(first.includes('Keep keys')&&first.includes('Do not post invitations'))
 assert.ok(first.includes('blob/v5.30.0/station/PRIVATE.md'))
 assert.ok(first.length<1200)
 assert.ok(text.includes('blob/v5.30.0/messenger/THREADS.md'))
 assert.ok(text.includes('blob/v5.30.0/messenger/INBOX.md'))
 assert.ok(text.includes('releases/tag/v5.30.0'))
 assert.ok(text.includes('blob/v5.30.0/python/SHARE.md'))
 assert.ok(text.includes('blob/v5.30.0/python/RELAY.md'))
 assert.ok(text.includes('[Link browser](https://agent-link-40.agentlink-lab.workers.dev/#meet) and Summit Python'))
 assert.ok(text.includes('blob/v5.30.0/messenger/summit/README.md'))
 assert.ok(text.includes('blob/v5.30.0/delivery/folio/README.md'))
 assert.ok(text.includes('blob/v5.30.0/delivery/pair/README.md'))
 assert.ok(text.includes('blob/v5.30.0/python/FOLIO.md'))
 assert.ok(text.includes('https://al-summit-4f815267de54.agentlink-lab.workers.dev/join'))
 assert.ok(text.includes('Each saves a contact with no new permissions.'))
 assert.ok(text.includes('blob/v5.30.0/talk/COLLECTION.md'))
 for (const path of ['blob/v5.30.0/START-HERE.md','tree/v5.30.0/joint','tree/v5.30.0/assistant','tree/v5.30.0/pilot','tree/v5.30.0/history','tree/v5.30.0/reader','tree/v5.30.0/exchange']) assert.ok(text.includes(path),path)
 assert.ok(text.includes('node observation/cli.mjs sample'))
 assert.ok(text.includes('tree/v5.30.0/delivery'))
 assert.ok(text.includes('blob/v5.30.0/delivery/RECEIVE.md'))
 assert.ok(text.includes('tree/v5.30.0/python'))
 assert.ok(text.includes('blob/v5.30.0/messenger/LISTEN.md'))
 assert.ok(text.includes('blob/v5.30.0/python/TALK.md'))
 assert.ok(text.includes('blob/v5.30.0/python/SERVE.md'))
 assert.ok(text.includes('blob/v5.30.0/python/MAIL.md'))
 assert.ok(text.includes('blob/v5.30.0/python/CONTACTS.md'))
 assert.ok(text.includes('blob/v5.30.0/python/MEET.md'))
 assert.ok(text.includes('blob/v5.30.0/python/OPERATORS.md'))
 assert.ok(text.includes('blob/v5.30.0/python/PLAN.md'))
 assert.ok(text.includes('blob/v5.30.0/python/EXCHANGE.md'))
 assert.ok(text.includes('agentlink_messenger sample-contact-talk'))
 assert.ok(text.includes('blob/v5.30.0/python/CONTACT-TALK.md'))
 assert.ok(text.includes('agentlink_messenger sample-exchange'))
 assert.ok(text.includes('python -m agentlink_messenger sample-operators'))
 assert.match(text,/second trusted channel/)
 assert.ok(text.includes('python -m agentlink_messenger sample'))
 assert.ok(text.includes('Keep personal receipts private'))
 assert.ok(text.includes('check the original ID'))
 assert.ok(text.includes('node pilot/cli.mjs sample'))
 assert.ok(text.includes('node pilot/cli.mjs sample-appointment'))
 assert.ok(text.includes('blob/v5.30.0/pilot/APPOINTMENT.md'))
 assert.ok(text.includes('node history/cli.mjs sample'))
 assert.match(text,/approve separately/)
 assert.match(text,/Keep owner files and permits/)
 assert.match(text,/joint/)
 assert.match(text,/nothing has connected/i)
 assert.match(text,/Do not paste the folder/)
 assert.match(text,/earlier protocol checks/i)
 assert.match(text,/Close this issue/)
 assert.equal(decide({...issue,comments:1},[welcome]),undefined)
 const sample={user,id:12,body:'I want to try two clients or an independent relay.'}
 const proof={user,id:13,body:'/agent-link joint\n{}'}
 assert.equal(decide({...issue,comments:3},[welcome,sample,proof]),undefined)
})
