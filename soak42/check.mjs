import {readFileSync,appendFileSync} from 'node:fs'
import {compareWeek} from './comparison.mjs'

const args=process.argv.slice(2)
const source=args[0]&&!args[0].startsWith('--')?args.shift():undefined
if(args.length&&(args.length!==2||args[0]!=='--since'||!args[1]||args[1].startsWith('--')))
 throw Error('Usage: node soak42/check.mjs [snapshot.json] [--since previous.json]')
const load=path=>JSON.parse(readFileSync(path))
const previous=args.length?load(args[1]):undefined
let report
if(source)report=load(source)
else{
 const r=await fetch('https://agent-link-42-week.agentlink-lab.workers.dev/v1/study',{redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!r.ok)throw Error('Study HTTP '+r.status)
 report=await r.json()
}
const result=compareWeek(report,{now:source?undefined:Date.now(),previous})
console.log(JSON.stringify(result,null,2))
if(!source&&process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_STEP_SUMMARY){
 const {status,valid,samples,finish,matched}=result
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,[
  '### 4.2 Beacon and both relay cards · '+status,
  '',valid+' valid of '+samples+' observed. The first '+matched+' observations match the saved record.',
  '','The 168-hour study requires all 169 samples through '+finish+'. Each observation covers three project-operated signatures.',
  '','[Live observations](https://agent-link-42-week.agentlink-lab.workers.dev/v1/study)',''
 ].join('\n'))
}
if(result.status==='failed')process.exitCode=1
