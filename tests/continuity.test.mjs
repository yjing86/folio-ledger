import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,realpathSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runInNewContext} from 'node:vm'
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
  const restore={known:null,entries:{},restore:true,restoreRevision:v1.revision}
  assert.equal(service.exchange(restore).state,'conflict')
  assert.equal(service.exchange({...restore,restoreRevision:v2.revision}).pull[one],yes)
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

function browser(saved){
  const code=readFileSync(new URL('../src/features/portal/continuity.js',import.meta.url),'utf8')
  const net={revision:'v1',state:'ok',sent:[],get:0,captures:0},events={}
  let timer,raw=saved,entries=initial
  const backups=new Map(),nodes=[]
  net.backups=backups
  net.alerts=[]
  const target={addEventListener:(name,cb)=>{events[name]=cb},dispatchEvent(){}}
  target.body={append(){}}
  target.createElement=tag=>{
    const node={tag,append(){},setAttribute(){},remove(){},close(value){this.returnValue=value;this.onclose()},
      showModal(){net.dialog(nodes)}}
    nodes.push(node)
    return node
  }
  const view=runInNewContext(code+'\n;continuityView',{
    alert:x=>net.alerts.push(x),window:target,document:target,config:{demo:false},CustomEvent:class{},AbortSignal,crypto:globalThis.crypto,TextEncoder,
    clearTimeout:()=>{timer=null},setTimeout:cb=>timer=cb,setInterval:cb=>events.interval=cb,
    bookStore:{
      available:true,watch:cb=>events.otherTab=cb,getItem:k=>k==='orbit-browser-copy-v1'?raw:backups.get(k),
      setItem:(k,v)=>{if(k==='orbit-browser-copy-v1')raw=v;else backups.set(k,v)},change:cb=>cb()
    },
    portalTransfer:{shared:k=>k===one,capture:()=>{net.captures++;return entries},validateCopy(){},label:k=>k,receive:pull=>{entries={...entries,...pull};net.received=pull}},
    fetch:async(_url,init)=>{
      if(init.method!=='PUT'){
        net.get++
        return {ok:true,json:()=>({state:'ready',revision:net.revision})}
      }
      net.sent.push(JSON.parse(init.body))
      if(net.exchange)return {ok:true,json:()=>net.exchange(net.sent.at(-1))}
      if(net.wait)await net.wait()
      return {ok:true,json:()=>({state:net.state,revision:net.revision,known:{},pull:{}})}
    }
  })
  view.start({workspace:'demo'})
  return {view,net,events,run:()=>timer(),edit:value=>{entries={...entries,[one]:value};events['orbit:stored']({detail:one})}}
}

test('focus and visibility refresh only metadata while edits and changed versions still synchronize',async()=>{
  const {view,net,events,run,edit}=browser()
  await run()
  const first=net.captures
  events.focus()
  events.visibilitychange()
  await run()
  assert.equal(net.get,2)
  assert.equal(net.captures,first)
  assert.equal(net.sent.length,1)
  edit(yes)
  events.pageshow({persisted:true})
  await run()
  assert.equal(net.sent[1].entries[one],yes)
  events.otherTab({key:one})
  await run()
  net.revision='v2'
  events.focus()
  await run()
  view.recheck()
  await run()
  assert.equal(net.sent.length,5)
})
test('a deferred restore only applies the inspected revision and never runs on a passive focus',async()=>{
  const {view,net,events,run}=browser()
  net.state='available'
  await run()
  events.focus()
  await run()
  assert.equal(net.sent.length,1)
  assert.equal(view.status().state,'available')
  net.revision='v2'
  await view.restore()
  assert.equal(net.sent.at(-1).restore,false)
  assert.equal(view.status().state,'available')
  net.state='ok'
  await view.restore()
  assert.equal(net.sent.at(-1).restoreRevision,'v2')
  assert.equal(view.status().state,'ready')
})
test('a local edit arriving during a pending exchange survives a concurrent focus',async()=>{
  const {net,events,run,edit}=browser()
  net.wait=async()=>{edit(note);events.focus();net.wait=null}
  await run()
  await run()
  assert.equal(net.sent.length,2)
  assert.equal(net.sent[1].entries[one],note)
})

test('a changed workspace can reconnect only to an identical saved copy without uploading edits',async()=>{
  const {createHash}=await import('node:crypto')
  const revision=createHash('sha256').update(JSON.stringify(Object.entries(initial))).digest('hex')
  const old=JSON.stringify({workspace:'prior',revision,known:first.known})
  const ok=browser(old)
  ok.net.revision=revision
  await ok.run()
  assert.equal(ok.view.status().state,'ready')
  assert.equal(ok.net.sent.length,0)
  ok.edit(yes)
  await ok.run()
  assert.deepEqual(ok.net.sent[0].known,first.known)
  const mismatch=browser(old)
  mismatch.net.revision=revision
  mismatch.edit(yes)
  await mismatch.run()
  assert.equal(mismatch.view.status().state,'workspace')
  assert.equal(mismatch.net.sent.length,0)
})

async function divergent(){
  const ctx=browser(JSON.stringify({workspace:'old',known:{}}))
  ctx.edit(yes)
  await ctx.run()
  const remote={[one]:no,[two]:no}
  ctx.net.exchange=change=>({...reconcile(remote,change),revision:'reviewed'})
  return ctx
}
test('canceling the review sends no browser values and keeps the mismatch visible',async()=>{
  const {net,view}=await divergent()
  net.dialog=nodes=>nodes.find(n=>n.textContent==='取消').onclick()
  await view.review()
  assert.equal(net.alerts.length,0)
  assert.deepEqual(net.sent.map(s=>s.entries),[{}])
  assert.equal(net.backups.size,0)
  assert.equal(view.status().state,'workspace')
})
test('explicitly choosing an unchecked copy preserves the previous browser value in backup',async()=>{
  const {net,view}=await divergent()
  net.dialog=nodes=>{
    const apply=nodes.find(n=>n.textContent==='合并并恢复同步')
    assert.equal(apply.disabled,true)
    nodes.filter(n=>n.type==='radio')[1].onchange()
    assert.equal(apply.disabled,false)
    apply.onclick()
  }
  await view.review()
  assert.equal(net.alerts.length,0)
  assert.equal(net.sent[1].restoreRevision,'reviewed')
  assert.equal(net.received[one],no)
  assert.equal(JSON.parse(net.backups.get('orbit-before-reconnect-v1')).entries[one],yes)
  assert.equal(view.status().state,'ready')
})
test('an edit during review invalidates confirmation before sending any values',async()=>{
  const {net,view,edit}=await divergent()
  net.dialog=nodes=>{
    nodes.find(n=>n.type==='radio').onchange()
    edit(note)
    nodes.find(n=>n.textContent==='合并并恢复同步').onclick()
  }
  await view.review()
  assert.equal(net.alerts.length,1)
  assert.equal(net.sent.length,1)
  assert.equal(net.received,undefined)
  assert.equal(view.status().state,'workspace')
})
