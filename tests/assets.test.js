const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const code=readFileSync(resolve(__dirname,'../src/features/assets/model.js'),'utf8')
const {assetModel,assetTotals,assetTimeline,costAt,validateAsset}=runInNewContext(code+'\n;({assetModel,assetTotals,assetTimeline,costAt,validateAsset})')
const base={id:'test',name:'Device',category:'Other',date:'2026-03-07',price:100,currency:'CNY',links:[],saleLinks:[],extras:[]}
const fx={status:()=>({q:true}),quote:(r,to)=>r.币种===to?{value:Math.round(+r.金额*100)}:
  r.币种==='USD'&&to==='CNY'&&r.日期>='2026'?{value:Math.round(+r.金额*(+r.汇率||7)*100)}:
  r.折算日期&&to==='USD'&&r.币种==='CNY'?{value:Math.round(+r.金额*100/7)}:null}
const bill={id:'bill',日期:'2026-03-08',类型:'支出',金额:'30.00',币种:'USD',汇率:'7.2',状态:'已入账'}
const make=(rows=[],currency='CNY')=>assetModel({today:()=>'2026-03-10',rows,base:currency,fx}).evaluate

test('calendar dates include purchase and retirement days, with a fixed net cost after sale',()=>{
  const i=make()({...base,end:'2026-03-08',sale:5,saleCurrency:'USD',target:10})
  assert.equal(i.days,2)
  assert.equal(i.daily,3250)
  assert.equal(i.eta,'2026-03-13')
  assert.equal(costAt(i,'2026-03-07'),10000)
  assert.equal(costAt(i,'2026-03-08'),6500)
  assert.equal(make()({...base,date:'2026-03-10'}).days,1)
})

test('included attachments, later purchases and resale each affect the timeline once',()=>{
  const i=make()({...base,extras:[{name:'case',date:'2026-03-08',included:true,amount:10,links:[]},
    {name:'repair',date:'2026-03-09',currency:'USD',amount:2,links:[]}]})
  assert.equal(i.cost,11400)
  assert.deepEqual(Array.from(assetTimeline([i],'2026-03-10'),p=>p.value),[9000,10000,11400,11400])
})

test('linked spending and refunds follow edits and manual exchange rates only when selected',()=>{
  const rows=[bill,{...bill,id:'refund',类型:'退款',金额:'10.00'}]
  const record={...base,links:['bill','refund'],sync:true}
  assert.equal(make(rows)(record).invested,14400)
  assert.equal(make(rows)({...record,sync:false}).invested,10000)
  assert.equal(make(rows)({...record,sync:false}).review,true)
  rows[1].状态='忽略'
  const v=make(rows)(record)
  assert.ok(v.review&&v.buy.invalid)
  assert.equal(v.cost,10000)
})

test('missing prices never become zero-cost assets and historical approximations are marked',()=>{
  const a=make()({...base,currency:'XYZ'})
  const b=make([],'USD')({...base,date:'2023-01-01'})
  const c=make()({...base,date:'2027-01-01'})
  assert.ok(b.estimated)
  assert.equal(a.cost,null)
  const totals=assetTotals([a,b,c])
  assert.deepEqual([totals.missing,totals.estimated,totals.priced,totals.active],[1,1,1,2])
})

test('invalid data and duplicate transaction links fail validation',()=>{
  const valid=a=>validateAsset(a,s=>/^\d{4}-\d\d-\d\d$/.test(s))
  assert.equal(valid(base).id,'test')
  for(const patch of [{links:['one','one']},{price:-1},{end:'2026-01-01'},{photo:'https://example.com/private'},
    {currency:'bad'},{id:'__proto__'},{links:['one'],extras:[{name:'repair',amount:1,links:['one']}]}])
    assert.throws(()=>valid({...base,...patch}))
})

const createAssetStore=runInNewContext(code+'\n'+readFileSync(resolve(__dirname,'../src/features/assets/store.js'),'utf8')+'\n;createAssetStore')
test('later receipt imports survive local favourite edits, attachment edits and failed saves',()=>{
  let data=null
  const storage={getItem:()=>data,setItem:(k,v)=>{data=v}}
  const original={...base,links:['pay'],extras:[{name:'One',amount:1,links:['uno']}]}
  const edited=createAssetStore([original],()=>true,storage)
  edited.write({...original,favorite:true,extras:[{...original.extras[0],name:'Changed'}]})
  const second={name:'Two',amount:3,links:['dos']}
  const next=createAssetStore([{...original,extras:[...original.extras,second]}],()=>true,storage)
  assert.deepEqual(Array.from(next.get('test').extras,e=>e.name),['Changed','Two'])
  assert.equal(next.get('test').favorite,true)
  assert.throws(()=>next.write({...base,id:'other',links:['dos']}))
  storage.setItem=()=>{throw Error('quota')}
  assert.throws(()=>next.write(null,'test'))
  assert.equal(next.all().length,1)
})

test('small daily goals keep three decimals and do not move with display currency',()=>{
  const a={...base,price:1.01,target:.005}
  assert.equal(make()(a).required,202)
  assert.equal(make([],'USD')(a).required,202)
  const b={...base,price:3,target:.1,extras:[{name:'service',currency:'USD',amount:1,rate:'7.3',links:[]}]}
  assert.equal(make([],'USD')(b).required,103)
})

test('standalone purchases skip only the purchase link check',()=>{
  const separate={...base,standalone:true}
  assert.equal(make()(separate).review,false)
  assert.equal(make()({...separate,extras:[{name:'repair',amount:2,links:[]}]}).review,true)
  assert.equal(make()({...separate,links:['missing']}).review,true)
  assert.equal(make()({...separate,currency:'XYZ'}).review,true)
})

test('a finish is optional and does not affect costs or transaction links',()=>{
  const item=validateAsset({...base,finish:'Silver'},()=>true)
  assert.equal(make()(item).cost,make()(base).cost)
  assert.deepEqual(item.links,base.links)
  assert.throws(()=>validateAsset({...base,finish:'X'.repeat(49)},()=>true))
  assert.throws(()=>validateAsset({...base,finish:{}},()=>true))
})
