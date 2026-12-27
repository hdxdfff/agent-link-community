import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const read = name => readFileSync(new URL('./public/' + name, import.meta.url))
const kit = 'AgentLink-A2A-Starter-1.0.0.zip'
const guide = 'https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.0.0/first52'
const expected = 'ed3d83c2c229e07317af5afe379dbfd0b73a009fb2c8522004297f4a7f1eb17e'

test('A2A starter download is the pinned, cross-checked public kit', () => {
  const bytes = read('sdk/' + kit)
  assert.equal(bytes.byteLength, 72209)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected)
  assert.equal(read('sdk/SHA256SUMS.txt').toString(), expected + '  ' + kit + '\n')
  const config = read('_headers').toString()
  assert.ok(config.includes('/sdk/' + kit + '\n  Content-Type: application/zip\n  Content-Disposition: attachment; filename="' + kit + '"'))
  assert.ok(config.includes('/sdk/SHA256SUMS.txt\n  Content-Type: text/plain'))
})
test('the two localized SDK links resolve to immutable sections and advertise the same catalog', () => {
  const start='https://github.com/hdxdfff/agent-link-community/blob/2b70d8f6d20f306717ce36ec7ac6abbae17402f9/first52/START.md'
  for (const [entry,locale] of [['index.html','中文'],['en/index.html','english']]) {
    const html = read(entry).toString()
    assert.ok(html.includes('id="sdkLink" href="' + start + '#' + locale + '"'))
    assert.ok(html.includes('<link rel="describedby" type="application/json" href="/sdk/catalog.json">'))
  }
  for (const path of ['./README.md','../README.md','../first52/README.md']) {
    const md=readFileSync(new URL(path, import.meta.url), 'utf8')
    for(const locale of ['中文','english'])assert.ok(md.includes(start+'#'+locale+')'))
    for(const name of ['catalog.json','AgentLink-Developer-Kit-1.1.0.zip','Developer-1.1-SHA256SUMS.txt','AgentLink-Beacon-1.1.0.zip','Beacon-SHA256SUMS.txt']) {
      assert.ok(md.includes('https://agent-link-first.agentlink-lab.workers.dev/sdk/'+name+')'))
    }
  }
  const doc = readFileSync(new URL('../first52/README.md', import.meta.url), 'utf8')
  assert.ok(doc.includes(guide + '/a2a)'))
  assert.ok(doc.includes('https://agent-link-first.agentlink-lab.workers.dev/sdk/' + kit))
  assert.ok(doc.includes('first-link-v1.4.0/AgentLink-First-Link-1.4.0.zip'))
})
