import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcile} from '../ten47/bilateral.mjs'
import {digest,inspect} from './plan.mjs'
import {digest as legacy} from '../first46/service.mjs'
import native from './native.json' with {type:'json'}
import left from './left-closed.json' with {type:'json'}
import right from './right-closed.json' with {type:'json'}
import a from './left-ack.json' with {type:'json'}
import b from './right-ack.json' with {type:'json'}

test('open queue pair is scoped to this transport and agrees on both shutdown cards',()=>{
 const expected='1a3d66a4bc8976e4cf022e868cdeb413b3ca941d8cb8e0385c5219e5b434ece9'
 const {bundle,rows}=native
 assert.equal(digest(bundle.plan),expected)
 assert.deepEqual(inspect(bundle,rows,expected),native.result)
 assert.throws(()=>inspect(bundle,rows,legacy(bundle.plan)))
 const ack={left:a,right:b},record={bundle,rows,closed:{left,right}}
 const result=reconcile(record,expected,ack)
 assert.equal(result.independentOwnership,null)
 assert.equal(result.separateNamespaces,false)
 assert.equal(result.operatorSignatures,2)
 assert.throws(()=>reconcile(record,expected,{...ack,right:a}))
 assert.throws(()=>reconcile({...record,closed:{left:right,right:left}},expected,ack))
 for(const field of ['offer','call','answer','claim','confirm']){
  const copy=structuredClone(rows)
  copy.left[field]=copy.right[field]
  assert.throws(()=>inspect(bundle,copy,expected))
 }
})
