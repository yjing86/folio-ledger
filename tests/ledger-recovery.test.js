const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')

const source=file=>readFileSync(join(__dirname,'..','src/features',file+'.js'),'utf8')
const ledger=source('ledger/ledger').replace('/* @include features/ledger/categories.js */',source('ledger/categories'))
  .replace('/* @include features/reports/report.js */',source('reports/report'))
const day='2026-04-22'
const manual={id:'manual-example',日期:day,状态:'已入账',金额:'4.50',币种:'CNY',分类:'交通',类型:'支出'}
const settled={id:'settlement-2026',amount:121}
const lost={...manual,id:'old-capture',来源:'截图',备注:'<sensitive-details>'}
const key='finance-ledger-v2'
const noop=()=>{}

// Drive the production read, report, save and backup paths without DOM, network or disk storage.
function setup(raw,fixed=[]){
  const state={raw,writes:[],downloads:[],alerts:[]}
  const fields=[...Object.keys(manual),'来源','备注','时区','汇率']
  const pack={fields,rows:fixed.map(row=>fields.map(k=>row[k]??'')),adjustments:[],audit:[],retired:['retired'],transfers:[],refundReceipts:[],investment:['投资收益','投资亏损']}
  const nodes={
    'finance-source':{textContent:JSON.stringify(pack),remove:noop},
    'money-nav':{after(n){nodes[n.id]=n}}
  }
  const document={
    getElementById:id=>nodes[id],body:{append:noop},querySelectorAll:()=>[],querySelector:()=>null,addEventListener:noop,
    createElement(tag){
      const input={},buttons=[]
      return {dataset:{},setAttribute(k,v){this[k]=v},remove(){delete nodes[this.id]},append:noop,
        showModal(){state.dialog={buttons,input}},click(){if(tag==='a')state.downloads.push(this.href)},
        querySelector(k){return k==='input'?input:buttons[0]},
        querySelectorAll(){return buttons},
        set innerHTML(s){this.html=s;for(const match of s.matchAll(/<button[^>]*>([^<]+)<\/button>/g))buttons.push({label:match[1]})}}
    }
  }
  const bookStore={
    change:work=>work(),
    getItem(k){assert.equal(k,key);if(state.denied)throw Error('denied');return state.raw},
    setItem(k,next){assert.equal(k,key);state.writes.push(next);state.raw=next},
    watch(cb){state.changed=()=>cb({key})}
  }
  state.warning=()=>nodes['ledger-recovery']
  state.finance=runInNewContext(source('reports/settlement-state')+'\n'+ledger+'\n;finance',{
    document,bookStore,config:{book:'UTC',demo:true},today:()=>day,Blob,
    URL:{createObjectURL:b=>b},setTimeout:noop,queueMicrotask:noop,setInterval:noop,window:{addEventListener:noop},
    alert:m=>state.alerts.push(m),confirm:()=>true,
    createLedgerUI(api){state.ui=api;return {show:noop,refresh:noop,close:noop}},
    createInventory:()=>({notice:noop,close:noop}),createRateService:()=>({snapshot:()=>({}),sync:noop,status:()=>({})})
  })
  state.finance.show('#ledger')
  return state
}

test('a lost screenshot leaves independent edits and annual settlement visible without touching storage',async()=>{
  const raw='\n'+JSON.stringify([lost,manual,settled],null,2)+'\n'
  const s=setup(raw)
  assert.equal(s.finance.snapshot().expense,450)
  assert.match(s.finance.snapshot().warning,/1 笔找不到原始明细/)
  assert.equal(s.ui.rows().find(r=>r.id===settled.id).金额,'1.21')
  assert.equal(s.ui.rows().length,2)
  assert.equal(s.warning().role,'alert')
  assert.match(s.warning().html,/1 笔找不到原始明细/)
  assert.doesNotMatch(s.warning().html,/sensitive/)
  assert.equal(s.ui.save({...manual,金额:'8'}),false)
  s.warning().querySelector('button').onclick()
  const [valid,restore,,original]=s.dialog.buttons
  assert.equal(restore.disabled,true)
  original.onclick()
  valid.onclick()
  assert.equal(await s.downloads[0].text(),raw)
  const backup=JSON.parse(await s.downloads[1].text())
  assert.deepEqual(backup.changes.map(x=>x.id),[manual.id,settled.id])
  assert.equal(backup.demo,true)
  assert.equal(s.raw,raw)
  assert.deepEqual(s.writes,[])
})

test('duplicates, malformed rows and invalid annual totals stay isolated even when other rows are usable',()=>{
  const s=setup(JSON.stringify([null,manual,{...manual,金额:'0'},settled,{id:'settlement-2027',amount:'?'},
    {...manual,id:'manual-good'},{...manual,id:'retired'}]))
  assert.match(s.warning().html,/4 笔格式异常或编号重复/)
  assert.deepEqual(Array.from(s.ui.rows(),r=>r.id),['manual-good',settled.id])
  assert.deepEqual(s.writes,[])
})

