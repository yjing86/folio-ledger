const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const code=readFileSync(resolve(__dirname,'../src/features/assets/model.js'),'utf8')
const {assetModel,assetTotals,assetTimeline,costAt,validateAsset,assetDailyAt,assetDailyTimeline}=
  runInNewContext(code+'\n;({assetModel,assetTotals,assetTimeline,costAt,validateAsset,assetDailyAt,assetDailyTimeline})')
const base={id:'test',name:'Device',category:'Other',date:'2026-03-07',price:100,currency:'CNY',links:[],saleLinks:[],extras:[]}
const fx={status:()=>({q:true}),quote:(r,to)=>r.币种===to?{value:Math.round(+r.金额*100)}:
  r.币种==='USD'&&to==='CNY'&&r.日期>='2026'?{value:Math.round(+r.金额*(+r.汇率||7)*100)}:
  r.折算日期&&to==='USD'&&r.币种==='CNY'?{value:Math.round(+r.金额*100/7)}:null}
const bill={id:'bill',日期:'2026-03-08',类型:'支出',金额:'30.00',币种:'USD',汇率:'7.2',状态:'已入账'}
const make=(rows=[],currency='CNY')=>assetModel({today:()=>'2026-03-10',rows,base:currency,fx}).evaluate

test('on-hand cost includes idle devices, drops retirements and never counts future purchases',()=>{
  const old=make()({...base,end:'2026-03-09',sale:10})
  const idle=make()({...base,price:36,id:'second',idle:true})
  const future=make()({...base,id:'future',date:'2026-05-01'})
  const items=[old,idle,future]
  const history=assetDailyTimeline(items,'2026-03-10')
  assert.deepEqual(Array.from(history,p=>p.value),[13600,6800,1200,900])
  assert.equal(history[2].events[0].label,'转卖')
  assert.equal(history[2].owned,1)
  assert.equal(assetTotals(items).daily,900)
  assert.equal(old.daily,3000)
  assert.equal(assetTotals(items).cost,12600)
  assert.equal(assetDailyAt([old],'2026-03-09').value,0)
  assert.equal(assetDailyTimeline([future],'2026-03-10').length,0)
})

test('foreign-currency repairs and refunds take effect on the right day, and principal is never an expense again',()=>{
  const rows=[bill,{...bill,id:'credit',日期:'2026-03-10',类型:'退款',金额:'10',汇率:'7.1'}]
  const item=make(rows)({...base,extras:[
    {name:'instalment',role:'installment',amount:40,links:[],included:true,date:'2026-03-09'},
    {name:'repair',role:'repair',amount:30,links:['bill','credit'],currency:'USD',sync:true,date:'2026-03-08'}]})
  const history=assetDailyTimeline([item],'2026-03-10')
  assert.deepEqual(Array.from(history,p=>p.value),[10000,31600/2,31600/3,24500/4])
  assert.deepEqual(Array.from(history,p=>p.events[0]?.label),['购入','维修',undefined,'退款'])
  assert.equal(item.daily,history.at(-1).value)
})

test('a later missing rate does not rewrite earlier days or make a subtotal a total',()=>{
  const other=make()({...base,id:'b'})
  const expense={name:'case',amount:8,currency:'XYZ',links:[],date:'2026-03-09'}
  const missing=make()({...base,extras:[expense]})
  const h=assetDailyTimeline([missing,other],'2026-03-10')
  assert.equal(h[1].value,10000)
  assert.equal(h[2].value,null)
  assert.equal(h[3].subtotal,2500)
  assert.equal(h[3].missing,1)
  const later=make()({...base,extras:[{...expense,date:'2026-03-20'}]})
  assert.equal(later.additions,0)
  assert.equal(later.daily,2500)
  assert.equal(assetDailyAt([later],'2026-03-10').value,later.daily)
})

test('day windows include their baseline across leap days and preserve jump dates in long histories',()=>{
  const item=make()({...base,date:'2000-01-01',extras:[{name:'service',amount:4,links:[],date:'2024-02-29'}]})
  const h=assetDailyTimeline([item],'2024-03-10',30)
  assert.equal(h.length,31)
  assert.equal(h[0].date,'2024-02-09')
  const long=assetDailyTimeline([item],'2026-03-10',0)
  assert.ok(long.length<740)
  for(const date of ['2000-01-01','2024-02-28','2024-02-29','2026-03-10'])assert.ok(long.some(p=>p.date===date))
})

test('a missing sale quote only affects the lifetime result, never historical on-hand cost',()=>{
  const sold=make()({...base,end:'2026-03-10',sale:20,saleCurrency:'XYZ'})
  assert.equal(sold.cost,null)
  assert.equal(assetDailyAt([sold],'2026-03-09').value,10000/3)
  assert.equal(assetDailyAt([sold],'2026-03-10').value,0)
})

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

