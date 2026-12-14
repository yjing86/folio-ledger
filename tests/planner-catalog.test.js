const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const read=file=>readFileSync(resolve(__dirname,'..',file),'utf8')
const createPlannerCatalog=runInNewContext(read('src/features/card-planner/schedule.js')+'\n'+read('src/features/card-planner/catalog.js')+'\n;createPlannerCatalog')
const card=(id,fee,kind='credit',extra={})=>({id,kind,issuer:'Example',name:id,benefits:[],fee,...extra})
const products=[card('csp',95),card('boundless',100),card('premium',695),card('checking',10,'debit'),card('company',0,'business'),
  ...JSON.parse(read('catalog/us-debit.json'))]
const cards={csp:{status:'wish',target:'2027-11'},boundless:{status:'applied'},premium:{status:'later'},
  checking:{status:'opened'},company:{status:'declined'},'x-money':{status:'wish',note:'回美国后',target:'2027-02'}}
const {query}=createPlannerCatalog(products,{})
const ids=options=>Array.from(query(cards,options).rows,p=>p.id)

test('the queue and application history partition saved statuses without excluding untracked products from all',()=>{
  assert.deepEqual(ids({scope:'mine'}),['x-money','csp'])
  assert.deepEqual(ids({scope:'progress'}),['boundless','premium','checking','company'])
  assert.equal(ids({}).length,products.length)
  assert.equal(ids({status:'none'}).length,3)
  assert.deepEqual(ids({scope:'progress',status:'opened',kind:'debit'}),['checking'])
  assert.equal(query(cards,{scope:'mine',search:'PayPal'}).inCatalog,1)
})

test('search combines notes, issuer, aliases, fees and product type, without leaking incompatible matches',()=>{
  assert.deepEqual(ids({kind:'debit',cost:'free',scope:'mine',search:'XMoney 回美国'}),['x-money'])
  assert.deepEqual(ids({search:'PP debit 超市',issuer:'PayPal',category:'返现'}),['paypal-debit'])
  assert.deepEqual(ids({search:'BL'}),['boundless'])
  assert.deepEqual(ids({kind:'business',search:'BL'}),[])
  assert.deepEqual(ids({search:'𝕏 Money'}),['x-money'])
})

test('annual cost ordering normalizes monthly fees and separates free products from paid bands',()=>{
  assert.deepEqual(ids({cost:'low'}),['csp','boundless'])
  assert.deepEqual(ids({cost:'monthly'}),['checking'])
  assert.deepEqual(ids({order:'fee'}).slice(-4),['csp','boundless','checking','premium'])
  assert.deepEqual(ids({order:'month'}).slice(0,2),['x-money','csp'])
  assert.equal(products[0].id,'csp')
})

const {assessWindow,projectWindow,summarizeQueue,countedAccount}=runInNewContext(
  read('src/features/card-planner/schedule.js')+'\n;({assessWindow,projectWindow,summarizeQueue,countedAccount})')

test('a budget is for planned products only and keeps standard debit fees separate from annual fees',()=>{
  const saved={...cards,checking:{status:'wish',target:'2026-03'},company:{status:'wish'}}
  const v=summarizeQueue(products,saved,'2027-01')
  assert.deepEqual([v.annual,v.monthly,v.credit,v.debit,v.next,v.unscheduled,v.overdue],[95,10,2,2,'2027-02',1,1])
})

test('window handles December rollover, missing records, five or more cards, and reported business accounts',()=>{
  const v=assessWindow(['2024-11','2024-12','2025-01','2025-01','2025-02','2025-06','2026-02'],'2026-12')
  assert.equal(v.n,6)
  assert.equal(v.active[0],'2027-01')
  assert.match(v.note,/2027-02/)
  assert.equal(assessWindow(['','2099-10',undefined],'2026-12').unknown,3)
  assert.equal(countedAccount(products[3],{status:'opened',reports:true}),false)
  assert.equal(countedAccount(products[4],{status:'opened',reports:true}),true)
  assert.equal(countedAccount(products[4],{status:'opened'}),false)
  assert.equal(countedAccount(products[0],{status:'applied'}),false)
})

