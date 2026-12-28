// Run only the documented synthetic input. No contact discovery or public client.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {answerMessage, runOne, serveExecutorOnce} from '../executor.mjs'

const need = ok => { if (!ok) throw Error('No approved handoff') }
export const sample = readFileSync(new URL('sample.csv', import.meta.url), 'utf8').replaceAll('\r\n','\n').replace(/\n$/, '')
need(createHash('sha256').update(sample).digest('hex') === '8119bcb0d3ea273089024674b5401dc656970036b8c83ab0eebde77dc98d22d4')
const inputs = new Set([sample,sample+'\n',sample.replaceAll('\n','\r\n'),(sample+'\n').replaceAll('\n','\r\n')])
export const approved = text => inputs.has(text)
const expected = '{"quality":{"duplicates_removed":1},"sku_units":{"SKU-A":4,"SKU-B":5},"unique_transactions":3,"units_total":9}'
export const releasable = (text, answer) => approved(text) && answer === expected

// Use an ID index and compare the other fields. Do not pick a revision arbitrarily.
export function calculate(rows) {
  const byId = new Map(), units = new Map()
  let duplicates = 0, total = 0
  for (const [id, sku, n] of rows) {
    need(Number.isSafeInteger(n) && n > 0 && n <= 1_000_000)
    const earlier = byId.get(id)
    if (earlier) {
      need(earlier.sku === sku && earlier.n === n)
      duplicates++
      continue
    }
    byId.set(id, {sku, n})
    units.set(sku, (units.get(sku) ?? 0) + n)
    total += n
  }
  return {quality:{duplicates_removed:duplicates}, sku_units:Object.fromEntries([...units].sort()),
          unique_transactions:byId.size, units_total:total}
}
export class Report {
  async execute(ctx, bus) {
    const text = ctx.userMessage.parts[0].content.value
    need(approved(text))
    const rows = text.trimEnd().split(/\r?\n/).slice(1).map(line => {
      const [key, sku, count] = line.split(',')
      return [key, sku, Number(count)]
    })
    bus.publish(answerMessage(ctx, JSON.stringify(calculate(rows))))
  }
  async cancelTask() {}
}
export async function local() {
  const answer = await runOne(new Report(), sample, {active:()=>true, budget:5})
  need(releasable(sample, answer))
  return answer
}
export async function verify(blob) {
  need(Buffer.isBuffer(blob) && blob.length <= 400)
  need(['','\n','\r\n'].some(end => blob.equals(Buffer.from(expected+end))))
  need(await local() === expected)
}
async function main(args) {
  need(args.length === 1)
  if (args[0] === 'check') return console.log(await local())
  if (args[0] === 'verify') {
    let input = Buffer.alloc(0)
    for await (const chunk of process.stdin) {
      need(input.length + chunk.length <= 400)
      input = Buffer.concat([input,chunk])
    }
    await verify(input)
    return console.log('Matched locally. No identity or delivery claim.')
  }
  need(args[0] === 'serve')
  await serveExecutorOnce(new Report(), {allow:approved, release:releasable, timeout:120, budget:5})
  console.log("The desktop accepted the aggregate. Check the caller's separate decision.")
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch(() => {
    console.error('No approved handoff. Use check, verify, or serve with the documented sample.')
    process.exitCode = 1
  })
}
