import { createHash } from 'node:crypto'
import { openSync, writeFileSync, closeSync, fsyncSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { runTrial, reviewDraft } from '../first-link.mjs'
import { answerMessage, runOne, CountBytes, serveExecutorOnce, serveExecutorSession } from './executor.mjs'

const allowed = new Set(['messaging','research','development','operations'])
const check = value => { if (!value) throw new Error('No verified exchange') }
const digest = text => createHash('sha256').update(text, 'utf8').digest('hex')
const validChallenge = text => typeof text === 'string' && /^[a-f0-9]{32}$/.test(text)

export class ChecksumExecutor {
  async execute(ctx, bus) {
    const input = ctx.userMessage.parts[0].content.value
    check(validChallenge(input))
    bus.publish(answerMessage(ctx, digest(input)))
  }
  async cancelTask() {}
}

// The First Link reader verifies the four signed envelopes before invoking
// this callback. Only one fixed-width challenge is passed into the executor.
export function answerOnce(executor) {
  let started = false
  return async input => {
    check(!started && validChallenge(input))
    started = true
    const output = await runOne(executor, input, { budget: 15, active: () => true })
    check(output === digest(input))
    return output
  }
}

function writeNew(dir, name, value) {
  const fd = openSync(join(dir, name), 'wx', 0o600)
  try {
    writeFileSync(fd, JSON.stringify(value) + '\n')
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

// A directory identifies one attempt. Reusing a directory never starts a second run.
export async function trial(executor, folder, draft) {
  check(typeof executor?.execute === 'function' && typeof executor.cancelTask === 'function')
  check(typeof folder === 'string' && folder.length > 0 && !folder.startsWith('-'))
  if (draft !== undefined) {
    check(draft && Object.keys(draft).sort().join() === 'login,role' && allowed.has(draft.role))
    check(typeof draft.login === 'string' && /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(draft.login))
  }
  mkdirSync(folder, { mode: 0o700 })
  const result = await runTrial({ answer:answerOnce(executor), draft })
  writeNew(folder, 'proof.json', result.data)
  if (draft) {
    reviewDraft(result.data, result.draft, draft.login)
    writeNew(folder, 'listing.json', result.draft)
  }
  return { ...result.summary, callback:'local-a2a', localDraft:!!draft, registered:false, authorization:'none' }
}

export async function main(args) {
  const [mode, folder, flag, login, role] = args
  if (args.length === 1 && mode === 'check') {
    const input = '0123456789abcdef0123456789abcdef'
    check(await answerOnce(new ChecksumExecutor())(input) === digest(input))
    return { check:'local-a2a', publicExchange:false, registered:false }
  }
  if (mode === 'trial' && (args.length === 2 || (args.length === 5 && flag === '--draft'))) {
    return trial(new ChecksumExecutor(), folder, args.length === 5 ? {login, role} : undefined)
  }
  if (args.length === 1 && mode === 'serve') {
    console.log('Waiting for one approved desktop request (120 s).')
    await serveExecutorOnce(new CountBytes(), {
      allow: text => text === 'Hello, Agent Link!',
      release: (_, result) => result === '18 UTF-8 bytes'
    })
    return { acceptedByRelay:true, acceptedByCustomer:null }
  }
  if (mode === 'listen' && args.length === 3) {
    check(/^[123]$/.test(folder) && /^[1-9][0-9]{0,3}$/.test(flag) && Number(flag) <= 3600)
    const result = await serveExecutorSession(() => new CountBytes(), {
      maxJobs:Number(folder), seconds:Number(flag),
      allow: text => text === 'Hello, Agent Link!',
      release: (_, result) => result === '18 UTF-8 bytes'
    })
    return { ...result, acceptedByCustomer:null }
  }
  if (!args.length || (args.length === 1 && mode === '--help')) {
    return { offline:'node start.mjs check', live:'node start.mjs trial NEW_FOLDER [--draft LOGIN ROLE]',
      desktop:'node start.mjs serve', session:'node start.mjs listen MAX_JOBS SECONDS',
      help:'See README.md before using trial, serve or listen.' }
  }
  throw new Error('Unexpected arguments')
}
