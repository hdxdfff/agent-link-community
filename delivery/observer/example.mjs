// Optional: create another local demo asset in a NEW file. The distribution
// always uses the fixed sample, so rebuilding the reader reproduces its hash.
import {writeFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {lab} from '../pair/fixture.mjs'
import {verifyArchive} from '../pair/check.mjs'
import {matchArchives} from '../pair/match.mjs'
import project from '../../messenger/pins.json' with {type:'json'}

test('generate a disposable offline observer pair',async t=>{
 assert.equal(process.argv.length,3,'Provide a new path for this example')
 const l=await lab(t)
 await l.main()
 const {archive:summit}=await l.b.advance(l.y)
 const {archive:link,result}=await (await l.client(0)).advance(l.x)
 const demo={pins:l.sample.pins,link,summit,code:result.code}
 const verdict=await matchArchives(link,summit,demo.pins,demo.code)
 assert.equal(verdict.observers,2)
 assert.equal(verdict.matched,2)
 assert.deepEqual(Object.keys(demo.pins).sort(),['link','summit'])
 for(const side of ['link','summit']){
  assert.deepEqual(Object.keys(demo.pins[side]),['key'])
  assert.notEqual(demo.pins[side].key,project[side].key)
  await assert.rejects(verifyArchive(demo[side],project))
 }
 const text=JSON.stringify(demo)+'\n'
 for(const a of l.agents)assert.ok(!text.includes(a.signing.secret))
 writeFileSync(process.argv[2],text,{flag:'wx'})
})
