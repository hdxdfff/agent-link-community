import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {verifyClosedConversation} from '../talk/closed.mjs'
import {main} from './agent-link-mcp.mjs'
import {closed} from './mcp-closed.mjs'
import sample from '../python/agentlink_messenger/sample-contact-talk.json' with {type:'json'}

// This vector is signed by test relays. It must never pass the public binding.
const options=()=>({pins:{link:{key:'2etKuANH7wIobn_Ga9Lb8F4Lpn0wJSjFJl2XUvwZsBQ'},
 summit:{key:'yfDF5QHgWss4_dhOjve1b3KV39mFkb4CjyvPQfzIan0'}},
 conversationCode:sample.codes.conversation_code})
const packet=k=>Buffer.from(JSON.stringify(sample[k]))
const doc=()=>({owner:packet('owner'),requester:packet('requester'),revocations:[packet('first'),packet('second')]})
const check=(r=doc(),opts=options())=>verifyClosedConversation(r,opts)
function folder(t){
 const p=mkdtempSync(join(tmpdir(),'mcp-history-'))
 t.after(()=>rmSync(p,{force:true,recursive:true}))
 return p
}

test('the paired summary reports only signed history, without model, introduction or present authority',async()=>{
 const report=await check()
 assert.deepEqual(report,{scope:'closed-conversation',verified:true,paired:true,code:sample.codes.conversation_code,
  approved:3,confirmed:3,conversationSignatures:38,revocationSignatures:4,introductionVerified:false,
  modelVerified:false,independentOperatorsVerified:false,currentGrantChecked:false,authorization:'none'})
 assert(Object.isFrozen(report))
 const reversed=doc()
 reversed.revocations.reverse()
 assert.deepEqual(await check(reversed),report)
})
test('closing exports and relay trust cannot be replaced during async verification',async()=>{
 const files=doc(),opts=options(),result=check(files,opts)
 for(const item of [files.owner,files.requester,...files.revocations])item.fill(0)
 opts.pins.summit.key=opts.pins.link.key
 opts.conversationCode='0'.repeat(64)
 assert.equal((await result).code,sample.codes.conversation_code)
})
test('partial, duplicated, reordered or mismatched evidence cannot authorize a match',async()=>{
 const d=doc()
 for(const revocations of [[],d.revocations.slice(1),[d.revocations[1],d.revocations[1]],[...d.revocations,packet('first')]])
  await assert.rejects(check({...d,revocations}))
 await assert.rejects(check({...d,owner:d.requester,requester:d.owner}))
 for(const conversationCode of [undefined,'','0'.repeat(64),sample.codes.guest_code,sample.codes.conversation_code.slice(0,8)])
  await assert.rejects(check(d,{...options(),conversationCode}))
 const requester=structuredClone(sample.requester)
 requester.pairs.pop()
 await assert.rejects(check({...d,requester:JSON.stringify(requester)}))
 const other=structuredClone(sample.first)
 other.query.p.rev++
 await assert.rejects(check({...d,revocations:[JSON.stringify(other),d.revocations[1]]}))
 const invalid=d.owner.toString().replace('{"plan":','{"plan":0,"plan":')
 assert.notEqual(invalid,d.owner.toString())
 await assert.rejects(check({...d,owner:invalid}))
})
test('the public command has no test pin option and refuses invalid or oversized inputs offline',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 const base=folder(t)
 const files=['owner','requester','first','second'].map(k=>{
  const p=join(base,k+'.json')
  writeFileSync(p,packet(k))
  return p
 })
 const code=options().conversationCode
 await assert.rejects(closed(code,...files))
 await assert.rejects(main(['check','pair',code,...files,'--pins','test']))
 await assert.rejects(main(['check','pair',code,...files.slice(0,-1)]))
 writeFileSync(files[0],Buffer.alloc(76001))
 await assert.rejects(main(['check','pair',code,...files]))
 await assert.rejects(closed(code,base,...files.slice(1)))
 assert.equal(fetch.mock.callCount(),0)
})
test('one-shot check cannot issue or revoke a grant or invoke a write tool',async t=>{
 const base=folder(t),fresh=join(base,'fresh')
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 for(const mode of ['allow','close','exchange','status','check'])
  await assert.rejects(main(['check',mode,fresh]))
 assert(!existsSync(fresh))
 const example=fileURLToPath(new URL('./example.json',import.meta.url))
 const v=await main(['check','review',example])
 assert(v.verified&&v.signatures===10&&v.authorization==='none')
 await main(['allow',fresh])
 const status=await main(['check','serve',fresh])
 assert.equal(status.state,'ready')
 assert(!existsSync(join(fresh,'claim')))
 await main(['close',fresh])
 assert.equal((await main(['check','serve',fresh])).state,'closed')
 assert.equal(fetch.mock.callCount(),0)
})

test('both client snippets use absolute paths, keep one binding and never call out',async t=>{
 const dir=folder(t)
 const service=join(dir,'one space — 试跑.json')
 const {readFileSync}=await import('node:fs')
 writeFileSync(service,readFileSync(new URL('./example.json',import.meta.url)))
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 const config=async client=>{
  let code
  const log=t.mock.method(console,'log',text=>{code=text})
  try{await main(['config',client,'review',service])}finally{log.mock.restore()}
  return code
 }
 const toml=await config('codex'),json=JSON.parse(await config('claude'))
 const {command,args}=json.mcpServers.agent_link
 assert.equal(command,process.execPath)
 assert.deepEqual(args.slice(1),['review',service])
 assert(args[0].endsWith('agent-link-mcp.mjs'))
 assert.deepEqual(JSON.parse(toml.split('\n')[2].slice(7)),args)
 assert.equal(JSON.parse(toml.split('\n')[1].slice(10)),command)
 for(const bad of [['other','review',service],['claude','review',dir],['codex','allow',join(dir,'absent')],
  ['codex','review',service,'serve',dir],['claude','close',dir]])
  await assert.rejects(main(['config',...bad]))
 assert(!existsSync(join(dir,'absent')))
 assert.equal(fetch.mock.callCount(),0)
})
