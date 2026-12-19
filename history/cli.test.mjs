import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {history} from './sdk.mjs'
import {command,printable,main} from './cli.mjs'
const transport=w=>(url,opt)=>w.transport(url,{...opt,headers:{...opt.headers,'content-length':String(Buffer.byteLength(opt.body))}})
test('the bundled two-direction read receipt can be audited without a browser or network',async()=>{
 const v=await main(['sample'])
 assert.equal(v.verifiedSignatures,12)
 assert.equal(v.from,'link');assert.equal(v.to,'summit')
 assert.equal(v.records.length,2)
 assert.deepEqual(v.records.map(x=>x.side).sort(),['received','sent'])
})
test('CLI review is bound to this owner, peer and grant revision',async t=>{
 const w=world(t)
 const [a,b]=w.mailbox,[me,peer]=w.addresses
 await a.allow(peer,['text'],1);await b.allow(me,['text'],1)
 const api=history(w.agents[0],peer,w.pins,transport(w))
 const ask=(...args)=>command(api,me,peer,args)
 const off=await ask('status')
 assert.equal(off.mode,'off')
 await assert.rejects(ask('enable','yes'),{status:409})
 await assert.rejects(command(api,peer,me,['enable',off.review]),{status:409})
 await a.allow(peer,['text'],1)
 await assert.rejects(ask('enable',off.review),{status:409})
 const fresh=await ask('status')
 const on=await ask('enable',fresh.review)
 assert.equal(on.nextAction,'disable')
 assert.equal(on.mode,'on')
 await assert.rejects(ask('disable',fresh.review),{status:409})
 assert.equal((await ask('disable',on.review)).mode,'off')
})
test('CLI metadata is the default, message controls are escaped and malformed cursors are rejected',async t=>{
 const w=world(t)
 const [a,b]=w.mailbox,[me,peer]=w.addresses
 await a.allow(peer,['text'],1);await b.allow(me,['text'],1)
 const api=history(w.agents[0],peer,w.pins,transport(w))
 const ask=(...args)=>command(api,me,peer,args)
 await ask('enable',(await ask('status')).review)
 const text='terminal \u001b[3m\u202e\u009b dangerous'
 const q=b.prepare(me,'text',text)
 await b.submit(q);await a.read(peer,q.p.id)
 assert.ok(!JSON.stringify(await ask('page')).includes('dangerous'))
 const r=await ask('page','--show-text')
 assert.equal(r.items[0].text,text)
 assert.equal(JSON.parse(printable(r)).items[0].text,text)
 assert.doesNotMatch(printable(r),/[\u001b\u202e\u009b]/)
 for(const arg of ['--before=-1','--before=9007199254740992','--before=1e3','--show','--shell'])await assert.rejects(ask('page',arg))
 assert.equal((await ask('page','--before=1')).items.length,0)
})
