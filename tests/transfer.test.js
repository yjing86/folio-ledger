const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const source=path=>readFileSync(join(__dirname,'..','src',path),'utf8')
const code=source('features/portal/transfer.js')
  .replace(/\/\* @include (.*?) \*\//g,(_,file)=>source(file))
  .replace('return {open,shared,capture,receive,validateCopy,label}','return {snapshot,preview,apply,parse,capture,shared,receive,validateCopy,label}')+'\nportalTransfer'
const task='finance-v1:2031-01:还款:0001'
const retired='finance-v1:2031-01:还款:0002'
const fee='waiver:0003 / 0004'
const ledger='finance-ledger-v2'
const change=JSON.stringify({done:true,date:'2031-01-06',note:'example'})
const mode='finance-mode'
const simple={key:mode,raw:'auto'}
const packet=(...entries)=>({format:'folio-finance-browser-v1',demo:false,created:'2031-01-02T00:00:00Z',entries})
const rows=(...items)=>({key:ledger,raw:JSON.stringify(items)})
function make(initial={},demo=false){
  const prefix=demo?'folio-demo:':''
  const store=new Map(Object.entries(initial))
  const localStorage={
    get length(){return store.size},
    key:i=>[...store.keys()][i],
    removeItem:key=>store.delete(key)
  }
  const bookStore={
    getItem:key=>store.get(prefix+key)??null,
    setItem:(key,raw)=>store.set(prefix+key,raw)
  }
  const finance={
    validateImport(items){
      if(items.some(r=>r.id==='missing'))throw Error()
      return items.filter(r=>r.id!=='retired')
    },
    previewDevices(items){
      const links=items.flatMap(r=>r.patch?.links||[])
      if(new Set(links).size<links.length)throw Error('conflicting links')
    }
  }
  const api=runInNewContext(code,{window:{localStorage,dispatchEvent(){}},StorageEvent:class {},bookStore,config:{demo},finance,
    tasks:[['还款','0001'],['年费','0003 / 0004'],['返现选类','0001']]})
  return {store,bookStore,...api}
}
test('continuity excludes display options and retired accounts and validates every incoming edit first',()=>{
  const m=make({[task]:change,[retired]:change,[mode]:'dark','orbit-view-v1:checks.pending':'true'})
  assert.deepEqual({...m.capture()},{[task]:change})
  assert.throws(()=>m.receive({[task]:'{"done":false}',[retired]:change}))
  assert.throws(()=>m.receive({[task]:'{"done":"no"}'}))
  assert.equal(m.store.get(task),change)
  m.receive({[task]:'{"done":false}'})
  assert.equal(m.store.get(task),'{"done":false}')
})
test('monthly category selection migrates independently of other checks with the same suffix',()=>{
  const key='finance-v1:2031-01:返现选类:0001'
  const source=make({[task]:change,[key]:change})
  const target=make({[task]:change})
  const result=target.preview(source.snapshot())
  assert.equal(result.added,1)
  target.apply(result,true)
  assert.equal(target.store.get(key),change)
  assert.equal(target.store.size,2)
})
test('export preserves scoped inactive checks and waiver history, never unrelated or other-origin data',()=>{
  const privateSeed={
    [mode]:'dark',[task]:change,[retired]:change,'waiver:0002':'{"2030-09":true}',
    'finance-v1:2031-01:还款:sample.svg':change,
    'finance-v1:bad:还款:0003':change,'waiver:unrelated':'ignore',
    'medical':'local','mail':'local',['folio-demo:'+mode]:'light'
  }
  const {snapshot,preview}=make(privateSeed)
  const data=snapshot()
  assert.equal(data.format,packet().format)
  assert.equal(data.entries.length,5)
  assert.equal(data.entries.find(r=>r.key===retired).raw,change)
  const info=preview(data,true)
  assert.equal(info.added,2)
  assert.equal(info.issues,3)
  assert.equal(info.plan.length,0)
  const example=make(privateSeed,true).snapshot()
  assert.equal(example.entries.length,1)
  assert.equal(example.entries[0].raw,'light')
  assert.throws(()=>preview(example),/演示版/)
  assert.throws(()=>make({},true).preview(data),/演示版/)
})
test('export retains explicit retired account identities without widening the key scope',()=>{
  const key='finance-v1:2031-01:还款:orbit-travel-2'
  const waiver='waiver:orbit-travel-2'
  const {snapshot}=make({[key]:change,[waiver]:'{"2030-03":true}',
    [key+':other']:change, 'waiver:orbit-':'{}', 'waiver:orbit-A/B':'{}'})
  assert.deepEqual(Array.from(snapshot().entries,r=>r.key).sort(),[key,waiver])
})
test('an old v1 file splits new, duplicate, conflicting, and unreadable items before opt-in',()=>{
  const {store,preview,apply}=make({[mode]:'light',[task]:change})
  const old=packet(simple,{key:task,raw:'{"note":"example","date":"2031-01-06","done":true}'},
    {key:retired,raw:change},{key:'finance-view',raw:'grid'},{key:'finance-us-plan-v1',raw:'{'},null,
    {key:'mail',raw:'secret'})
  const result=preview(old)
  assert.equal(result.added,1)
  assert.equal(result.issues,5)
  assert.equal(result.totals.get('费用与还款检查').repeat,1)
  assert.equal(result.totals.get('显示偏好').conflict,1)
  assert.equal(result.review.length,3)
  assert.equal(result.review.some(e=>e.raw==='secret'),false)
  assert.throws(()=>apply(result,false),/仅补入/)
  assert.equal(store.size,2)
  apply(result,true)
  assert.equal(store.get(mode),'light')
  assert.equal(store.get(task),change)
  assert.equal(store.get('finance-view'),'grid')
  assert.equal(store.size,3)
})
test('ledger salvage is per row, preserves local metadata, and never picks duplicate IDs',()=>{
  const original=[{id:'a',note:'local',tag:'retained'},{id:'retired'}]
  const {store,preview,apply}=make({[ledger]:JSON.stringify(original)})
  const incoming=rows({id:'a',note:'new'},{id:'missing'},{id:'retired'},
    {id:'same'},{id:'same'},{id:'fresh'},null)
  const result=preview(packet(incoming))
  assert.equal(result.added,1)
  assert.equal(result.issues,6)
  assert.equal(result.review[0].raw,incoming.raw)
  apply(result,true)
  assert.deepEqual(JSON.parse(store.get(ledger)),original.concat({id:'fresh'}))
  assert.equal(preview(packet(incoming)).added,0)
})
test('a corrupt local ledger is left byte-for-byte intact and does not stop a separate safe import',()=>{
  const {store,preview,apply}=make({[ledger]:'[broken'})
  const result=preview(packet(rows({id:'a'}),simple))
  assert.equal(result.issues,1)
  apply(result,true)
  assert.equal(store.get(ledger),'[broken')
  assert.equal(store.get(mode),'auto')
})
test('waiver months merge independently and existing values win, including false',()=>{
  const {store,preview,apply}=make({[fee]:'{"2031-03":false}'})
  const result=preview(packet({key:fee,raw:'{"2031-03":true,"2031-09":true,"2031-13":false}'}))
  assert.equal(result.issues,2)
  assert.equal(result.added,1)
  apply(result,true)
  assert.deepEqual(JSON.parse(store.get(fee)),{'2031-03':false,'2031-09':true})
})
test('colliding device ownership skips the new group without mutating local devices',()=>{
  const key='folio-devices-v1',raw=id=>JSON.stringify([{id,patch:{links:['one']}}])
  const {store,preview,apply}=make({[key]:raw('a')})
  const result=preview(packet({key,raw:raw('b')},simple))
  assert.equal(result.issues,1)
  apply(result,true)
  assert.equal(store.get(key),raw('a'))
  assert.equal(store.get(mode),'auto')
})
test('unsafe envelope, duplicate keys and embedded untrusted data never trigger an implicit write',()=>{
  const {preview,parse,apply,store}=make()
  assert.throws(()=>preview({entries:[]}))
  assert.throws(()=>parse('{"__proto__":{}}'))
  const result=preview(packet(simple,simple,{key:task,raw:'{"constructor":5,"done":true}'},
    {key:'folio-demo:finance-mode',raw:'light'}))
  assert.equal(result.issues,4)
  assert.equal(result.added,0)
  apply(result,true)
  assert.equal(store.size,0)
})
test('stale previews and quota errors roll back earlier writes while preserving new external data',()=>{
  const {store,preview,apply,bookStore}=make()
  const input=packet(simple,{key:task,raw:change})
  const result=preview(input)
  store.set(task,'{"done":false}')
  assert.throws(()=>apply(result),/已更新/)
  assert.equal(store.has(mode),false)
  assert.equal(store.get(task),'{"done":false}')
  store.clear()
  const put=bookStore.setItem
  bookStore.setItem=(k,v)=>{if(k===task)throw Error('quota');put(k,v)}
  assert.throws(()=>apply(preview(input)),/已撤回/)
  assert.equal(store.size,0)
})
