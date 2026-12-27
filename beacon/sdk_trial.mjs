// An explicit, one-run A2A 1.0 SDK example. Only public synthetic strings.
import {randomUUID} from 'node:crypto'
import {openSync, closeSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {ListTasksRequest, Role, SendMessageRequest} from '@a2a-js/sdk'
import {ClientFactory, DefaultAgentCardResolver, JsonRpcTransportFactory} from '@a2a-js/sdk/client'
import {parseRecord, requireMatch, verifyReceipt} from './verify.mjs'

const BASE = 'https://agent-link-connect.agentlink-lab.workers.dev'
const CARD = BASE + '/.well-known/agent-card.json'
const RPC = BASE + '/a2a'
const methods = ['SendMessage', 'SendStreamingMessage', 'ListTasks']

// Bound the bytes passed to the SDK, including decompressed SSE. A deadline
// remains active after the server has returned the HTTP status line.
function checkEnvelope(raw, id, stream) {
  if (stream) {
    const text = new TextDecoder('utf8', {fatal:true}).decode(raw).replace(/\r\n?/g,'\n')
    const data = text.split('\n').filter(line => line.startsWith('data:'))
    requireMatch(text.endsWith('\n\n') && data.length === 1)
    raw = Buffer.from(data[0].slice(5))
  }
  const obj = parseRecord(raw,65536)
  requireMatch(Object.keys(obj).sort().join(' ') === 'id jsonrpc result' &&
    obj.jsonrpc === '2.0' && obj.id === id && obj.result && typeof obj.result === 'object' &&
    !Array.isArray(obj.result))
}

async function bounded(response, type, requestId) {
  if (response.status !== 200 || !response.body ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== type) {
    await response.body?.cancel()
    throw Error('Unexpected HTTP response')
  }
  let bytes = 0
  const chunks = []
  const stream = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      requireMatch(bytes <= 65536)
      chunks.push(chunk)
      controller.enqueue(chunk)
    },
    flush() {
      const raw = Buffer.concat(chunks)
      if (requestId === undefined) parseRecord(raw,65536)
      else checkEnvelope(raw, requestId, type === 'text/event-stream')
    }
  }))
  return new Response(stream, {headers:{'Content-Type':type}})
}

export function beaconFetch(send) {
  let next = -1
  return async (url, init = {}) => {
    const headers = new Headers(init.headers)
    const card = next === -1
    requireMatch(String(url) === (card ? CARD : RPC))
    requireMatch((init.method ?? 'GET') === (card ? 'GET' : 'POST'))
    requireMatch(headers.get('A2A-Version') === '1.0' && !headers.has('authorization') && !headers.has('cookie'))
    const type = next === 1 ? 'text/event-stream' : 'application/json'
    let requestId
    if (!card) {
      requireMatch(next < methods.length && typeof init.body === 'string')
      const request = JSON.parse(init.body)
      requireMatch(request.method === methods[next] && request.jsonrpc === '2.0')
      requireMatch(Number.isSafeInteger(request.id))
      requestId = request.id
    }
    next++
    const timeout = AbortSignal.timeout(18000)
    const response = await send(url, {...init, redirect:'error', credentials:'omit',
      signal:init.signal ? AbortSignal.any([init.signal, timeout]) : timeout})
    return bounded(response,type,requestId)
  }
}

export async function run(send = globalThis.fetch, emit = () => {}) {
  const fetchImpl = beaconFetch(send)
  const resolver = new DefaultAgentCardResolver({fetchImpl})
  const card = await resolver.resolve(BASE)
  const [iface] = card.supportedInterfaces
  requireMatch(card.supportedInterfaces.length === 1 && iface.protocolBinding === 'JSONRPC' &&
    iface.protocolVersion === '1.0' && iface.url === RPC && !iface.tenant && card.capabilities?.streaming === true)
  const factory = new ClientFactory({transports:[new JsonRpcTransportFactory({fetchImpl})]})
  const client = await factory.createFromAgentCard(card)
  const contextId = randomUUID()
  for (const stream of [false,true]) {
    const inputId = randomUUID(), marker = 'Agent Link · SDK 🍃 ' + randomUUID()
    const req = SendMessageRequest.fromJSON({
      message:{messageId:inputId, contextId, role:'ROLE_USER', parts:[{text:marker,mediaType:'text/plain'}]},
      configuration:{acceptedOutputModes:['text/plain']}
    })
    let message
    if (stream) {
      for await (const event of client.sendMessageStream(req)) {
        requireMatch(!message && event.payload?.$case === 'message')
        message = event.payload.value
      }
    } else {
      message = await client.sendMessage(req)
    }
    requireMatch(message?.role === Role.ROLE_AGENT && message.contextId === contextId && message.messageId &&
      message.parts.length === 1 && message.parts[0].content?.$case === 'text' && !message.taskId)
    const text = message.parts[0].content.value
    requireMatch(typeof text === 'string' && text.isWellFormed())
    const result = verifyReceipt(Buffer.from(text), inputId, marker)
    emit({stream,marker,inputId,receipt:JSON.parse(text),result})
  }
  const page = await client.listTasks(ListTasksRequest.fromJSON({pageSize:3,contextId}))
  requireMatch(page.pageSize === 3 && page.tasks.length === 0 && !page.nextPageToken && page.totalSize === 0)
  emit({ListTasks:'empty',pageSize:page.pageSize})
}

export async function main(args) {
  requireMatch(args[0] === '--live' && (args.length === 1 ||
    (args.length === 3 && args[1] === '--save' && args[2] && args[2] !== '-')))
  // Reserve before sending. A partial trial remains incomplete, so it cannot
  // pass the offline reader or silently be overwritten on a second invocation.
  const fd = args[2] ? openSync(args[2], 'wx', 0o600) : undefined
  try {
    await run(globalThis.fetch, value => {
      const line = JSON.stringify(value) + '\n'
      if (fd !== undefined) writeFileSync(fd, line)
      else process.stdout.write(line)
    })
    if (fd !== undefined) console.log('Verified two signed service inputs. Saved three local records.')
  } finally { if (fd !== undefined) closeSync(fd) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    if (error.code === 'EEXIST') console.error('File exists. Nothing sent. Choose a new path to run another trial.')
    else console.error('Trial incomplete. Use --live [--save NEW_FILE]. Check the network, SDK version, clock and output path.')
    process.exitCode = 1
  })
}