test('schedule accounts for expiring and proposed credit accounts without projecting unknown or debit openings',()=>{
  const saved={...cards,boundless:{status:'applied',target:'2027-11'},premium:{status:'later',target:'2027-10'},
    company:{status:'wish',target:'2026-11'}}
  const a=assessWindow(['2024-12','2026-02','2026-03','2026-03'],'2026-12')
  const rows=projectWindow(products,saved,'2026-12',a)
  assert.equal(rows.length,2)
  assert.equal(rows[0].label,'借记卡不计入')
  assert.equal(rows[1].label,'3/24 → 5/24')
  assert.ok(rows[1].caution)
  const incomplete=projectWindow(products,saved,'2026-12',{...a,unknown:1})
  assert.equal(incomplete[1].label,'待补开户月')
  assert.equal(incomplete[1].caution,'')
  assert.equal(a.active.length,4)
})

test('priority applies only in the default queue order and does not rewrite a planned month',()=>{
  const saved={...cards,csp:{...cards.csp,pinned:true}}
  const first=order=>query(saved,{scope:'mine',order}).rows[0].id
  assert.equal(first(''),'csp')
  assert.equal(first('month'),'x-money')
  assert.equal(first('fee'),'x-money')
  assert.equal(saved.csp.target,'2027-11')
})

test('mixed card comparisons use twelve monthly charges and round the cost gap to cents',()=>{
  const {costRange}=createPlannerCatalog([],{})
  const r=costRange([card('a',4.95,'debit'),card('b',95),card('c',70)])
  assert.deepEqual([r.low,r.high,r.spread],[59.4,95,35.6])
})

const {plannerBackup,readPlannerBackup}=runInNewContext(read('src/features/card-planner/schedule.js')+'\n'+
  read('src/features/card-planner/backup.js')+'\n;({plannerBackup,readPlannerBackup})')

test('planner backups preserve legacy fields and priorities, and reject foreign or malformed imports',()=>{
  const labels={wish:1,opened:2}
  const data={cards:{sample:{status:'wish'},other:{status:'',note:'sample'},priority:{status:'wish',pinned:true}},
    months:{sample:'2025-05'},extra:[{label:'Example',month:''}]}
  const blob=plannerBackup(data,true,'2026-01-01')
  assert.deepEqual(structuredClone(readPlannerBackup(blob,true,labels)),data)
  assert.throws(()=>readPlannerBackup(blob,false,labels))
  for(const raw of ['{}','[',blob.replace('wish','bad'),blob.replace('2025-05','2025-13'),blob.replace('sample','constructor')]){
    assert.throws(()=>readPlannerBackup(raw,true,labels))
  }
})

test('a locally dated review does not expire early in a different issuer time zone',()=>{
  const status=runInNewContext(read('src/features/card-planner/catalog.js')+'\n;termStatus')
  assert.equal(status('2032-01-02','2032-01-02','2032-01-01','2032-01-01'),'')
  assert.equal(status('2032-01-02','2032-01-02','2032-01-01','2032-01-02'),'已过期')
  assert.equal(status('2032-02-31','2032-03-02'),'未核对')
  assert.equal(status('2032-03-02','2032-03-01'),'未核对')
  assert.equal(status('2032-01-02','2032-10-01'),'')
})

test('unconfirmed fees never surface as free, but the plan and card stay visible',()=>{
  const rows=[card('unknown',0),card('known',95),card('free',0)]
  const catalog=createPlannerCatalog(rows,{},p=>p.id==='unknown')
  const search=options=>Array.from(catalog.query({unknown:{status:'wish'}},options).rows,p=>p.id)
  assert.deepEqual(search({cost:'free'}),['free'])
  assert.deepEqual(search({scope:'mine'}),['unknown'])
  assert.deepEqual(search({order:'fee'}),['free','known','unknown'])
})
