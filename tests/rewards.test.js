const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')

const load=file=>readFileSync(join(__dirname,'..','src',file),'utf8')
const date='2026-02-03'
const pack={rewards:{
  first:{银行:'Example Bank',币种:'USD',税前:50,扣税百分比:20,确认到账:40},
  cashback:{银行:'Example Bank',币种:'HKD',确认到账:8}
}}
const cents=r=>Math.round(+r.金额*100)
const api=runInNewContext([
  load('lib/exchange-rates.js'),
  load('features/rewards/rewards.js'),
  load('features/ledger/categories.js'),
  'const fx=createRateService({initial,today:()=>date,iso:()=>true,cents,notify:()=>{}})',
  ';({rewardSummary,bankOf,isBankReward,categoryGroup})'
].join('\n'),{
  pack,cents,date,config:{book:'Asia/Shanghai'},bookStore:{getItem:()=>null},
  initial:{[date]:{date,source:'Frankfurter',time:1,rates:{USD:'1',CNY:'7',HKD:'8'}}},
  bucket:r=>r.分类==='理财'?'investment':r.类型==='收入'?'income':'expense'
})
const rows=[
  {id:'first',币种:'USD',金额:'40.00'},
  {id:'cashback',币种:'HKD',金额:'8.00',分类:'返现奖励'},
  {id:'local',币种:'CNY',金额:'7.00',商户:'示例银行 · 开户奖励'}
].map(row=>({类型:'收入',分类:'银行奖励',日期:date,...row}))

test('bank subtotals use net payments and a single reporting currency',()=>{
  const snapshot=JSON.stringify(rows)
  for(const [base,expected,withheld] of [['USD',4200,1000],['CNY',29400,7000],['HKD',33600,8000]]){
    const report=api.rewardSummary(rows,base)
    assert.equal(report.total,expected)
    assert.equal(report.groups.reduce((s,g)=>s+g.total,0),expected)
    assert.equal(report.groups.length,2)
    assert.equal(report.groups[0].items.length,2)
    assert.equal(report.native.size,3)
    assert.equal(report.taxes[0].quote.value,withheld)
  }
  assert.equal(JSON.stringify(rows),snapshot)
})
test('edited amounts and manual rates apply without rewriting withholding',()=>{
  const changed={...rows[0],金额:'41.50',汇率:'7.12'}
  const report=api.rewardSummary([changed],'CNY')
  assert.equal(report.total,29548)
  assert.equal(report.taxes[0].amount,1000)
  const switched=api.rewardSummary([{...changed,币种:'CNY',汇率:''}],'CNY')
  assert.equal(switched.total,4150)
  assert.equal(switched.taxes[0].quote.value,7000)
})
test('missing prices retain native rows and zero-cent conversions count as priced',()=>{
  const a={...rows[2],币种:'XYZ'}
  const b={...rows[2],金额:'0.01'}
  const report=api.rewardSummary([a,b],'USD')
  assert.equal(report.missing.length,1)
  assert.equal(report.missing[0],a)
  assert.equal(report.total,0)
  assert.equal(report.native.get('XYZ')[0],a)
  assert.equal(report.groups[0].items.length,2)
})
test('only bank cashback enters the reward subtotal and income group',()=>{
  for(const row of rows){
    assert.equal(api.isBankReward(row),true)
    assert.equal(api.categoryGroup(row),'银行奖励')
  }
  const merchant={...rows[1],id:'ordinary',商户:'示例酒店'}
  assert.equal(api.isBankReward(merchant),false)
  assert.equal(api.categoryGroup(merchant),'其他收入')
  assert.equal(api.isBankReward({...rows[0],类型:'支出'}),false)
  assert.equal(api.bankOf({...merchant,商户:'BOA · Cashback'}),'Bank of America')
  assert.equal(api.bankOf({...merchant,商户:'USBank'}),'U.S. Bank')
})
test('groups preserve the saved category and the special treatment of investments',()=>{
  for(const [label,group] of [['住房押金','居住生活'],['学费','教育办公'],['机票','旅行'],['酒店','旅行'],['理财','投资'],['自定义','其他支出']]){
    const row=Object.freeze({类型:'支出',分类:label})
    assert.equal(api.categoryGroup(row),group)
    assert.equal(row.分类,label)
  }
  assert.equal(api.categoryGroup({来源:'历史补充',分类:'理财'}),'历史补充')
})
