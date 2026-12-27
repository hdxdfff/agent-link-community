// The provider supplies a trusted local executor, never a message-selected URL or program.
import { randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { Message, Role, SendMessageRequest, TaskState } from '@a2a-js/sdk'
import {
  AgentEvent, DefaultExecutionEventBus, RequestContext, ServerCallContext, UnauthenticatedUser
} from '@a2a-js/sdk/server'
import { serveCancellable } from '../../click49/sdk/agentlink52.mjs'

const { TASK_STATE_SUBMITTED: SUBMITTED, TASK_STATE_WORKING: WORKING, TASK_STATE_COMPLETED: COMPLETE } = TaskState
const stopped = () => new Error('No approved text response. Check the grant, policy and execution budget.')
function need(test) {
  if (!test) throw stopped()
}
function text(value, fragment = false) {
  need(typeof value === 'string' && value.isWellFormed() && !value.includes('\0') &&
       value.length && Buffer.byteLength(value) <= 1400 && (fragment || value.trim()))
  return value
}
const blank = a => a === undefined || Array.isArray(a) && !a.length
function part(parts, fragment = false) {
  need(Array.isArray(parts) && parts.length === 1)
  const p = parts[0]
  need(p?.content?.$case === 'text' && Object.keys(p.content).sort().join() === '$case,value')
  need(Object.keys(p).every(k => ['content','filename','mediaType','metadata'].includes(k)))
  need(!p.filename && p.metadata === undefined && ['', 'text/plain'].includes((p.mediaType ?? '').toLowerCase()))
  return text(p.content.value, fragment)
}

function request(input) {
  const taskId = randomUUID(), contextId = randomUUID()
  const request = SendMessageRequest.fromJSON({
    message: { messageId: randomUUID(), taskId, contextId, role: 'ROLE_USER',
      parts: [{ text: text(input), mediaType: 'text/plain' }] },
    configuration: { acceptedOutputModes: ['text/plain'], historyLength: 0, returnImmediately: false }
  })
  const context = new ServerCallContext({ user: new UnauthenticatedUser(), requestedVersion: '1.0' })
  return new RequestContext(request, taskId, contextId, context)
}

// Require one terminal result. An invalid intermediate event poisons the whole
// interaction, even if the executor catches an exception and emits a new answer.
class Output {
  constructor(ctx) {
    this.task = ctx.taskId
    this.context = ctx.contextId
    this.original = ctx.userMessage.messageId
    this.count = 0
    this.bytes = ''
  }
  message(m) {
    need(m.role === Role.ROLE_AGENT && typeof m.messageId === 'string' &&
         m.messageId.trim() && m.messageId !== this.original && !m.metadata)
    need([undefined,'',this.task].includes(m.taskId) && [undefined,'',this.context].includes(m.contextId))
    need(blank(m.referenceTaskIds) && blank(m.extensions))
    return part(m.parts)
  }
  piece(a, append = false, last = false) {
    need(typeof append === 'boolean' && typeof last === 'boolean' && !this.closed)
    need(typeof a?.artifactId === 'string' && a.artifactId.trim() && !a.metadata && blank(a.extensions))
    need(this.artifact ? append && a.artifactId === this.artifact : !append)
    this.artifact = a.artifactId
    this.bytes = text(this.bytes + part(a.parts, true), true)
    this.closed = last
    this.incomplete = append && !last
  }
  status(s) {
    need([SUBMITTED, WORKING, COMPLETE].includes(s?.state))
    need(!(s.state === SUBMITTED && (this.phase === WORKING || this.artifact)))
    this.phase = s.state
    if (s.state !== COMPLETE) return
    need(!this.incomplete && !(s.message && this.artifact))
    this.result = s.message ? this.message(s.message) : text(this.bytes)
  }
  accept(event) {
    need(!this.failed)
    this.failed = true
    need(!this.ended && !this.result && ++this.count <= 64)
    need(Buffer.byteLength(JSON.stringify(event)) <= 16384)
    const { data: d, kind } = event
    if (kind === 'message') {
      need(this.count === 1)
      this.result = this.message(d)
    } else if (kind === 'task') {
      need(this.count === 1 && d.id === this.task && d.contextId === this.context)
      if (!blank(d.artifacts)) {
        need(d.status?.state === COMPLETE && Array.isArray(d.artifacts) && d.artifacts.length === 1)
        this.piece(d.artifacts[0])
      }
      this.status(d.status)
    } else {
      need(this.count > 1 && d.taskId === this.task && d.contextId === this.context)
      if (kind === 'statusUpdate') this.status(d.status)
      else {
        need(kind === 'artifactUpdate' && [SUBMITTED, WORKING].includes(this.phase))
        this.piece(d.artifact, d.append, d.lastChunk)
      }
    }
    this.failed = false
  }
  finish() {
    need(!this.failed && this.result)
    return text(this.result)
  }
}

class LocalBus extends DefaultExecutionEventBus {
  #state
  constructor(state) {
    super()
    this.#state = state
  }
  publish(event) {
    if (this.#state.frozen) return
    this.#state.accept(event)
    super.publish(event)
  }
  finished() {
    if (this.#state.ended) return
    this.#state.ended = true
    super.finished()
  }
}

function settings(executor, budget) {
  need(typeof executor?.execute === 'function' && typeof executor.cancelTask === 'function')
  need(Number.isInteger(budget) && budget >= 1 && budget <= 120)
}

async function cancel(executor, id) {
  const isolated = new DefaultExecutionEventBus()
  let timer
  try {
    await Promise.race([
      Promise.resolve().then(() => executor.cancelTask(id, isolated)),
      new Promise(resolve => { timer = setTimeout(resolve, 2000) })
    ])
  } catch {
    // No cancellation diagnostic can become the response.
  } finally {
    clearTimeout(timer)
    isolated.finished()
  }
}

// An in-process budget is cooperative. It cannot forcibly stop synchronous
// code or a detached process. The answer path is sealed on every exit.
export async function runOne(executor, input, { active, budget = 60 } = {}) {
  settings(executor, budget)
  need(typeof active === 'function')
  const ctx = request(input)
  const state = new Output(ctx)
  const bus = new LocalBus(state)
  const deadline = performance.now() + budget * 1000
  let deadlineTimer, pollTimer, fail
  let pending = Promise.resolve(), running = false
  const watchdog = new Promise((_, reject) => {
    fail = () => reject(stopped())
    deadlineTimer = setTimeout(fail, budget * 1000)
  })
  function poll() {
    pending = (async () => {
      try {
        need(!state.failed && await active() === true)
        if (running && !state.frozen) pollTimer = setTimeout(poll, 1000)
      } catch {
        state.failed = true
        fail()
      }
    })()
  }
  async function work() {
    need(await active() === true && performance.now() < deadline && !state.frozen)
    pollTimer = setTimeout(poll, 1000)
    running = true
    try {
      await executor.execute(ctx, bus)
    } finally {
      running = false
      clearTimeout(pollTimer)
    }
    bus.finished()
    await pending
    need(!state.failed && !state.frozen && await active() === true && performance.now() < deadline)
    return state.finish()
  }
  try {
    return await Promise.race([work(), watchdog])
  } catch {
    throw stopped()
  } finally {
    state.frozen = true
    clearTimeout(deadlineTimer)
    clearTimeout(pollTimer)
    if (running) await cancel(executor, state.task)
    bus.finished()
  }
}

export async function serveExecutorOnce(executor, { allow, release, timeout = 120, budget = 60 } = {}) {
  settings(executor, budget)
  need(Number.isInteger(timeout) && timeout >= 1 && timeout <= 3600)
  need(typeof allow === 'function' && typeof release === 'function')
  return serveCancellable(async (input, active) => {
    try {
      need(await allow(text(input)) === true)
      const answer = await runOne(executor, input, { active, budget })
      need(await release(input, answer) === true)
      return answer
    } catch {
      throw stopped()
    }
  }, timeout)
}

export function answerMessage(ctx, reply) {
  return AgentEvent.message(Message.fromJSON({ role:'ROLE_AGENT', taskId:ctx.taskId,
    contextId:ctx.contextId, messageId:randomUUID(), parts:[{ text:text(reply), mediaType:'text/plain' }] }))
}

export class CountBytes {
  async execute(ctx, bus) {
    const size = Buffer.byteLength(ctx.userMessage.parts[0].content.value)
    bus.publish(answerMessage(ctx, size + ' UTF-8 bytes'))
  }
  async cancelTask() {}
}
