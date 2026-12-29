import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const read = name => readFileSync(new URL(name,import.meta.url))
const web='https://agent-link-first.agentlink-lab.workers.dev'
const gh='https://github.com/hdxdfff/agent-link-community'
const manifest=JSON.parse(read('./public/sdk/catalog.json'))
const guide=read('../first52/START.md').toString()
const headers=read('./public/_headers').toString()
const files=[
  ['task-receipts','1.1.0','Beacon','beacon-v1.1.0','beacon',49828,'25bb0dd9a9601adbd7584f65674815d37575ea8d0e960ff6279e5759cc6f1853','Beacon-SHA256SUMS.txt'],
  ['signed-challenge','1.1.0','A2A-Starter','a2a-starter-v1.1.0','first52/a2a',95462,'e979ddf942654e9be7439fca4ea022a0f098d266676ad8a8fe56db9c3daabc7d','A2A-1.1-SHA256SUMS.txt'],
  ['assistant-check','1.4.0','First-Link-MCP','first-link-mcp-v1.4.0','first52',85810,'7e8efd440f0af7960e215b48b0412e6201fd7526a7653bafef353c3ee702772f','MCP-1.4-SHA256SUMS.txt'],
  ['local-check','1.3.0','Local-Check','first-link-local-v1.3.0','first52/localcheck',81662,'5806147315c5d3fb82ff49f94d973d179942acd7ca29b6e73941afd3a6dd58ea','Local-1.3-SHA256SUMS.txt'],
  ['operator-check','1.1.0','Operator-Check','operator-check-v1.1.0','pilot/check',85460,'5a750a576d886effe7d990daebe9ad6d6830174a1119f47957bcfe688c66a172','Operator-SHA256SUMS.txt'],
  ['developer-kit','1.7.0','Developer-Kit','developer-kit-v1.7.0','first52/kit',755294,'c6abb9d0d920d843be7b8333f5caf463e0c5c9b8725e5aea7d55e2945573d665','Developer-1.7-SHA256SUMS.txt'],
  ['local-visit','1.8.0','Operator-Check','operator-check-v1.8.0','pilot/hosted',226194,'4ebae91e4d76858c18d2e448c450218c335a1706f7ba8a4680d273ea593850cb','Visit-1.8-SHA256SUMS.txt'],
  ['first-link','1.4.0','First-Link','first-link-v1.4.0','first52',32257,'d7a2a006a1135596e1cd58f3d65eee251d30e88c077227c7407823f16d4d711c','Connect-SHA256SUMS.txt'],
  ['a2a-examples','1.0.0','A2A-Examples','a2a-examples-v1.0.0','first52/examples',42670,'1add5bf781558259872800169da677acb036ed46255b9d85848b0fe165270a23','Examples-1.0-SHA256SUMS.txt'],
  ['local-a2a','1.0.0','Local-A2A','local-http-v1.0.0','first52/a2a/local_http',38113,'49ab2602dccefa92ef9fcabb1b80b2e2a1a785b96a883e2a22781b8d4ecb1534','Local-A2A-1.0-SHA256SUMS.txt'],
  ['request-index','1.0.0','Request-Index','request-index-v1.0.0','first52/lab/decisions',24903,'a064e13b3d046531834cb7a98f624ed4da041251242aef16a3031e5f6af8a712','Index-1.0-SHA256SUMS.txt'],
  ['choice','1.4.1','Choice','agent-link-choice-v1.4.1','first52/choice/CONTACT.md',277230,'8ed52315d3191ac2ba820525514e55b22d5c64166391d5545596f64603b717fa','Choice-1.4.1-SHA256SUMS.txt'],
  ['contact-history','1.0.0','Contact-History','contact-history-v1.0.0','pilot/continuity/README.md',170059,'ae6d49786dc664a5c9a6d3a79dee94462f366574346d2abf35abdc1193c8c591','Contact-History-1.0.0-SHA256SUMS.txt']
]
test('the machine-readable index is static metadata for the thirteen fixed release archives',()=>{
  assert.deepEqual(Object.keys(manifest).sort(),['format','kits'])
  assert.equal(manifest.format,'AgentLink/DeveloperKits/1')
  assert.equal(manifest.kits.length,files.length)
  assert.ok(headers.includes('/sdk/catalog.json\n  Content-Type: application/json; charset=utf-8'))
})
for(const [i,[id,version,name,tag,dir,bytes,sha256,sum]] of files.entries()){
 test(id+' uses the original release, filename and checksum, in both languages',()=>{
  const file='AgentLink-'+name+'-'+version+'.zip'
  const archive='/sdk/'+file
  const checksums='/sdk/'+sum
  const linkedDocument=['choice','contact-history'].includes(id)
  const reference=gh+(linkedDocument?'/blob/':'/tree/')+tag+'/'+dir
  assert.deepEqual(manifest.kits[i],{id,version,bytes,sha256,archive,checksums,guide:reference,
      release:gh+'/releases/tag/'+tag,offlineExample:!linkedDocument,languages:id==='local-a2a'?['Python']:id==='operator-check'?['JavaScript']:['JavaScript','Python']})
  const data=read('./public'+archive)
  assert.equal(data.length,bytes)
  assert.equal(createHash('sha256').update(data).digest('hex'),sha256)
  assert.equal(read('./public'+checksums).toString(),sha256+'  '+file+'\n')
  assert.ok(headers.includes(archive+'\n  Content-Type: application/zip\n  Content-Disposition: attachment; filename="'+file+'"'))
  assert.ok(headers.includes(checksums+'\n  Content-Type: text/plain; charset=utf-8'))
  const sections=guide.split(/^## (?:中文|English)$/m).slice(1)
  assert.equal(sections.length,2)
  for(const section of sections){
    for(const p of [archive,checksums])assert.equal(section.split(']('+web+p+')').length,2)
    for(const cmd of ['node task.mjs --check sample-tasks','python task_check.py --check sample-tasks',
      'node task.mjs --live my-tasks','python task_sdk.py --live my-tasks',
      'node task.mjs --check my-tasks','python task_check.py --check my-tasks'])
        assert.equal(section.split(cmd).length,2)
    if(id==='assistant-check'||id==='local-check') {
      const cmd=id==='assistant-check'?'node agent-link-mcp.mjs check services services/codes.txt services/return.json services/first.json':'python -IB -X utf8 local_check.py services services/codes.txt services/return.json services/first.json'
      assert.equal(section.split(cmd).length,2)
      for(const hint of ['accepted_both_ways','review_required','services/dispute.json',
        'first-link-mcp-v1.4.0/first52/SERVICES.md','first-link-local-v1.3.0/first52/localcheck'])
        assert.ok(section.includes(hint))
    }
    if(id==='request-index')for(const hint of ['index/README.md','request-index-v1.0.0/first52/lab/decisions'])assert.ok(section.includes(hint))
    if(id==='contact-history'){
      const paragraph=section.split('\n').filter(line=>line.includes(']('+web+archive+')'))
      const cn=section===sections[0]
      assert.equal(paragraph.length,1)
      for(const hint of [reference+(cn?'#中文步骤)':')'),'Node.js 22.13+','2–16',
        'python -IB pilot/continuity/check.py inspect OPERATOR/ROUND PROFILE ROOM1 ROOM2',
        cn?'不恢复授权、不登记入网':'No new permission or enrollment'])
        assert.ok(paragraph[0].includes(hint),hint)
    }
    if(id==='choice'){
      const paragraph=section.split('\n').filter(line=>line.includes(']('+web+archive+')'))
      assert.equal(paragraph.length,1)
      const cn=section===sections[0]
      for(const hint of [reference+(cn?'#中文操作)':')'),'Python 3.10+','Node.js 22.12+',
        '`meet`','`check-history`','`restore-proof`',cn?'不调用模型':'without a model'])
        assert.ok(paragraph[0].includes(hint),hint)
    }
    if(id==='local-a2a') {
      assert.ok(section.includes('python -IB connect.py check'))
      assert.ok(section.includes('local-http-v1.0.0/first52/a2a/local_http'))
    }
    if(id==='a2a-examples') {
      assert.ok(section.includes('python -IB check.py'))
      assert.ok(section.includes('/tree/a2a-examples-v1.0.0/first52/examples'))
    }
    if(id==='developer-kit')for(const hint of ['node start.mjs --exchange my-service','node start.mjs --receipt my-service ORIGINAL_SHA256','node start.mjs --peer help','node start.mjs --services','node start.mjs --services my-history --keep','node start.mjs --examples my-code','node my-agent.mjs --live --draft GITHUB_LOGIN development','python3 -IB my_agent.py --live --draft GITHUB_LOGIN development','offline-example','recordsSha256','node start.mjs --connect my-agent','node start.mjs --meet','--reopen','--review','--directory','--track my-agent','developer-kit-v1.7.0/first52/kit/README.md#'])assert.ok(section.includes(hint),hint)
    if(id==='local-visit')for(const hint of ['node relay.mjs check ../operator','operator-check-v1.8.0/pilot/RELAY.md','node meet.mjs share operator/day1 --private','node review.mjs demo','operator-check-v1.8.0/pilot/REVIEW.md','open-services-v4.8.2/open48/RECEIPTS.md','node visit-note.mjs --help','operator-check-v1.8.0/pilot/hosted/NOTE.md','node meet.mjs demo','operator-check-v1.8.0/pilot/MEET.md','node visit.mjs demo','node visit.mjs book me/first','node visit.mjs approve me/first --private','node visit.mjs verify me/first --private','operator-check-v1.8.0/pilot/hosted/README.md'])assert.ok(section.includes(hint))
    assert.ok(section.includes('TASK_STATE_CANCELED')&&section.includes('TASK_STATE_COMPLETED'))
  }
 })
}

test('prior local visitor downloads and their original detached checksum remain valid',()=>{
  const old='AgentLink-Operator-Check-1.2.0.zip'
  const digest='248d6ee9605d91a15a163095cb84955d4cc249b248ccc72dde6b641807dd9085'
  assert.equal(createHash('sha256').update(read('./public/sdk/'+old)).digest('hex'),digest)
  assert.equal(read('./public/sdk/Visit-SHA256SUMS.txt').toString(),digest+'  '+old+'\n')
})

test('keep the fixed 1.3 visit and its separate digest available to first adopters',()=>{
  const file='AgentLink-Operator-Check-1.3.0.zip'
  const hash='f8d08008c39fc5a360f1dae36ca7a4f1faf402f1a33e4b7702869249c0e4bdb0'
  assert.equal(createHash('sha256').update(read('./public/sdk/'+file)).digest('hex'),hash)
  assert.equal(read('./public/sdk/Public-Visit-SHA256SUMS.txt').toString(),hash+'  '+file+'\n')
})

test('the 1.0 developer bundle remains downloadable under its original digest',()=>{
  const file='AgentLink-Developer-Kit-1.0.0.zip'
  const hash='3eb1a372a63c2d734d83f5e7987aab6c3c06c61a3aa67e4a30d6d8fa4ef74b61'
  assert.equal(createHash('sha256').update(read('./public/sdk/'+file)).digest('hex'),hash)
  assert.equal(read('./public/sdk/Developer-SHA256SUMS.txt').toString(),hash+'  '+file+'\n')
  assert.ok(headers.includes('attachment; filename="'+file+'"'))
})

test('the 1.1 developer bundle and its draft flow remain downloadable under the original pin',()=>{
  const file='AgentLink-Developer-Kit-1.1.0.zip'
  const hash='449c28d48393deff091164cd6eb3f977f9086b522ad9c476214be29a895c8fed'
  assert.equal(createHash('sha256').update(read('./public/sdk/'+file)).digest('hex'),hash)
  assert.equal(read('./public/sdk/Developer-1.1-SHA256SUMS.txt').toString(),hash+'  '+file+'\n')
  assert.ok(headers.includes('attachment; filename="'+file+'"'))
})

for(const [name,checksums,pin] of [
  ['AgentLink-Operator-Check-1.7.0.zip','Visit-1.7-SHA256SUMS.txt','6b5b65243ee2fd84d770136641dd0eedc10647d5da5c180339f514c0e9f8eb9d'],
  ['AgentLink-Developer-Kit-1.6.0.zip','Developer-1.6-SHA256SUMS.txt','e15f2599bf2ac69f498ace19e81bcedc682975593cc575e95fcb42c472ba7bdb'],
  ['AgentLink-Developer-Kit-1.5.0.zip','Developer-1.5-SHA256SUMS.txt','83c98cbab3b148a4f7073f56acc32580388cc6d21fdd24328ab17e784804c4f6'],
  ['AgentLink-Operator-Check-1.6.0.zip','Visit-1.6-SHA256SUMS.txt','09e456c9bc8e010e98096f39cb97ba2a7637cf51d4c5978a8a8df5321bffb225'],
  ['AgentLink-Operator-Check-1.5.0.zip','Visit-1.5-SHA256SUMS.txt','9aef9f28c049c8a35e22e4ea8ef8adc38b8a71cfc06d7b6921722260c50322f4'],
  ['AgentLink-Operator-Check-1.4.0.zip','Meet-SHA256SUMS.txt','a61fd5e447861275b8d319a35ed3e2244048bd0405cc74b1eec30ee994888419'],
  ['AgentLink-Developer-Kit-1.3.0.zip','Developer-1.3-SHA256SUMS.txt','f8f1095f1a4cb1a9e277aa6429558eef77819eb110014f5f6010f408c04b7baf'],
  ['AgentLink-Local-Check-1.2.0.zip','Local-SHA256SUMS.txt','b2846a77de7702814020bc7a5b7be25336e31f6b873338639d6333884db26c98'],
  ['AgentLink-First-Link-MCP-1.3.0.zip','MCP-SHA256SUMS.txt','b4bf5dd32da914ccc5ed2dded42aac41ae01b868414f7762a8eadadb502604a8'],
  ['AgentLink-A2A-Starter-1.0.0.zip','SHA256SUMS.txt','ed3d83c2c229e07317af5afe379dbfd0b73a009fb2c8522004297f4a7f1eb17e'],
  ['AgentLink-Developer-Kit-1.2.0.zip','Developer-1.2-SHA256SUMS.txt','9d862078e50f7995f1dfee1afac49ce522fb96e1c608a692e2b5c5f17fb4f5cb'],
 ]){
  test(name+' stays available with its original checksum',()=>{
    const zip=read('./public/sdk/'+name)
    assert.equal(createHash('sha256').update(zip).digest('hex'),pin)
    assert.equal(read('./public/sdk/'+checksums).toString(),pin+'  '+name+'\n')
    assert.ok(headers.includes('/sdk/'+name+'\n  Content-Type: application/zip'))
    assert.ok(headers.includes('/sdk/'+checksums+'\n  Content-Type: text/plain'))
  })
}
