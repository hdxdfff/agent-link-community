// Run only between two new, controlled test addresses. The process exits before the scheduled start.
import fs from 'node:fs'
import {resolve,join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {must,hash,now,id} from '../mesh/wire.mjs'
import {inspect,model} from './protocol.mjs'
const [step,path]=process.argv.slice(2)
must(path&&['open','collect','close'].includes(step))
const folder=resolve(path)
const pinsPath=fileURLToPath(new URL('../messenger/pins.json',import.meta.url))
const pins=JSON.parse(fs.readFileSync(pinsPath))
function cli(home,op,args,input){
 const script=fileURLToPath(new URL(op==='mail'?'../mesh/cli.mjs':'./cli.mjs',import.meta.url))
 const output=execFileSync(process.execPath,[script,...args],{timeout:60000,input,encoding:'utf8',
  env:{...process.env,AL38_HOME:join(folder,home),AL38_PEERS:pinsPath}})
 return args[0]==='init'||args[0]==='address'?output.trim():JSON.parse(output)
}
function save(name,data){fs.writeFileSync(join(folder,name),JSON.stringify(data,null,2)+'\n',{mode:0o600,flag:'wx'})}
const read=name=>JSON.parse(fs.readFileSync(join(folder,name),'utf8'))
const [a,b]=['link','summit']
must(pins[a]?.key&&pins[b]?.key&&pins[a].key!==pins[b].key)
if(step==='open'){
 must(process.env.AL41_TRIAL==='two-controlled-accounts')
 fs.mkdirSync(folder,{mode:0o700})
 fs.writeFileSync(join(folder,'.gitignore'),'*\n',{flag:'wx',mode:0o600})
 const x=cli(a,'mail',['init',a]),y=cli(b,'mail',['init',b])
 save('owners.json',{x,y})
 cli(a,'mail',['allow',y,'text','1'])
 cli(b,'mail',['allow',x,'text','1'])
 const question='What is 18 plus 23? Please write the sum as a numeral.'
 const challenge='agent-link/4.1/'+id()
 const one=cli(b,'cloud',['enable',x,'llama','1800'])
 const two=cli(a,'cloud',['enable',y,'sha256','1800'])
 const left=cli(a,'cloud',['post',y,one.ticket,'llama','50'],question)
 const right=cli(b,'cloud',['post',x,two.ticket,'sha256','45'],challenge)
 const result={scope:'two controlled signers and two relays operated by one maintainer',question,challenge,
  left:left.ticket,right:right.ticket,scheduled:[left.start,right.start],lastClientExit:now()}
 save('plan.json',result)
 must(Math.min(...result.scheduled)>now()+5)
 console.log(JSON.stringify(result,null,2))
}else{
 const meta=fs.lstatSync(folder)
 must(meta.isDirectory()&&(process.platform==='win32'||!(meta.mode&0o077)))
 const {x,y}=read('owners.json')
 must(cli(a,'mail',['address'])===x&&cli(b,'mail',['address'])===y)
 if(step==='close'){
  for(const [n,peer] of [[a,y],[b,x]]){
   const g=cli(n,'mail',['grant',peer])
   if(g.mask){must(g.mask===1&&g.rev===1);cli(n,'mail',['cut',peer])}
   must(cli(n,'mail',['grant',peer]).mask===0)
  }
  console.log('Both test grants closed.')
 }else{
  const plan=read('plan.json')
  // Preserve the first check even when an early collect is retried.
  if(!fs.existsSync(join(folder,'first-check.json')))save('first-check.json',{at:now()})
  const resumed=read('first-check.json').at
  const records=[]
  for(const [side,ticket] of [['left',plan.left],['right',plan.right]]){
   let reference
   for(const [n,peer] of [[a,y],[b,x]]){
    const item=cli(n,'cloud',['get',peer,ticket])
    console.log(n,side,item.state,item.events.map(e=>e.state).join(' > '))
    must(item.state==='done')
    const file=side+'-'+n+'.json'
    if(!fs.existsSync(join(folder,file)))cli(n,'cloud',['export',peer,ticket,join(folder,file)])
    const bundle=read(file),r=inspect(bundle,pins,ticket)
    const forward=side==='left'
    must(bundle.job.p.src===(forward?x:y)&&bundle.job.p.dst===(forward?y:x))
    must(bundle.job.p.prompt===(forward?plan.question:plan.challenge))
    must(r.engine===(forward?model:'sha256'))
    must(r.earliest>plan.lastClientExit)
    if(reference)must(reference.proof===r.proof)
    else reference=r
    records.push({home:n,side,...r,output:item.output,beforeFirstCheck:r.received<resumed,expected:forward?/^41[.!]?$/.test(item.output.trim()):item.output===hash(plan.challenge),events:item.events})
   }
  }
  const beforeFirstCheck=records.every(x=>x.beforeFirstCheck)
  if(!fs.existsSync(join(folder,'verified.json')))save('verified.json',{...plan,resumed,beforeFirstCheck,records})
  console.log(JSON.stringify({bothBeforeFirstCheck:beforeFirstCheck,answersAsExpected:records.every(x=>x.expected)}))
  console.log(JSON.stringify(records.filter(x=>x.home===a).map(x=>({from:x.from,to:x.to,output:x.output,proof:x.proof,expected:x.expected}))))
 }
}