test('a refund without posted spending keeps the original device price and its evidence',()=>{
  const refund={...bill,id:'refund',类型:'退款',币种:'CNY',金额:'25'}
  const record={...base,price:1000,links:['refund'],sync:true,target:5}
  const item=make([refund])(record)
  assert.equal(item.invested,100000)
  assert.equal(item.cost,100000)
  assert.equal(item.required,200)
  assert.equal(item.buy.follow,false)
  assert.match(item.buy.refundIssue,/支出/)
  assert.equal(item.buy.total,-2500)
  assert.equal(item.buy.linked[0],refund)
  assert.deepEqual(record.links,['refund'])
  assert.equal(record.price,1000)
  assert.equal(item.review,true)
  assert.equal(assetTotals([item]).review,1)
  assert.equal(make([refund])({...record,sync:false}).review,true)
})

test('payment and refund must have a nonnegative net, including after currency conversion',()=>{
  const payment={...bill,币种:'CNY',金额:'100'}
  const refund={...bill,id:'refund',类型:'退款',金额:'15.00'}
  const record={...base,links:['refund','bill'],sync:true}
  const negative=make([refund,payment])(record)
  assert.equal(negative.buy.total,-800)
  assert.equal(negative.cost,10000)
  assert.match(negative.buy.refundIssue,/超过/)
  assert.equal(negative.review,true)
  const masked=make([{...payment,金额:'10',币种:'USD',汇率:'8'},{...refund,金额:'11',汇率:'7'}])(record)
  assert.equal(masked.buy.total,300)
  assert.equal(masked.review,true)
  assert.equal(masked.invested,10000)
  const full=make([{...refund,币种:'CNY',金额:'100'},payment])(record)
  assert.equal(full.cost,0)
  assert.equal(full.review,false)
  assert.equal(full.buy.follow,true)
  for(const update of [{状态:'待确认'},{金额:'0'},{金额:'-1'},{来源:'历史补充'}]){
    const changed=make([refund,{...payment,...update}])(record)
    assert.equal(changed.review,true)
    assert.equal(changed.invested,10000)
  }
})

test('a refund reduces only its associated accessory or repair, with resale kept separate',()=>{
  const rows=[
    {...bill,id:'included',币种:'CNY',金额:'10'},
    {...bill,id:'repair',币种:'CNY',金额:'40'},
    {...bill,id:'refund',类型:'退款',币种:'CNY',金额:'5'},
    {...bill,id:'sale',类型:'收入',币种:'CNY',金额:'180'}
  ]
  const record={...base,standalone:true,end:'2026-03-10',saleSync:true,saleLinks:['sale'],extras:[
    {name:'case',date:'2026-03-08',included:true,amount:10,links:['included'],sync:true},
    {name:'repair',date:'2026-03-09',amount:40,links:['repair','refund'],sync:true}
  ]}
  const item=make(rows)(record)
  assert.equal(item.review,false)
  assert.equal(item.invested,13500)
  assert.equal(item.recovered,18000)
  assert.equal(item.cost,-4500)
  assert.deepEqual(Array.from(assetTimeline([item],'2026-03-10'),p=>p.value),[9000,10000,13500,-4500])
  const over=make(rows.map(r=>r.id==='refund'?{...r,金额:'50'}:r))(record)
  assert.equal(over.review,true)
  assert.equal(over.extras[1].value,4000)
  assert.equal(over.invested,14000)
})

test('device conflicts leave the newer edit available and concurrent changes to other items survive',()=>{
  let stored=null
  const db={getItem:()=>stored,setItem:(_,raw)=>{stored=raw}}
  const items=[{...base,id:'first',links:[],extras:[]},{...base,id:'second',links:[],extras:[]}]
  const a=createAssetStore(items,()=>true,db),b=createAssetStore(items,()=>true,db)
  const old=b.version('first')
  a.write({...items[0],favorite:true})
  b.write({...items[1],favorite:true})
  assert.throws(()=>b.write({...items[0],name:'stale'},'first',old),/另一窗口/)
  assert.throws(()=>b.write(null,'first',old),/另一窗口/)
  assert.equal(b.get('first').favorite,true)
  assert.equal(b.get('second').favorite,true)
})

