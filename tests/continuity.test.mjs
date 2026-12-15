import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,realpathSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {continuity,reconcile} from '../scripts/continuity.mjs'

const one='finance-v1:2030-02:还款:0001',two='finance-v1:2030-02:还款:0002'
const no='{"done":false}',yes='{"done":true}',note='{"done":false,"note":"review"}'
const initial={[one]:no,[two]:no}
const first=reconcile({},{known:null,entries:initial})
test('disjoint changes merge but a divergent field blocks the entire batch',()=>{
  const a=reconcile(initial,{known:first.known,entries:{...initial,[one]:yes}})
  const b=reconcile(a.next,{known:first.known,entries:{...initial,[two]:yes}})
  assert.deepEqual(b.next,{[one]:yes,[two]:yes})
  assert.deepEqual(b.pull,{[one]:yes})
  const c=reconcile(a.next,{known:first.known,entries:{[one]:note,[two]:yes}})
  assert.deepEqual(c,{state:'conflict'})
  assert.deepEqual(a.next,{[one]:yes,[two]:no})
  assert.equal(reconcile({}, {known:b.known,entries:initial}).state,'conflict')
})
test('an empty or different browser cannot silently replace or import saved entries',()=>{
  assert.equal(reconcile(initial,{known:null,entries:{}}).state,'available')
  assert.equal(reconcile(initial,{known:null,entries:{[one]:yes}}).state,'conflict')
  assert.deepEqual(reconcile(initial,{known:null,entries:{},restore:true}).pull,initial)
  assert.deepEqual(reconcile(initial,{known:first.known,entries:{}}).pull,initial)
  assert.equal(reconcile({},{known:null,entries:{}}).state,'empty')
})
test('unknown keys, invalid types, corrupt dates and duplicate record IDs cannot enter a checkpoint',()=>{
  for(const entries of [{mail:'{}'},{'finance-mode':'light'},{[one]:'null'},{[one]:'{"done":"true"}'},
    {[one]:'{"done":true,"date":"2030-02-29"}'},{[one]:'{"__proto__":{},"done":false}'},
    {'finance-ledger-v2':'[{"id":"duplicate"},{"id":"duplicate"}]'},{'finance-v1:2030-13:还款:0001':yes}]){
    assert.equal(reconcile(initial,{known:null,entries}).state,'invalid')
  }
})
test('a fresh quote does not remove earlier transaction dates or block a check',()=>{
  const key='finance-quotes-v1',a='2028-06-02',b='2028-06-03'
  const rate=(date,time)=>({date,time,rates:{CNY:'7'}})
  const prior=JSON.stringify({[a]:rate(a,6)})
  const current=JSON.stringify({[a]:rate(a,5),[b]:rate(b,7)})
  const next=reconcile({...initial,[key]:prior},{known:first.known,entries:{...initial,[key]:current,[one]:yes}})
  assert.deepEqual(JSON.parse(next.pull[key]),{[a]:rate(a,6),[b]:rate(b,7)})
  assert.equal(next.next[one],yes)
})
test('opt-in snapshots survive process restarts, keep the previous revision and reject corruption',t=>{
  const dir=mkdtempSync(join(realpathSync(tmpdir()),'continuity-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const service=continuity(dir)
  const seed={known:null,entries:initial}
  assert.equal(service.exchange(seed).state,'disabled')
  writeFileSync(join(dir,'binding.json'),'{"browserSync":1}')
  assert.equal(continuity(dir,true).exchange(seed).state,'disabled')
  const v1=service.exchange(seed)
  assert.equal(continuity(dir).inspect().revision,v1.revision)
  const v2=service.exchange({known:v1.known,entries:{...initial,[one]:yes}})
  assert.notEqual(v1.revision,v2.revision)
  assert.equal(JSON.parse(readFileSync(join(dir,'browser.previous.json'))).revision,v1.revision)
  const path=join(dir,'browser.json')
  assert.equal(statSync(path).mode&0o077,0)
  writeFileSync(path,JSON.stringify({v:1,revision:v2.revision,updated:v2.updated,entries:initial}))
  assert.throws(()=>service.exchange(seed))
  const other=join(dir,'binding.json')
  rmSync(path)
  symlinkSync(other,path)
  assert.throws(()=>service.inspect())
  assert.equal(JSON.parse(readFileSync(other)).browserSync,1)
})
