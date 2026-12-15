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
