const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const read=file=>readFileSync(resolve(__dirname,'../src',file),'utf8')
const planner=read('features/card-planner/planner.js')
  .replace(/\/\* @include (.*?) \*\//g,(_,file)=>read(file))
  .replace('/*catalog*/null','catalogData')
const points=read('features/points/points.js').replace('/*pointdata*/null','pointData')
const catalogData={held:[],priority:[],products:['a','b'].map(id=>({
  id,issuer:'Bank',name:id,kind:'credit',category:'Travel',fee:0,benefits:[]
}))}
const planKey='finance-us-plan-v1'
const identity=value=>value

// Use the production click and submit handlers with isolated, in-memory tab state.
function tab(script,seed={}){
  const nodes=new Map()
  const el=id=>{
    if(!nodes.has(id))nodes.set(id,{
      value:'',children:[],dataset:{},classList:{toggle(){}},style:{setProperty(){}},
      add(){},replaceChildren(){},querySelector(){return {}},querySelectorAll(){return []},
      focus(){},scrollIntoView(){},showModal(){this.open=true},close(){this.open=false},
      addEventListener(type,listener){this[type]=listener}
    })
    return nodes.get(id)
  }
  const store=new Map()
  let changed
  const bookStore={
    change:work=>work(),
    watch(fn){changed=fn},getItem:key=>store.get(key)??null,
    setItem(key,value){store.set(key,value)}
  }
  const view=runInNewContext(read('lib/views.js')+'\n'+script+'\n'+(script===planner?'planView':'pointsView'),{
    document:{getElementById:el},window:{addEventListener(){}},Option:class {},setInterval(){},
    config:{demo:true},motion(){},today:()=> '2026-12-14',registerZone:identity,
    zoneName:identity,monthLabel:identity,updateProgress(){},catalogData,bookStore,...seed
  })
  function click(id,dataset){
    const button={dataset,closest(){return this}}
    el(id).click({target:button})
  }
  function edit(){
    el('planForm').elements={status:{value:'opened'},opened:{value:'2026-12'},
      note:{value:'draft'},reports:{checked:false},target:{value:''}}
    click('plan',{plan:'detail',id:'a'})
  }
  function external(data,notify=true){
    store.set(planKey,JSON.stringify(data))
    if(notify)changed({key:planKey})
  }
  return {view,el,bookStore,click,edit,external,plan:()=>JSON.parse(store.get(planKey)),
    submit:(id='planForm')=>el(id).onsubmit({preventDefault(){}})}
}

test('a linked debit supersedes an old wish, preserves its note and leaves storage alone on read',()=>{
  const linked={...catalogData,priority:['a'],walletDebits:{a:'2026-12'},
    products:catalogData.products.map(p=>p.id==='a'?{...p,kind:'debit'}:p)}
  const t=tab(planner,{catalogData:linked})
  assert.equal(t.view.counts().wish,0)
  assert.equal(t.bookStore.getItem(planKey),null)
  const old={cards:{a:{status:'wish',pinned:true,note:'local memo'},b:{status:'wish'}},months:{},extra:[]}
  t.external(old)
  assert.equal(t.view.counts().wish,1)
  assert.deepEqual(t.plan(),old)
  t.edit()
  assert.equal(t.el('planForm').elements.status.disabled,true)
  assert.equal(t.el('planForm').elements.opened.disabled,true)
  assert.match(t.el('planBody').innerHTML,/local memo/)
  t.submit()
  assert.equal(t.plan().cards.a.status,'opened')
  assert.equal(t.plan().months.a,'2026-12')
  assert.equal(t.plan().cards.a.note,'draft')
  assert.deepEqual(t.plan().cards.b,old.cards.b)
})

test('saving a card keeps a different card, its opening month and extra accounts from another tab',()=>{
  const t=tab(planner)
  t.edit()
  const external={cards:{b:{status:'opened'}},months:{b:'2026-10'},extra:[{label:'Other',month:'2026-05'}]}
  t.external(external)
  t.submit()
  const result=t.plan()
  assert.equal(result.cards.a.note,'draft')
  assert.deepEqual(result.cards.b,external.cards.b)
  assert.deepEqual(result.months,{b:'2026-10',a:'2026-12'})
  assert.deepEqual(result.extra,external.extra)
})

test('a conflicting card or month keeps the draft visible and reloads the latest plan on close',()=>{
  for(const newer of [{cards:{a:{status:'wish'}},months:{},extra:[]},{cards:{},months:{a:'2026-09'},extra:[]}]){
    const t=tab(planner)
    t.edit()
    t.external(newer,false) // The storage event may still be queued.
    t.submit()
    assert.deepEqual(t.plan(),newer)
    assert.equal(t.el('planDialog').open,true)
    assert.match(t.el('planSaveError').textContent,/另一窗口/)
    t.view.close()
    assert.equal(t.view.counts().wish,newer.cards.a?1:0)
  }
})

test('a stale bulk edit never replaces newer data, and cancel applies deferred storage events',()=>{
  const newer={cards:{b:{status:'applied'}},months:{},extra:[]}
  for(const save of [false,true]){
    const t=tab(planner)
    t.click('plan',{plan:'records'})
    t.external(newer)
    if(save)t.submit('recordForm')
    assert.deepEqual(t.plan(),newer)
    t.view.close()
    assert.equal(t.view.counts().applied,1)
  }
})

test('a failed first points write keeps the reminder active and one retry saves the intended change',()=>{
  const p={id:'demo',name:'Example',type:'航空',unit:'pts',balance:100,
    lots:[{date:'2027-01-12',amount:100}],spend:[],validity:[],sources:{}}
  const t=tab(points,{pointData:[p]})
  t.el('points').hidden=true
  t.click('points',{action:'detail',pt:p.id})
  assert.equal(t.view.alerts(),1)
  const {setItem}=t.bookStore
  t.bookStore.setItem=()=>{throw Error('quota')}
  t.click('ptBody',{action:'done',index:'0'})
  assert.match(t.el('ptError').textContent,/保存失败/)
  assert.equal(t.view.alerts(),1)
  t.bookStore.setItem=setItem
  t.click('ptBody',{action:'done',index:'0'})
  assert.equal(t.view.alerts(),0)
  assert.equal(JSON.parse(t.bookStore.getItem('finance-points-v1:demo')).lots[0].done,true)
  assert.equal(p.lots[0].done,undefined)
})
