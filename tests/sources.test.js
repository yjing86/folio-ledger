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
test('phone coverage is judged by the local calendar day, not the transfer or legacy time',()=>{
  const stamp='2031-01-02T00:00:00Z'
  const apple=(through,day='2031-01-02')=>panel({today:()=>day,
    health:{apple:stamp,daily:{through,updated:stamp}}}).rows.find(r=>r.label==='Apple 健康')
  assert.equal(apple('2030-12-31').state,'wait')
  assert.equal(apple('2031-01-01').state,'ok')
  assert.equal(apple('2031-01-03').state,'wait')
  assert.match(apple('2031-01-01').summary,/2031-01-01/)
  assert.equal(apple('2032-02-29','2032-03-01').state,'ok')
  assert.equal(apple('2031-03-09','2031-03-10').state,'ok')
  assert.equal(panel({health:{apple:stamp,daily:{error:true}}}).rows.find(r=>r.label==='Apple 健康').state,'attention')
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

test('morning misconfiguration and phone freshness are independent of inbox status',()=>{
  const stamp='2031-01-02T01:00:00Z'
  const continuityView={status:()=>({state:'ready',asOf:stamp,published:stamp})}
  for(const schedule of ['handoff','overlap','paused','review','separate']){
    const {rows}=panel({continuityView,readiness:{schedule,snapshot:{state:'stale',asOf:stamp,verifiedAt:stamp}}})
    assert.equal(rows.filter(x=>x.label==='手机查询').length,1)
    assert.equal(rows.find(x=>x.label==='手机查询').state,'attention')
    assert.equal(rows.find(x=>x.label==='晨间任务').state,'attention')
  }
  const {rows}=panel({continuityView,readiness:{schedule:'ready',snapshot:{state:'verified',asOf:stamp,verifiedAt:stamp}}})
  assert.equal(rows.find(x=>x.label==='手机查询').summary,'已回读')
  assert.equal(rows.some(x=>x.label==='晨间任务'),false)
})

test('a retry displays the original check time for an already successful Inbox',()=>{
  const old='2031-01-02T08:04:00+08:00',now='2031-01-02T08:38:00+08:00'
  const {rows}=panel({time:d=>new Date(d).toISOString().slice(11,16),mail:{
    status:'ready',checkedAt:now,sourceTimes:{gmail:old,outlook:now},sources:{gmail:'ok',outlook:'ok'}}})
  assert.match(rows.find(r=>r.label==='Gmail').detail,/00:04/)
  assert.match(rows.find(r=>r.label==='Outlook').detail,/00:38/)
})

test('today can flag a missing receipt despite a verified cloud snapshot and working inboxes',()=>{
  for(const [state,level] of Object.entries({recorded:'ok',waiting:'wait',missing:'attention',partial:'attention',review:'attention'})){
    const receipt={state,day:'2031-01-02'}
    const {rows}=panel({readiness:{schedule:'ready',receipt,snapshot:{state:'verified'}},
      mail:{status:'ready',sources:{gmail:'ok',outlook:'ok'}}})
    const result=rows.find(x=>x.label==='晨间任务')
    assert.equal(result.state,level)
    assert.match(result.detail,/北京时间 07:00 启动，目标 08:00 前完成/)
    assert.equal(result.detail.includes('补跑今天'),state==='missing')
    assert.equal(rows.find(x=>x.label==='手机查询').state,'ok')
  }
})

test('the mobile edition lists only newer sources, respecting offsets and audit failures',()=>{
  const stamp='2031-01-02T08:00:00+08:00'
  const config={jobs:{updated:'2031-01-02T00:01:00Z'},health:{checked:stamp},
    current:()=>({generatedAt:'2031-01-01T16:12:00-08:00'}),mail:{checkedAt:'invalid'}}
  function query(state){
    const readiness={snapshot:{state,asOf:stamp,verifiedAt:stamp}}
    return panel({...config,readiness}).rows.find(x=>x.label==='手机查询')
  }
  assert.equal(query('verified').state,'wait')
  assert.match(query('verified').detail,/求职、每日简报/)
  assert.doesNotMatch(query('verified').detail,/餐食|邮件/)
  assert.equal(query('review').state,'attention')
  assert.equal(query('stale').state,'attention')
  config.current=()=>null
  config.jobs.updated='2031-01-01T16:00:00-08:00'
  assert.equal(query('verified').state,'ok')
  config.mail={checkedAt:stamp,updatedAt:'2031-01-02T00:00:00.123Z'}
  assert.match(query('verified').detail,/邮件 · 待下次同步/)
  config.mail.checkedAt=config.mail.updatedAt
  assert.doesNotMatch(query('verified').detail,/邮件、邮件/)
  assert.equal(query('verified').state,'wait')
})
test('a pending publication never claims that an unverified edition is available',()=>{
  function row(state,asOf){
    return panel({readiness:{snapshot:{state,asOf}}}).rows.find(r=>r.label==='手机查询')
  }
  assert.equal(row('pending').state,'wait')
  assert.doesNotMatch(row('pending').detail,/上版|已回读/)
  for(const state of ['delayed','blocked']){
    const result=row(state,'2031-01-02T00:00:00Z')
    assert.equal(result.state,'attention')
    assert.match(result.detail,/上版截至/)
    assert.doesNotMatch(result.detail,/已回读/)
  }
})
