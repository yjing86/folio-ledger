const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')
const read=file=>readFileSync(resolve(__dirname,'..',file),'utf8')
const createPlannerCatalog=runInNewContext(read('src/features/card-planner/catalog.js')+'\n;createPlannerCatalog')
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
