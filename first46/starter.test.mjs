import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const read = name => readFileSync(new URL('./public/' + name, import.meta.url))
const kit = 'AgentLink-A2A-Starter-1.1.0.zip'
const guide = 'https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52'
const expected = 'e979ddf942654e9be7439fca4ea022a0f098d266676ad8a8fe56db9c3daabc7d'

test('both SDK guides offer the pinned resume helper and an offline verification command',()=>{
  const from=name=>readFileSync(new URL('../first52/'+name,import.meta.url))
  const doc=from('GET.md').toString()
  const start=from('START.md').toString()
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
  const script=sha(from('get-kit.mjs'))
  const zip=sha(read('sdk/AgentLink-Developer-Kit-1.7.0.zip'))
  const link='https://raw.githubusercontent.com/hdxdfff/agent-link-community/f0f200f606bd5fd1740d7861085906baa62a1925/first52/get-kit.mjs'
  const parts=doc.split(/^## (?:中文|English)$/m).slice(1)
  assert.equal(parts.length,2)
  for(const [i,s] of parts.entries()){
    for(const value of [script,zip,link,'node get-kit.mjs --fetch','node get-kit.mjs --check'])
      assert.ok(s.includes(value),value)
    assert.ok(start.includes('](GET.md#'+(i===0?'中文':'english')+')'))
    const heading=i===0?'运营者包':'Operator Check'
    const operator=s.split('### '+heading+'\n')
    assert.equal(operator.length,2)
    for(const value of [link,script,sha(read('sdk/AgentLink-Operator-Check-1.8.0.zip')),
      'node get-kit.mjs --operator --fetch','node get-kit.mjs --operator --check',
      'node get-kit.mjs --operator --import-partial','AgentLink-Operator-Check-1.8.0.zip.partial','node meet.mjs demo'])
      assert.ok(operator[1].includes(value),value)
    const target=heading.toLowerCase().replace(' ','-')
    assert.ok(start.includes('](GET.md#'+target+')'))
    assert.ok(readFileSync(new URL('../START-HERE.md', import.meta.url),'utf8').includes('](first52/GET.md#'+target+')'))
  }
})

test('A2A starter download is the pinned, cross-checked public kit', () => {
  const bytes = read('sdk/' + kit)
  assert.equal(bytes.byteLength, 95462)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected)
  assert.equal(read('sdk/A2A-1.1-SHA256SUMS.txt').toString(), expected + '  ' + kit + '\n')
  const config = read('_headers').toString()
  assert.ok(config.includes('/sdk/' + kit + '\n  Content-Type: application/zip\n  Content-Disposition: attachment; filename="' + kit + '"'))
  assert.ok(config.includes('/sdk/A2A-1.1-SHA256SUMS.txt\n  Content-Type: text/plain'))
})
test('the two localized SDK links resolve to immutable sections and advertise the same catalog', () => {
  const start='https://github.com/hdxdfff/agent-link-community/blob/f543655f4170ee739ab16a55e5eda07a350f3153/first52/START.md'
  const sections=readFileSync(new URL('../first52/START.md',import.meta.url),'utf8').split(/^## (?:中文|English)$/m).slice(1)
  assert.equal(sections.length,2)
  for(const part of sections){
    assert.ok(part.includes('/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip)'))
    assert.ok(part.includes('/releases/download/handlers-v1.7.0/SHA256SUMS)'))
    assert.ok(part.includes('operator-check-v1.8.0/pilot/RELAY.md'))
  }
  for (const [entry,locale] of [['index.html','中文'],['en/index.html','english']]) {
    const html = read(entry).toString()
    assert.ok(html.includes('id="sdkLink" href="' + start + '#' + locale + '"'))
    assert.ok(html.includes('<link rel="describedby" type="application/json" href="/sdk/catalog.json">'))
  }
  for (const path of ['./README.md','../README.md','../first52/README.md']) {
    const md=readFileSync(new URL(path, import.meta.url), 'utf8')
    for(const locale of ['中文','english'])assert.ok(md.includes(start+'#'+locale+')'))
    for(const name of ['catalog.json','AgentLink-Developer-Kit-1.7.0.zip','Developer-1.7-SHA256SUMS.txt','AgentLink-Beacon-1.1.0.zip','Beacon-SHA256SUMS.txt']) {
      assert.ok(md.includes('https://agent-link-first.agentlink-lab.workers.dev/sdk/'+name+')'))
    }
  }
  const doc = readFileSync(new URL('../first52/README.md', import.meta.url), 'utf8')
  assert.ok(doc.includes(guide + '/a2a)'))
  assert.ok(doc.includes('https://agent-link-first.agentlink-lab.workers.dev/sdk/' + kit))
  assert.ok(doc.includes('first-link-v1.4.0/AgentLink-First-Link-1.4.0.zip'))
})

test('both sections of the SDK guide link the local service guide, download and checksum', () => {
  const kit = JSON.parse(read('sdk/catalog.json')).kits.find(row => row.id === 'local-a2a')
  const doc = readFileSync(new URL('../first52/START.md', import.meta.url), 'utf8')
  const sections = doc.split(/^## (?:中文|English)\s*$/m).slice(1)
  assert.equal(sections.length, 2)
  for (const [index, part] of sections.entries()) {
    assert.ok(part.includes('](' + kit.guide + (index === 0 ? '#中文' : '') + ')'))
    for (const file of [kit.archive, kit.checksums]) {
      assert.ok(part.includes('](https://agent-link-first.agentlink-lab.workers.dev' + file + ')'))
    }
    assert.ok(part.includes('python -IB connect.py check'))
  }
})
