// Offline input controls. No fetch, real captures, third-party tools or keys.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {reviewPublic} from './stack002.mjs'

const capture = 'signed-small.pcap'
function folder(t) {
  const root = mkdtempSync(join(tmpdir(), 'stack002-test-'))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  return root
}

test('absence of original files is not evidence', t => {
  const dir = folder(t)
  assert.throws(() => reviewPublic(dir), {code: 'ENOENT'})
})

test('caller must name a directory', t => {
  const filename = join(folder(t), 'one-byte')
  writeFileSync(filename, ' ')
  assert.throws(() => reviewPublic(filename), /Unverified public evidence/)
})

test('a directory cannot masquerade as the published recording', t => {
  const dir = folder(t)
  mkdirSync(join(dir, capture))
  assert.throws(() => reviewPublic(dir), /Unverified public evidence/)
})

test('refuse empty, truncated, same-length but unrelated and oversized inputs', t => {
  const dir = folder(t)
  for (const size of [0, 1, 308675, 308676, 308677, 320001]) {
    writeFileSync(join(dir, capture), Buffer.alloc(size))
    assert.throws(() => reviewPublic(dir), /Unverified public evidence/)
  }
})

test('unverified recording fails before the report is decoded', t => {
  const dir = folder(t)
  writeFileSync(join(dir, capture), Buffer.alloc(308676, 1))
  writeFileSync(join(dir, 'signed-small.json'), 'invalid JSON')
  assert.throws(() => reviewPublic(dir), /Unverified public evidence/)
})

test('do not follow a directory alias', t => {
  const dir = folder(t)
  const path = join(dir, 'alias')
  const target = join(dir, 'files')
  mkdirSync(target)
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => reviewPublic(path), /Unverified public evidence/)
})

test('do not follow linked input files', {skip: process.platform === 'win32'}, t => {
  const dir = folder(t)
  symlinkSync(join(dir, 'absent'), join(dir, capture))
  assert.throws(() => reviewPublic(dir), /Unverified public evidence/)
})