test('installment principal stays inside the recorded price, with financing charges billed separately',()=>{
  const asset={...base,standalone:true,extras:[
    {name:'payment',role:'installment',amount:40,date:'2026-03-09',links:[],included:true},
    {name:'interest',role:'finance',amount:3,date:'2026-03-09',links:[]}
  ]}
  const value=make()(validateAsset(asset,()=>true))
  assert.equal(value.paid,4000)
  assert.equal(value.additions,300)
  assert.equal(value.cost,10300)
  assert.equal(costAt(value,'2026-03-07'),10000)
  assert.throws(()=>validateAsset({...asset,extras:[{...asset.extras[0],included:false}]},()=>true))
  assert.throws(()=>validateAsset({...asset,extras:[{...asset.extras[0],role:'unknown'}]},()=>true))
})
test('repairs net their own refunds on the posting date and retain each exchange rate',()=>{
  const rows=[bill,{...bill,id:'credit',日期:'2026-03-10',类型:'退款',金额:'10',汇率:'7.1'}]
  const asset={...base,standalone:true,extras:[{role:'repair',name:'screen',date:'2026-03-08',
    links:['bill','credit'],amount:30,currency:'USD',sync:true}]}
  const item=make(rows)(asset)
  assert.equal(item.additions,14500)
  assert.equal(item.cost,24500)
  assert.equal(costAt(item,'2026-03-07'),10000)
  assert.equal(costAt(item,'2026-03-09'),31600)
  assert.equal(costAt(item,'2026-03-10'),24500)
  assert.deepEqual(Array.from(item.extras[0].receipts,p=>p.quote.value),[21600,7100])
})
test('multiple purchase charges require review and sale freezes the number of days',()=>{
  const rows=[bill,{...bill,id:'another'},{...bill,id:'resale',币种:'CNY',类型:'收入',金额:'120',日期:'2026-03-09'}]
  const source={...base,links:['bill','another'],sync:true,end:'2026-03-09',sale:120,saleLinks:['resale'],saleSync:true}
  const item=make(rows)(source)
  assert.ok(item.review)
  const verified=make(rows)({...source,bundleVerified:true})
  assert.equal(verified.review,false)
  assert.equal(verified.days,3)
  assert.equal(verified.cost,31200)
  assert.equal(verified.daily,10400)
  assert.equal(costAt(verified,'2031-01-01'),verified.cost)
})
test('backup cannot replace newer device edits after preview',()=>{
  let stored=null
  const db={getItem:()=>stored,setItem:(_,value)=>{stored=value}}
  const s=createAssetStore([{...base,links:[]}],()=>true,db)
  s.write({...base,links:[],favorite:true})
  assert.throws(()=>s.restore([],null),/更新/)
  assert.equal(s.get('test').favorite,true)
})

const chartSource=readFileSync(resolve(__dirname,'../src/features/assets/charts.js'),'utf8')
const {valueAxis,chart}=runInNewContext(chartSource+'\n;({valueAxis,chart})',{
  viewPrefs:{pick:(name,list,fallback)=>fallback},assetSpan:(from,to)=>(Date.parse(to)-Date.parse(from))/86400000,
  money:cents=>'¥'+cents/100
})
test('daily axis keeps 200 and 1000 at one-to-five heights even beside a purchase spike',()=>{
  const samples=[200,238,252,265,300,1000,12042.79].map(m=>Math.round(m*100))
  for(const zoom of [false,true]){
    const axis=valueAxis(samples,true,zoom)
    assert.equal(axis.zoomed,zoom)
    assert.equal(axis.min,0)
    const height=n=>axis.y(0)-axis.y(n*100)
    assert.ok(Math.abs(height(1000)/height(200)-5)<1e-9)
    assert.equal(axis.y(null),null)
    assert.equal(axis.y(0),94)
    assert.equal(axis.y(axis.max),6)
    assert.ok(zoom?axis.max<samples.at(-1):axis.max>=samples.at(-1))
    if(zoom)assert.ok(height(1000)-height(200)>50)
  }
})
test('asset ticks bound tiny values, zero and credits using evenly spaced minor units',()=>{
  for(const values of [[0],[0.007],[4,4],[-5021,0,419],[-2300,-1701],[1e9,1.4594e12]]){
    const {min,max,ticks,y,zoomed}=valueAxis(values,true,true)
    assert.ok(min<=Math.min(...values)&&max>=Math.max(...values)&&min<=0&&max>=0)
    assert.equal(zoomed,false)
    assert.ok(ticks.length>=2&&ticks.length<=6&&ticks.includes(0))
    for(const amount of values)assert.ok(Number.isFinite(y(amount)))
    for(let i=1;i<ticks.length;i++)assert.equal(ticks[i-1]-ticks[i],ticks[0]-ticks[1])
  }
})
test('daily detail marks off-scale peaks, leaves quote gaps open and preserves the selection',()=>{
  const rows=[200,215,null,275,1000,12000,8000,530].map((value,i)=>({
    date:'2026-03-0'+(i+1),value:value===null?null:value*100
  }))
  const full=chart('asset',rows,'cost',true)
  assert.match(full,/线性刻度/)
  assert.doesNotMatch(full,/as-peak|对数刻度|NaN/)
  const detail=chart('asset',rows,'cost',true,null,true,3)
  assert.match(detail,/查看全幅/)
  assert.match(detail,/超出上限/)
  assert.match(detail,/value="3"/)
  assert.equal((detail.match(/class="as-peak"/g)||[]).length,1)
  assert.equal((detail.match(/stroke-linejoin/g)||[]).length,2)
  assert.doesNotMatch(chart('total',rows,'cost'),/as-zoom/)
})
