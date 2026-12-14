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