test('invalid JSON, wrong root types and empty stored strings allow exact raw recovery only',async()=>{
  for(const raw of ['[{"id":', '{}', 'null','']){
    const s=setup(raw)
    s.ui.openBackup()
    const [valid,restore,,original]=s.dialog.buttons
    assert.equal(valid.disabled,true)
    assert.equal(restore.disabled,true)
    original.onclick()
    assert.equal(await s.downloads[0].text(),raw)
    assert.equal(s.ui.save(manual),false)
    assert.deepEqual(s.writes,[])
  }
})

test('valid input works as usual while invalid backup and migration payloads are rejected in full',async()=>{
  const s=setup(null)
  assert.equal(s.warning(),undefined)
  assert.equal(s.ui.save(manual),true)
  assert.equal(s.writes.length,1)
  const retired={...lost,id:'retired'}
  assert.equal(s.finance.validateImport([retired,manual]).length,1)
  for(const bad of [[manual,lost],[manual,manual],[manual,null]]){
    assert.throws(()=>s.finance.validateImport(bad))
    s.ui.openBackup()
    assert.equal(s.dialog.buttons[1].disabled,false)
    s.dialog.input.files=[{text:async()=>JSON.stringify({version:2,demo:true,changes:bad})}]
    await s.dialog.input.onchange()
    assert.equal(s.writes.length,1)
  }
})

test('save rechecks storage and the warning clears only when a valid source returns',()=>{
  const s=setup(JSON.stringify([manual]))
  s.raw=JSON.stringify([manual,lost])
  assert.equal(s.ui.save({...manual,金额:'9'}),false)
  s.changed()
  assert.ok(s.warning())
  s.finance.show('#health')
  assert.equal(s.warning(),undefined)
  s.finance.show('#today')
  assert.ok(s.warning())
  s.denied=true
  s.changed()
  assert.match(s.warning().html,/权限/)
  s.ui.openBackup()
  assert.equal(s.dialog.buttons.length,3)
  assert.equal(s.dialog.buttons[0].disabled,true)
  s.denied=false
  s.raw=JSON.stringify([manual])
  s.changed()
  assert.equal(s.warning(),undefined)
  assert.equal(s.finance.snapshot().warning,'')
  assert.deepEqual(s.writes,[])
  assert.equal(s.ui.save({...manual,金额:'9'}),true)
})

test('a stale form cannot overwrite or ignore a newer edit, even after a storage refresh',()=>{
  for(const action of [{金额:'9.00'},{状态:'忽略'}]){
    const s=setup(JSON.stringify([manual]))
    const version=s.ui.editVersion(manual.id)
    const draft={...s.ui.rows()[0],...action,备注:'unsaved draft'}
    const latest=JSON.stringify([{...manual,备注:'saved in another tab'}])
    s.raw=latest
    s.changed()
    assert.equal(s.ui.save(draft,version),false)
    assert.equal(draft.备注,'unsaved draft')
    assert.equal(s.raw,latest)
    assert.match(s.alerts.at(-1),/草稿/)
    assert.deepEqual(s.writes,[])
  }
})

test('removing an edit or adding the first edit of a fixed row invalidates an open form',()=>{
  const fixed={...manual,id:'capture-1',来源:'截图'}
  const s=setup(null,[fixed])
  const initial=s.ui.editVersion(fixed.id)
  s.raw=JSON.stringify([{...fixed,金额:'9.00'}])
  assert.equal(s.ui.save({...fixed,状态:'忽略'},initial),false)
  s.changed()
  const modified=s.ui.editVersion(fixed.id)
  s.raw=null
  assert.equal(s.ui.save({...fixed,金额:'3.00'},modified),false)
  assert.deepEqual(s.writes,[])
})

test('changes to other rows survive a valid save, including projected future statuses',()=>{
  const future={...manual,日期:'2026-05-02',状态:'预记'}
  const s=setup(JSON.stringify([future]))
  const original=s.ui.editVersion(future.id)
  const draft={...s.ui.rows()[0],备注:'updated'}
  assert.equal(draft.状态,'计划')
  s.raw=JSON.stringify([settled,future,{...manual,id:'manual-another'}])
  assert.equal(s.ui.save(draft,original),true)
  const saved=JSON.parse(s.raw)
  assert.equal(saved.length,3)
  assert.deepEqual(saved.find(row=>row.id===settled.id),settled)
  assert.equal(saved.find(row=>row.id==='manual-another').金额,manual.金额)
  const updated=saved.find(row=>row.id===future.id)
  assert.equal(updated.状态,'预记')
  assert.equal(updated.备注,'updated')
})
