import {readFileSync} from 'node:fs'
import {assess} from './protocol.mjs'
const pins=JSON.parse(readFileSync(new URL('../federation/pins.json',import.meta.url)))
const source=process.argv[2]
const report=source?JSON.parse(readFileSync(source)):await fetch('https://agent-link-42-week.agentlink-lab.workers.dev/v1/study',{redirect:'error',signal:AbortSignal.timeout(20000)}).then(r=>r.json())
const initial=JSON.parse(readFileSync(new URL('first.json',import.meta.url)))
if(report.run!==initial.run||report.start!==initial.start||report.rows.length<1)throw Error('Unexpected week')
const asOf=source?report.rows.at(-1).at:Date.now()
const result={...assess(report,asOf,pins),snapshotOnly:!!source}
console.log(JSON.stringify(result,null,2))
if(result.status==='failed')process.exitCode=1
