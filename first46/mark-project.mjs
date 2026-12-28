// Local maintainer tool. An authentic service receipt alone cannot establish
// who controlled that trial. Supply only documented project-generated runs.
import {lstatSync,readFileSync,writeFileSync} from 'node:fs'
import {read} from '../pilot/read.mjs'
import {must} from '../federation/wire.mjs'
import {commitments,prepare} from './project-plan.mjs'

const encode=rows=>JSON.stringify(rows,null,2)+'\n'
function registry(){
 const file=new URL('./project-trials.json',import.meta.url)
 const meta=lstatSync(file)
 must(meta.isFile()&&meta.size<=160*1024)
 const text=readFileSync(file,'utf8').replaceAll('\r\n','\n')
 const rows=JSON.parse(text)
 must(text===encode(rows))
 return rows
}
function* receipts(files){
 for(const path of files)yield read(path)
}

try{
 const [mode,...files]=process.argv.slice(2)
 const candidate=mode==='--prepare-project'?files.shift():null
 must(files.length>0&&files.length<=1024)
 if(mode==='--project-fixtures'){
  process.stdout.write(encode(commitments(receipts(files))))
 }else{
  must(mode==='--check-project'||(mode==='--prepare-project'&&candidate))
  const {result,summary}=prepare(registry(),receipts(files))
  if(candidate)writeFileSync(candidate,encode(result),{flag:'wx',mode:0o600})
  else if(summary.pending)process.exitCode=2
  console.log(JSON.stringify(summary))
 }
}catch{
 console.error('Rejected. Use only documented project trial receipts. See first46/README.md for marker checks and exclusive output paths.')
 process.exitCode=1
}
