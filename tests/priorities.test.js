const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const src=file=>readFileSync(require('node:path').join(__dirname,'..','src/features',file+'.js'),'utf8')
const plan=require('node:vm').runInNewContext(src('mail/agenda')+'\n'+src('portal/priorities')+'\nplanDay')
const now=Date.parse('2030-04-02T06:00Z')
const at='2030-04-02T15:00+08:00'
const job={id:'job',attemptIds:['attempt'],deadline:at,company:'Example',event:'面试'}
const m={id:'one',state:'待处理',category:'求职',careerId:'attempt',eventAt:'2030-04-02T07:00Z',title:'Example'}
const make=(items,upcoming=[])=>plan({upcoming},{items,date:'2030-04-02'},now)
test('identity and instant deduplicate a changed invitation and retain every source',()=>{
  const {actions,later,news}=make([m,{...m,id:'two',review:true},m],[job])
  assert.equal(actions.length,1)
  assert.equal(later.length+news.length,0)
  assert.equal(actions[0].job.id,job.id)
  assert.equal(actions[0].review,true)
  assert.equal(actions[0].emails.length,2)
})
test('ambiguous company, different round and shifted timestamp never collapse silently',()=>{
  assert.equal(make([{...m,careerId:''}],[job,{...job,id:'other'}]).actions.length,3)
  assert.equal(make([{...m,careerId:'other'}],[job]).actions.length,2)
  assert.equal(make([{...m,eventAt:'2030-04-02T08:00Z',review:true}],[job]).actions.length,2)
})
test('a reply deadline and the actual appointment are separately actionable',()=>{
  const result=make([{...m,eventAt:'2030-04-10',deadline:at}])
  assert.equal(result.actions[0].kind,'截止')
  assert.equal(result.later[0].kind,'日程')
  assert.equal(make([{...m,deadline:at}]).actions.length,1)
})
test('overdue, in progress, soon, changed then undated, with no deadline invented',()=>{
  const x={state:'待处理'}
  const {actions,later,news}=make([
    {...x,id:'u'},{...x,id:'d',deadline:'2030-04-02'},{...x,id:'past',deadline:'2030-04-01'},
    {...x,id:'live',eventAt:'2030-04-02',eventEndAt:'2030-04-03'},{...x,id:'m',review:true},
    {...x,id:'z',deadline:'2030-04-12'},{...x,id:'a',done:true},{...x,id:'b',state:'已完成'},
    {id:'info',day:'2030-04-02',priority:'重要',state:'知悉'}
  ])
  assert.deepEqual(Array.from(actions,a=>a.phase),['逾期','进行中','24 小时内','待复核','待处理'])
  assert.equal(actions.at(-1).when,Infinity)
  assert.equal(later.length,1)
  assert.equal(news.length,1)
  assert.equal(make([{...x,id:'t',estimated:true,deadline:'2030-04-01'}]).actions[0].phase,'待复核')
})
test('partial sources and boundary at 24 hours',()=>{
  assert.equal(plan(null,null,now).actions.length,0)
  assert.equal(make([{...m,eventAt:'2030-04-03T06:00Z'}]).actions.length,1)
  assert.equal(make([{...m,eventAt:'2030-04-03T06:00:01Z'}]).later.length,1)
})

const carry=require('node:vm').runInNewContext(src('portal/priorities')+'\novernightLead')
const night='2032-03-01'
const early=Date.parse('2032-03-01T01:30+08:00')
const report={
  date:'2032-02-29',summary:{title:'留出路上时间',body:'三月一日出发。',source:'车票'},
  items:[{title:'出门带伞',body:'到站有雨。',source:'预报'}],
  expires:{summary:'2032-02-29T19:00Z','item:0':'2032-03-01T07:00+08:00'}
}
test('overnight advice observes offsets, leap days, explicit cutoffs and the original outcome',()=>{
  assert.equal(carry([report],night,early,()=>true).index,-1)
  const cut=Date.parse(report.expires.summary)
  assert.equal(carry([report],night,cut,()=>true).index,0)
  assert.equal(carry([report],night,cut,()=>false),null)
  assert.equal(carry([report],night,Date.parse(report.expires['item:0']),()=>true),null)
  assert.equal(carry([report],'2032-03-02',early,()=>true),null)
})
test('published or unreadable days, relative language and unstamped advice never revive prior leads',()=>{
  const run=editions=>carry(editions,night,early,()=>true)
  for(const current of [{date:night,items:[]},{date:night,unreadable:true}])assert.equal(run([current,report]),null)
  for(const expires of [undefined,{}, {summary:'2032-03-01T07:30'}, {summary:'invalid'}])
    assert.equal(run([{...report,expires}]),null)
  for(const key of ['title','body','action','source']){
    const summary={...report.summary,[key]:'明早再看一下'}
    assert.equal(run([{...report,summary,items:[]}]),null)
  }
  assert.equal(run([{...report,unreadable:true}]),null)
  assert.equal(run(null),null)
})

const care=require('node:vm').runInNewContext(src('portal/priorities')+'\novernightCare')
test('overnight self-care needs a dated note and cannot inherit a lead or meal deadline',()=>{
  const note={body:'在固定时段记录。',source:'上次测量',options:[{label:'在家',body:'使用同一台秤。'}]}
  const row={...report,sections:[{cards:['wellbeing']}],notes:{wellbeing:note},
    expires:{...report.expires,wellbeing:'2032-03-01T08:00+08:00'}}
  assert.equal(care([row],night,early),row)
  assert.equal(care([row],night,Date.parse(row.expires.wellbeing)),null)
  assert.equal(care([row],'2032-03-02',early),null)
  for(const exists of [{date:night,items:[]},{date:night,unreadable:true}]){
    assert.equal(care([row,exists],night,early),null)
  }
  for(const expires of [{...report.expires,meals:report.expires.summary},{wellbeing:'2032-03-01T08:00'}]){
    assert.equal(care([{...row,expires}],night,early),null)
  }
  for(const patch of [{source:'昨天的观察'},{body:'今天测量'},{options:[{label:'明早',body:'称重'}]}]){
    assert.equal(care([{...row,notes:{wellbeing:{...note,...patch}}}],night,early),null)
  }
  assert.equal(care([{...row,sections:[]}],night,early),null)
})
