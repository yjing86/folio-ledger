const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')

const source=readFileSync(resolve(__dirname,'../src/features/ledger/sort.js'),'utf8')
const createLedgerSort=runInNewContext(source+'\n;createLedgerSort')
const asc=key=>({key,dir:'asc'})
const desc=key=>({key,dir:'desc'})
const tx=(id,日期,extra={})=>Object.freeze({id,日期,...extra})
const ids=rows=>Array.from(rows,r=>r.id)
const makeSorter=(quote=r=>r.金额==null?null:{value:r.金额})=>createLedgerSort({
  quote,group:r=>r.大类,kind:r=>r.显示类型,merchant:r=>r.商户||r.备注
})
const {sort,normalize}=makeSorter()

test('damaged preferences fall back to newest first or keep the first valid rule for each field',()=>{
  for(const raw of [null,{},'bad',[],[null,{},asc('constructor'),desc('__proto__'),{key:'date',dir:'invalid'}]]){
    assert.deepEqual(structuredClone(normalize(raw)),[desc('date')])
  }
  const raw=[{key:'amount',dir:'bad'},desc('month'),asc('unknown'),asc('amount'),asc('month'),desc('amount')]
  assert.deepEqual(structuredClone(normalize(raw)),[desc('month'),asc('amount')])
})

test('month includes the year and each lower priority breaks ties only within its parent',()=>{
  const rows=Object.freeze([
    tx('a','2031-01-30',{分类:'B',金额:950}),
    tx('b','2030-12-31',{分类:'A',金额:990}),
    tx('c','2031-01-04',{分类:'A',金额:700}),
    tx('d','2031-01-05',{分类:'A',金额:400}),
    tx('e','2030-01-01',{分类:'A',金额:900})
  ])
  const ordered=sort(rows,[desc('month'),asc('category'),desc('amount')],'CNY')
  assert.notStrictEqual(ordered,rows)
  assert.deepEqual(ids(ordered),['c','d','a','b','e'])
  assert.deepEqual(ids(sort(rows,[asc('year'),desc('amount')],'CNY')),['b','e','a','c','d'])
  assert.deepEqual(ids(sort(rows,[asc('date')],'CNY')),['e','b','c','d','a'])
  assert.deepEqual(ids(rows),['a','b','c','d','e'])
})

test('undated records sort last in either direction without fetching unused amounts',()=>{
  const rows=[tx('unknown',''),tx('later','2032-02-29'),tx('earlier','2031-09-01')]
  const engine=makeSorter(()=>assert.fail('a date sort must not price rows'))
  for(const key of ['date','month','year']){
    assert.deepEqual(ids(engine.sort(rows,[asc(key)],'USD')),['earlier','later','unknown'])
    assert.deepEqual(ids(engine.sort(rows,[desc(key)],'USD')),['later','earlier','unknown'])
  }
})

test('converted amounts use a single quote per row and keep unknown prices last in each group',()=>{
  const rows=[
    tx('unpriced','2031-04-10',{大类:'A',币种:'EUR',金额:999}),
    tx('converted','2031-04-07',{大类:'A',币种:'USD',金额:200,类型:'支出'}),
    tx('local','2031-04-09',{大类:'A',币种:'CNY',金额:850,类型:'收入'}),
    tx('zero','2031-04-06',{大类:'A',币种:'CNY',金额:0}),
    tx('other','2031-04-08',{大类:'B',币种:'CNY',金额:1600})
  ]
  const calls=[]
  const engine=makeSorter((r,base)=>{
    assert.equal(base,'CNY')
    calls.push(r.id)
    return r.币种==='EUR'?null:{value:r.金额*(r.币种==='USD'?7:1)}
  })
  for(const [rule,expected] of [[asc('amount'),['zero','local','converted']],[desc('amount'),['converted','local','zero']]]){
    calls.length=0
    const ordered=engine.sort(rows,[asc('group'),rule],'CNY')
    assert.deepEqual(ids(ordered),[...expected,'unpriced','other'])
    assert.deepEqual(calls.sort(),ids(rows).sort())
  }
})

test('text fields use natural Chinese ordering, displayed values and empty values last',()=>{
  const rows=[
    tx('missing','2031-04-03'),
    tx('ten','2031-04-01',{商户:'门店10',显示类型:'B',币种:'USD',渠道:'网点10',来源:'导入10'}),
    tx('two','2031-04-02',{备注:'门店2',显示类型:'A',币种:'CNY',渠道:'网点2',来源:'导入2'})
  ]
  for(const key of ['merchant','kind','currency','channel','source']){
    assert.deepEqual(ids(sort(rows,[asc(key)],'CNY')),['two','ten','missing'],key)
    assert.deepEqual(ids(sort(rows,[desc(key)],'CNY')),['ten','two','missing'],key)
  }
})

test('status prioritizes pending items, then falls back to newest dates with stable ties',()=>{
  const rows=[
    tx('posted','2031-05-02',{状态:'已入账'}),tx('ignored','2031-05-04',{状态:'忽略'}),
    tx('old','2031-05-01',{状态:'待确认'}),tx('scheduled','2031-05-09',{状态:'计划'}),
    tx('z','2031-05-03',{状态:'待确认'}),tx('a','2031-05-03',{状态:'待确认'})
  ]
  assert.deepEqual(ids(sort(rows,[asc('status')],'CNY')),['z','a','old','scheduled','posted','ignored'])
  assert.deepEqual(ids(sort(rows,[desc('status'),asc('date')],'CNY')),['ignored','posted','scheduled','old','z','a'])
})
