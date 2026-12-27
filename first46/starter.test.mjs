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
test('both public SDK links open one pinned guide with both installation paths', () => {
  for (const entry of ['index.html', 'en/index.html']) {
    assert.ok(read(entry).toString().includes('id="sdkLink" href="' + guide + '"'))
  }
  const doc = readFileSync(new URL('../first52/README.md', import.meta.url), 'utf8')
  assert.ok(doc.includes(guide + '/a2a)'))
  assert.ok(doc.includes('https://agent-link-first.agentlink-lab.workers.dev/sdk/' + kit))
  assert.ok(doc.includes('first-link-v1.4.0/AgentLink-First-Link-1.4.0.zip'))
})
