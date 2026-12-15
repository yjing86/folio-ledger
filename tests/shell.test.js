const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {resolve}=require('node:path')
const source=path=>readFileSync(resolve(__dirname,'../src',path),'utf8')

const commands=source('features/portal/commands.js')
const match=runInNewContext(commands.slice(0,commands.indexOf('const folioCommands='))+';rankCommands')
const catalog=[
  ['年度收支','年费与日常支出','#summary','ledger'],
  ['账户费用','信用卡核对','#fees','checks','年费 月费'],
  ['开卡计划','申请进度','#plan','plan','524 5/24'],
  ['饮食记录','Google Drive 同步','#health','health','记餐'],
  ['信用账户还款','还款周期','#payments','checks','信用卡还款']
]
const titles=query=>Array.from(match(catalog,query),row=>row[0])

test('command matching prioritizes exact labels and aliases without reordering the catalog',()=>{
  assert.deepEqual(titles('年费'),['账户费用','年度收支'])
  assert.deepEqual(titles('信用卡 还款'),['信用账户还款'])
  assert.deepEqual(titles('   '),catalog.map(row=>row[0]))
  assert.deepEqual(titles('unused term'),[])
})
test('command matching normalizes full width text, case and whitespace',()=>{
  assert.deepEqual(titles('  ５／２４  '),['开卡计划'])
  assert.deepEqual(titles('  ＤＲＩＶＥ  google '),['饮食记录'])
})

test('a local clock change leaves statement days and fixed appointment instants intact',()=>{
  const {today,wallTime,zonedMillis}=runInNewContext(source('lib/time.js')+';({today,wallTime,zonedMillis})',{
    config:{book:'Asia/Shanghai',us:'America/Los_Angeles'},
    window:{addEventListener(){}},document:{hidden:true,getElementById(){},addEventListener(){}},clearTimeout(){}
  })
  const instant=new Date('2030-01-01T01:05:00Z')
  assert.equal(today(undefined,instant),'2030-01-01')
  assert.equal(today('America/Los_Angeles',instant),'2029-12-31')
  assert.equal(wallTime(instant,'Asia/Kathmandu'),'06:50')
  assert.equal(wallTime(instant,'America/Los_Angeles'),'17:05')
  assert.equal(wallTime(instant,'Asia/Shanghai'),'09:05')
  assert.equal(zonedMillis('2030-01-01','Asia/Shanghai'),Date.parse('2030-01-01T01:00:00Z'))
  assert.equal(zonedMillis('2030-07-01','America/Los_Angeles'),Date.parse('2030-07-01T16:00:00Z'))
})

test('invalid preferences fall back to the system and other tabs only update their own workspace',()=>{
  let onStorage,onMedia,value='bad',aligned=0
  const dataset={}
  const media={matches:true,addEventListener(type,fn){onMedia=fn}}
  const script=source('lib/preferences.js').replace('/*app-config*/null','{demo:true}')
  runInNewContext(script,{
    navigator:{},matchMedia:()=>media,createWriteGate:()=>({}),
    window:{localStorage:{getItem:()=>value},addEventListener(type,fn){onStorage=fn}},
    document:{documentElement:{dataset},querySelectorAll:()=>[],getElementById(){}},
    slideSelection(){aligned++}
  })
  assert.equal(dataset.mode,'dark')
  media.matches=false
  onMedia()
  assert.equal(dataset.mode,'light')
  value='dark'
  onStorage({key:'finance-mode'})
  assert.equal(dataset.mode,'light')
  onStorage({key:'folio-demo:finance-mode'})
  assert.equal(dataset.mode,'dark')
  onMedia()
  assert.equal(dataset.mode,'dark')
  value=null
  onStorage({key:null})
  assert.equal(dataset.mode,'light')
  assert.equal(aligned,2)
})
