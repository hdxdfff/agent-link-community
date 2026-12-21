// Read-only independent table check. Never execute a command from a report.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const load = name => readFileSync(new URL(name, import.meta.url),'utf8').replaceAll('\r\n','\n')
const sha = text => createHash('sha256').update(text).digest('hex')
const known = [
  '38fd12c353b8176e2b63dafbb972d57f3cd67aa9187b2bac6fa79205a6a81452',
  '4a1623180557a083ef424348bfdf8c4d5253b51460b974b3ad479030b3c7523b',
  'eb935c18649abc96f2d336ad80635fe0e6b69b93acf84372bbba3b68d7e67eb7',
  'e30cf8262da78a8961f42818e7e9b0e155c43b164d16ba17a7dc40ba8f96544f'
]
const tests = ['evidence_loss','purpose','routes']
const inputs = [
  ...['late-receipt','purpose-cases','route-controls'].map(x=>'examples/'+x+'.json'),
  ...['observe_late','observe_purpose','observe_routes','run_controls'].map(x=>'examples/'+x+'.py'),
  ...tests.map(x=>'tests/test_'+x+'.py')
]
const manifest = Object.fromEntries(inputs.map(x=>[x,sha(load('../'+x))]))
const jobs = [
  ...['late','purpose','routes'].map(x=>['examples/observe_'+x+'.py']),
  ['examples/observe_routes.py','--pairs'],
  ...tests.map(x=>['-m','unittest','discover','-s','tests','-p','test_'+x+'.py'])
]

function check(name, system) {
  const record = JSON.parse(load(name+'.json'))
  assert.equal(record.format,'agent-link/offline-run/1')
  assert(record.fixture_only && record.live === false)
  assert.equal(record.system,system)
  assert.deepEqual(record.inputs_sha256_lf,manifest)
  assert.equal(record.runs.length,7)
  for (const [i,entry] of record.runs.entries()) {
    assert.deepEqual(entry.argv,['python','-IB',...jobs[i]])
    assert.equal(entry.exit,0)
    assert.equal(sha(entry.stdout_lf),entry.stdout_sha256_lf)
    if (i<4) {
      assert.equal(entry.stderr_lf,'')
      assert.equal(entry.stdout_sha256_lf,known[i])
    } else {
      assert.equal(entry.stdout_lf,'')
      const [,tested]=entry.stderr_lf.match(/\nRan (\d+) tests in [\d.]+s\n\nOK\n$/)
      assert.equal(Number(tested),[4,6,6][i-4])
    }
  }
  return record.runs.slice(0,4).map(x=>x.stdout_lf)
}

const a = check('windows','win32')
const b = check('ubuntu','linux')
assert.deepEqual(a,b)
const all=JSON.parse(a[3]), short=JSON.parse(a[2])
assert.equal(all.input_sha256_lf,manifest['examples/route-controls.json'])
assert.equal(all.cases.length,6)
assert.deepEqual(all.authority,{summarize_B:'allow',assign_using_S:'unknown'})
assert.equal(all.actuator,false)
assert.deepEqual(short,{...all,cases:all.cases.map(({pairs,regenerated_summaries,...r})=>r)})
// Independent finite table, in room order. The known schedule
// is available only to the second observer.
const rooms=['101','102','103','201','202','203']
const zones=['north','north','north','south','south','south']
const wings=['amber','blue','amber','amber','blue','amber']
const sameTime=['101','102','201','202']
const summaries=JSON.parse(load('../examples/route-controls.json'))
assert.deepEqual(summaries.domain,rooms.map((room,i)=>({
  room, zone:zones[i],wing:wings[i],schedule:sameTime.includes(room)?'morning':'afternoon'
})))
const north=rooms.map(()=>'north')
const table=[
  ['zone','urgent',zones],['flag','urgent',north],['both','urgent',north],
  ['zone','ordinary',zones],['flag','ordinary',rooms.map(()=>'hold')],['both','ordinary',zones]
]
let comparisons=0
for (const [k,[projection,priority,expected]] of table.entries()) {
  const s=all.cases[k], flag=projection==='flag'
  assert.equal(s.projection,projection)
  assert.equal(s.priority,priority)
  assert.equal(s.route,expected[0])
  assert.equal(s.without_summary,'hold')
  assert.equal(s.x,expected[0]!=='hold')
  assert.deepEqual(s.possible_rooms,flag?rooms:['101','103'])
  assert.deepEqual(s.with_known_schedule,{observed:'morning',possible_rooms:flag?sameTime:['101']})
  assert.equal(s.erasure,'unknown')
  const inputs=rooms.map((room,i)=>{
    const value={}
    if(!flag) Object.assign(value,{zone:zones[i],wing:wings[i]})
    if(projection!=='zone') value.priority=priority
    assert.deepEqual(s.regenerated_summaries[room],value)
    return JSON.stringify(value)
  })
  const pairs=[]
  for(let i=0;i<6;i++)for(let j=i+1;j<6;j++) {
    pairs.push({from:rooms[i],to:rooms[j],before:expected[i],after:expected[j],
      summary_changed:inputs[i]!==inputs[j],route_changed:expected[i]!==expected[j]})
  }
  assert.deepEqual(s.pairs,pairs)
  assert.deepEqual(s.changes,{same_side:pairs[0],same_clue:pairs[1],across:pairs[2]})
  assert.deepEqual(s.pair_counts,{compared:15,route_changed:pairs.filter(x=>x.route_changed).length,
    summary_changed:pairs.filter(x=>x.summary_changed).length})
  comparisons+=pairs.length
}
console.log(JSON.stringify({recordedPlatforms:2,commandsPerHost:7,fixtures:3,regeneratedSummaries:36,
 unorderedRoomPairs:comparisons,independentOperatorVerified:false,actuator:false},null,2))
