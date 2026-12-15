const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const src=readFileSync(require('node:path').join(__dirname,'../src/features/portal/sources.js'),'utf8')
function panel(state={}){
  const ctx={
    today:()=> '2031-01-02',time:()=> '08:00',config:{book:'Asia/Shanghai'},local:true,
    displayZone:'Asia/Shanghai',localDate:()=> '2031-01-02',
    window:{addEventListener(){}},find:()=>({}),ledger:{},editions:[],current:()=>null,unreadable:()=>false,
    health:{records:0,conflicts:0},jobs:{},mail:null,...state
  }
  return vm.runInNewContext(src+';({rows:sources(),sourceDate})',ctx)
}
test('the last local read supports milliseconds, while missing times stay unknown',()=>{
  const {sourceDate}=panel()
  assert.equal(sourceDate(Date.now()),'今天 08:00')
  assert.equal(sourceDate('2031-01-02T00:00Z'),'今天 08:00')
  assert.equal(sourceDate(null),'')
  assert.equal(sourceDate('bad'),'')
})
test('sync freshness follows local midnight when the ledger is on tomorrow’s date',()=>{
  const instant='2031-01-02T01:00:00Z'
  const zone='America/Los_Angeles'
  const {rows,sourceDate}=panel({displayZone:zone,localDate:()=> '2031-01-01',time:()=> '17:00',
    today:z=>z===zone?'2031-01-01':'2031-01-02',
    health:{records:0,conflicts:0,drive:true,checked:instant,apple:instant}})
  assert.equal(sourceDate(instant),'今天 17:00')
  for(const label of ['Apple 健康','饮食记录'])assert.equal(rows.find(r=>r.label===label).state,'ok')
})
test('partial mail, unreadable briefs, ledger warnings and unbound meals are independent',()=>{
  const {rows}=panel({mail:{status:'partial',sources:{gmail:'ok',outlook:'error'}},
    unreadable:()=>true,ledger:{warning:'暂停写入'}})
  const status=label=>rows.find(row=>row.label===label).state
  assert.equal(status('Gmail'),'ok')
  assert.equal(status('Outlook'),'attention')
  assert.equal(status('每日简报'),'attention')
  assert.equal(status('本月账本'),'attention')
  assert.equal(status('Apple 健康'),'wait')
  assert.equal(status('饮食记录'),'info')
  assert.equal(status('求职记录'),'ok')
})
test('initial mail, a missing brief and an offline page never imply a completed check',()=>{
  const {rows}=panel({mail:{status:'waiting',sources:{}}})
  for(const label of ['Gmail','Outlook','每日简报'])assert.equal(rows.find(row=>row.label===label).state,'wait')
  assert.equal(panel({local:false}).rows.length,1)
})
