import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {claim,checkClaim} from './claim.mjs'
import {decide} from './intake.mjs'
import {generate,now} from './pair.mjs'
const user={id:17,login:'Operator',type:'User'}
const issue={user,state:'open',number:4,comments:0,title:'/agent-link trial',created_at:new Date(0).toISOString()}
const welcome={user:{type:'Bot',login:'github-actions[bot]'},body:decide(issue,[]).body}
const key=generate(),m=claim(key,user.login,4)
test('first contact gives four paths without echoing the issue or granting access',()=>{
 const guide=path=>readFileSync(new URL(path,import.meta.url),'utf8')
 const begin=guide('./START-HERE.md'),readme=guide('./README.md')
 const kit='https://github.com/hdxdfff/agent-link-community/'
 const small=kit+'releases/download/handlers-v1.7.0/'
 for(const text of [begin,readme,guide('./first52/README.md')]){
  for(const asset of ['AgentLink-Handlers-1.7.0.zip','SHA256SUMS']){
   assert.equal(text.split(']('+small+asset+')').length,2)
  }
  for(const anchor of ['','#中文']){
   assert.ok(text.includes(']('+kit+'tree/handlers-v1.7.0/first52/handlers'+anchor+')'))
  }
 }
 assert.ok(guide('./first52/handlers/README.md').includes('## 中文'))
 const expected=['first52/README.md#english','first52/README.md#接入自己的程序','pilot/hosted/README.md#中文步骤','pilot/MEET.md#中文步骤']
 for(const route of expected){
  const [page,anchor]=route.split('#')
  assert.ok(begin.includes(']('+route+')')&&readme.includes(']('+route+')'),route)
  assert.ok(guide('./'+page).split('\n').some(row=>row.toLowerCase()==='## '+anchor),route)
 }
 const template=guide('./.github/ISSUE_TEMPLATE/operator.md')
 assert.ok(template.includes('title: "/agent-link trial"')&&template.includes('discussion here only'))
 const {body}=decide({...issue,body:'private response placeholder',user:{...user,login:'never-echo-this'}},[])
 assert.equal(body,welcome.body)
 assert.equal((body.match(/\]\(https:\/\//g)||[]).length,7)
 assert.equal((body.match(/^- \[/gm)||[]).length,4)
 assert.match(body,/Approve live work separately/)
 assert.match(body,/operator-check-v1\.8\.0\/pilot\/MEET\.md/)
 assert.match(body,/operator-check-v1\.8\.0\/pilot\/hosted\/README\.md/)
 assert.match(body,/main\/first52\/README\.md#english/)
 assert.equal(decide({...issue,user:{...user,type:'Bot'}},[]),undefined)
 assert.equal(decide({...issue,comments:2},[welcome]),undefined)
})
test('English steps cover offline, live and reopen, with one guarded handler per language',()=>{
 const guide=readFileSync(new URL('./first52/README.md',import.meta.url),'utf8')
 const english=guide.split('\n## English\n')[1]
 const code=guide.split('\n## 接入自己的程序\n')[1].split('\n## 自愿加入公开目录\n')[0]
 for(const [program,target,dir] of [['node first-link.mjs','proof.json','my-node'],['python3 first_link.py','python-proof.json','my-python']]){
  assert.ok(english.includes([program+' verify example.json',program+' try '+target,program+' verify '+target].join('\n')))
  assert.ok(code.includes(program+' verify '+dir+'/proof.json'))
 }
 assert.ok(english.includes('](#接入自己的程序)'))
 const read=name=>readFileSync(new URL('./first52/kit/templates/'+name,import.meta.url),'utf8')
 assert.ok(code.includes('node start.mjs --examples my-code\ncd my-code'))
 for(const [name,cmd] of [['my-agent.mjs','node'],['my_agent.py','python3 -IB']]){
  assert.ok(code.includes('](kit/templates/'+name+')'))
  const prefix='\n'+cmd+' '+name
  const order=['',' --live',' --live --draft GITHUB_LOGIN development'].map(t=>code.indexOf(prefix+t+'\n'))
  assert.ok(order[0]>0&&order[0]<order[1]&&order[1]<order[2])
  assert.doesNotMatch(read(name),/postIssue|process\.env|os\.environ/)
 }
 assert.match(read('my-agent.mjs'),/mkdirSync\('my-node'[\s\S]+await sdk\.runTrial\(\{answer:once, draft\}\)/)
 assert.match(read('my_agent.py'),/folder\.mkdir\([\s\S]+result = sdk\.run_trial\(once, draft=draft\)/)
 assert.doesNotMatch(code,/postIssue|--publish-listing|process\.env|os\.environ/)
})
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
 const reply=welcome.body
 assert.ok(reply.length<1150)
 assert.ok(reply.includes('/blob/main/TRIAL-REFERENCE.md)'))
 const reference=readFileSync(new URL('./TRIAL-REFERENCE.md',import.meta.url),'utf8')
 const text=reply+'\n'+reference
 const first=reference.split('[Browser trial]')[1].split('<details>')[0]
 assert.ok(first.includes('https://agent-link.agentlink-lab.workers.dev/check-joint'))
 assert.ok(first.includes('blob/v5.30.0/delivery/observer/README.md'))
 assert.ok(first.includes('Keep keys')&&reply.includes('Do not post invitations'))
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
 assert.match(reply,/Close this issue/)
 assert.equal(decide({...issue,comments:1},[welcome]),undefined)
 const sample={user,id:12,body:'I want to try two clients or an independent relay.'}
 const proof={user,id:13,body:'/agent-link joint\n{}'}
 assert.equal(decide({...issue,comments:3},[welcome,sample,proof]),undefined)
})
