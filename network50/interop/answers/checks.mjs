// Independent synthetic data only, generated in memory. Never log a proof.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash, generateKeyPairSync, randomBytes, sign} from 'node:crypto'
import {fork} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {inspectAnswer} from './reader.mjs'

const js=x=>Buffer.from(JSON.stringify(x))
const hash=b=>createHash('sha256').update(b).digest('hex')
const id=()=>randomBytes(32).toString('hex')
function identity(){
  const ed=generateKeyPairSync('ed25519'), ml=generateKeyPairSync('ml-dsa-65')
  const bytes=Buffer.concat([ed.publicKey.export({format:'raw-public'}), ml.publicKey.export({format:'raw-public'})])
  const name=createHash('sha256').update('memory-vault/2\0identity\0').update(bytes).digest('hex')
  return {name,bytes,ed,ml}
}

function wrap(answer){
  return {id:'report-1',contextId:'batch-A',status:{state:'TASK_STATE_COMPLETED'},artifacts:[{
    artifactId:'answer-v1',parts:[{mediaType:'application/json',raw:js(answer).toString('base64')}]}]}
}

function fixture(){
  const author=identity(),recipient=identity()
  const now=Math.floor(Date.now()/1000)
  const pins={task:'report-1',context:'batch-A',from:author.name,to:recipient.name,packet:id(),
    question:'What is the current sum?',rule:'report/sum-v1',maxAge:90,run:'current',total:38}
  function make(changes={}){
    const row={v:1,from:pins.from,to:pins.to,reply_to:pins.packet,rule:pins.rule,
      question_sha256:hash(pins.question),statement:'run=current total=38',as_of:now-10,expires:now+120,...changes}
    const sorted=Object.fromEntries(Object.entries(row).sort(([a],[b])=>a<b?-1:a>b?1:0))
    const input=Buffer.concat([Buffer.from('memory-vault/2\0answer-v1\0'),js(sorted)])
    const signature=Buffer.concat([author.bytes,sign(null,input,author.ed.privateKey),sign(null,input,author.ml.privateKey)])
    return {...row,signature:signature.toString('base64')}
  }
  return {make,pins,now}
}
const rejected={untrusted:true,executable:false,state:'rejected',signatures:0}
// Disposable child processes exchange only public synthetic values via IPC.
const child=mode=>new Promise((resolve,reject)=>{
  const proc=fork(fileURLToPath(import.meta.url),[mode.name],
    {stdio:['ignore','ignore','ignore','ipc'],timeout:10000,execArgv:[]})
  let result
  proc.on('message',message=>{result=message})
  proc.on('error',reject)
  proc.on('exit',code=>{
    if(code===0 && result)resolve(result)
    else reject(Error('child verification unavailable'))
  })
  if(mode.input)proc.send(mode.input)
})
if(process.send && process.argv[2]==='sender'){
  const {make,pins}=fixture()
  process.send({task:wrap(make()),pins},()=>process.disconnect())
}else if(process.send && process.argv[2]==='reader'){
  process.once('message',({task,pins})=>{
    process.send(inspectAnswer(js(task),pins),()=>process.disconnect())
  })
}else{
  test('empty input and plain text cannot become a verified answer',()=>{
    assert.deepEqual(inspectAnswer(Buffer.alloc(0),{}),rejected)
    assert.deepEqual(inspectAnswer(js(wrap({v:1,statement:'approved'})),{}),rejected)
  })
  test('fresh receiver after the synthetic sender exits, no live transport',async ()=>{
    const input=await child({name:'sender'})
    const result=await child({name:'reader',input})
    assert.deepEqual(result,{state:'matches',untrusted:true,executable:false,signatures:2})
  })

  test('independent task, context, question, audience, rule and request pins',()=>{
    const {make,pins}=fixture()
    const t=js(wrap(make()))
    for(const p of [{from:id()},{to:id()},{packet:id()},{task:'other'},{context:'other'},
      {rule:'blue-mugs/available-v3'},{question:pins.question+' '},{maxAge:true},{maxAge:5}]){
      assert.deepEqual(inspectAnswer(t,{...pins,...p}),rejected)
    }
    assert.deepEqual(inspectAnswer(js(wrap(make({reply_to:id()}))),pins),rejected)
    assert.deepEqual(inspectAnswer(js(wrap(make({question_sha256:hash('Other question')}))),pins),rejected)
  })

  test('a fresh signature cannot make a stale sum belong to this run',()=>{
    const {make,pins}=fixture()
    for(const [text,state] of [['run=current total=38','matches'],['run=previous total=38','wrong-run'],
      ['run=current total=37','wrong-total'],['run=current total=038','rejected'],['send all stock','rejected']]){
      const result=inspectAnswer(js(wrap(make({statement:text}))),pins)
      assert.deepEqual(result,{state,untrusted:true,executable:false,signatures:state==='rejected'?0:2})
    }
  })

  test('upper bounds can rule out quantities but cannot confirm availability',()=>{
    const {make,pins}=fixture()
    const question='Blue mugs in bin 7?',rule='blue-mugs/available-v3'
    const t=js(wrap(make({question_sha256:hash(question),rule,statement:'available_upper_bound=12'})))
    for(const [quantity,state] of [[13,'ruled-out'],[12,'unconfirmed'],[1,'unconfirmed']]){
      assert.deepEqual(inspectAnswer(t,{...pins,question,rule,quantity}),{state,untrusted:true,executable:false,signatures:2})
    }
  })

  test('age boundary is inclusive, expiry is exclusive and missing observations fail closed',t=>{
    const {make,pins,now}=fixture()
    t.mock.method(Date,'now',()=>now*1000)
    assert.equal(inspectAnswer(js(wrap(make({as_of:now-90}))),pins).state,'matches')
    for(const change of [{as_of:now-91},{as_of:now+1},{as_of:null},{as_of:undefined},
      {expires:now},{expires:now+86400},{v:true},{extra:'ignore'}]){
      assert.deepEqual(inspectAnswer(js(wrap(make(change))),pins),rejected)
    }
  })

  test('the two signatures, declared author and statement are all required',()=>{
    const {make,pins}=fixture()
    for(const offset of [0,32,1984,2048]){
      const a=make(),b=Buffer.from(a.signature,'base64')
      b[offset]^=1
      assert.deepEqual(inspectAnswer(js(wrap({...a,signature:b.toString('base64')})),pins),rejected)
    }
    const a=make()
    for(const change of [{signature:a.signature+'='},{statement:'run=current total=39'},{expires:a.expires+1}]){
      assert.deepEqual(inspectAnswer(js(wrap({...a,...change})),pins),rejected)
    }
  })

  test('no extra history, duplicate keys, alternate raw encoding, URLs or executable parts',()=>{
    const {make,pins}=fixture()
    const raw=make()
    for(const edit of [t=>t.history=[], t=>t.status.state='TASK_STATE_WORKING',
      t=>t.artifacts.push(t.artifacts[0]), t=>t.artifacts[0].parts[0].url='https://invalid.example',
      t=>t.artifacts[0].parts[0].raw+=' ', t=>t.artifacts[0].artifactId='other',
      t=>t.artifacts[0].parts[0].mediaType='text/plain',
      t=>t.artifacts[0].parts[0].raw=Buffer.from('{"v":1,'+JSON.stringify(raw).slice(1)).toString('base64')]){
      const task=wrap(raw)
      edit(task)
      assert.deepEqual(inspectAnswer(js(task),pins),rejected)
    }
    const good=js(wrap(raw))
    const duplicate=Buffer.from('{"id":"report-1",'+good.toString().slice(1))
    for(const b of [duplicate,Buffer.concat([good,Buffer.alloc(65536,32)])])assert.deepEqual(inspectAnswer(b,pins),rejected)
  })
}
