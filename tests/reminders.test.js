const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')

const source=['lib/views.js','features/reminders/reminders.js'].map(file=>readFileSync(resolve(__dirname,'../src',file),'utf8')).join('\n')
const annual=['年费','annual','test','','',false,'内地信用卡年费','art','Asia/Shanghai']
const monthly=['月费','monthly','test','','',false,'美国账户月费','art','America/Los_Angeles']
const repayment=['还款','payment','test','','',false,'内地信用卡','art','Asia/Shanghai']

// Run the actual storage and event handlers against a fresh, in-memory browser.
function fixture(tasks=[annual],date='2026-04-01',data=new Map()){
  const days={local:date,us:date},rows=[]
  function element(){
    const children=new Map(),classes=new Set()
    return {
      hidden:true,dataset:{},style:{setProperty(){}},
      classList:{toggle:(key,on)=>on?classes.add(key):classes.delete(key),contains:key=>classes.has(key)},
      querySelector(key){
        if(!children.has(key))children.set(key,element())
        return children.get(key)
      },
      querySelectorAll(){return []},
      cloneNode:element,append(){},remove(){},setAttribute(){},focus(){}
    }
  }
  const document=element(),find=key=>document.querySelector(key)
  document.getElementById=id=>find('#'+id)
  document.createElement=element
  document.addEventListener=()=>{}
  find('#checklist').replaceChildren=()=>{rows.length=0}
  find('#entry').content={cloneNode(){
    const item=element()
    rows.push(key=>item.querySelector(key))
    return item
  }}
  const bookStore={
    change:work=>work(),
    getItem:key=>data.get(key)??null,
    setItem(key,value){
      if(this.fail?.(key))throw Error('quota reached')
      data.set(key,value)
    },
    watch(){}
  }
  const api=runInNewContext(source+'\n;({taskState,reminderSummary,renderChecks,refreshDay,activePanel,followRegions})',{
    document,tasks,bookStore,config:{hkStart:'2028-03',us:monthly[8],book:annual[8]},
    today:zone=>zone===monthly[8]?days.us:days.local,zoneDayKey:()=>days.local+'|'+days.us,
    zoneName:zone=>zone,finance:{refresh(){}},pointsView:{alerts:()=>0,refresh(){}},
    CSS:{escape:v=>v},window:{addEventListener(){}},setInterval(){},clearTimeout(){},setTimeout(){},motion(){}
  })
  return {...api,days,bookStore,data,rows,find,counts:()=>structuredClone(api.reminderSummary().counts)}
}

test('pending filter survives reload without touching task records, reviewed month expires next day',()=>{
  const first=fixture()
  const filter=first.find('#pending')
  filter.checked=true
  filter.onchange()
  first.find('#period').value='2025-10'
  first.find('#period').onchange()
  assert.equal(first.counts().fees,1)
  assert([...first.data.keys()].every(key=>key.startsWith('orbit-view-v1:')))
  const same=fixture(undefined,'2026-04-01',first.data)
  assert.equal(same.find('#pending').checked,true)
  assert.equal(same.find('#period').value,'2025-10')
  assert(!same.followRegions)
  const later=fixture(undefined,'2026-04-02',first.data)
  assert(later.followRegions)
  assert.equal(later.find('#pending').checked,true)
  later.find('#pending').checked=false
  later.find('#pending').onchange()
  assert.equal(fixture(undefined,'2026-04-02',first.data).find('#pending').checked,false)
})

test('clearing a review month restores each region on the right side of a year boundary',()=>{
  const f=fixture([monthly,repayment],'2027-01-01'),period=f.find('#period')
  f.days.us='2026-12-31'
  f.refreshDay()
  assert.equal(f.rows[0]('.entry').classList.contains('upcoming'),false)
  assert.match(f.find('#dateHint').textContent,/2026-12-31/)
  f.find('#prev').onclick()
  assert.equal(period.value,'2026-12')
  f.find('#next').onclick()
  assert.equal(period.value,'2027-01')
  assert.equal(f.find('#dateHint').textContent,'核对月份 2027-01')
  period.value=''
  period.onchange()
  assert.equal(period.value,'2027-01')
  assert.match(f.find('#dateHint').textContent,/2026-12-31/)
  f.days.local='2027-02-01'
  f.days.us='2027-01-31'
  f.refreshDay()
  assert.equal(period.value,'2027-02')
  assert.equal(f.rows[0]('.entry').classList.contains('upcoming'),false)
  assert.equal(f.rows[1]('.entry').classList.contains('upcoming'),true)
  assert.equal(f.find('#noticeToggle').hidden,true)
})

test('month navigation recovers from incomplete input and does not wrap extreme years',()=>{
  const f=fixture([annual],'2026-06-12'),period=f.find('#period')
  for(const [month,button] of [['1000-01','#prev'],['9999-12','#next'],['202a','#next'],['','#prev']]){
    period.value=month
    f.find(button).onclick()
    assert.equal(period.value,month.length===7?month:'2026-06')
  }
})

const choice=['返现选类','sample','Sample · 选择返现类别','选择后勾选',false,false,
  '每月权益','art',monthly[8],'sample.svg','2028-12',{'2028-12':'Groceries'}]

test('category choices begin at account-local midnight, with no effect on fee or payment totals',()=>{
  const f=fixture([choice,monthly,repayment],'2028-11-30')
  assert.equal(f.find('[data-panel="categoryChecks"]').hidden,true)
  assert.doesNotMatch(f.find('#checkScope').textContent,/1 日/)
  f.days.us='2028-12-31'
  f.days.local='2029-01-01'
  f.refreshDay()
  assert.equal(f.rows[0]('input').checked,true)
  assert.equal(f.find('[data-panel="categoryChecks"]').hidden,false)
  assert.match(f.find('#checkScope').textContent,/1 日.*6 日.*9 月/)
  assert.equal(f.find('[data-panel="categoryChecks"]').textContent,'每月权益')
  assert.match(f.rows[0]('small').textContent,/Groceries/)
  assert.equal(f.reminderSummary().choices.length,0)
  f.days.us='2029-01-01'
  f.refreshDay()
  assert.equal(f.reminderSummary().choices.length,1)
  assert.equal(f.find('#badge').dataset.due,1)
  assert.deepEqual(f.counts(),{fees:0,payments:0})
  assert.equal(f.rows[0]('input').checked,false)
  const note=f.rows[0]('.memo')
  note.value='Dining'
  note.oninput()
  assert.equal(f.reminderSummary().choices.length,1)
  const box=f.rows[0]('input')
  box.checked=true
  box.onchange()
  f.renderChecks()
  assert.equal(f.rows[0]('input').checked,true)
  assert.match(f.rows[0]('small').textContent,/Dining/)
  assert.equal(f.find('#badge').dataset.due,0)
  f.find('#next').onclick()
  assert.equal(f.rows[0]('input').disabled,true)
  assert.equal(f.find('#badge').dataset.due,0)
  f.find('#now').onclick()
  f.days.us=f.days.local='2029-02-01'
  f.refreshDay()
  assert.equal(f.rows[0]('input').checked,false)
  assert.equal(f.rows[0]('.memo').value,'')
  assert.equal(f.find('#badge').dataset.due,1)
  assert.equal([...f.data.keys()].filter(k=>k.startsWith('finance-v1:')).length,1)
  assert.equal(JSON.parse(f.data.get('orbit-view-v1:checks.month')).value,'')
})

test('per-month selection supports unchecking, undo and a checked source without mutating it',()=>{
  const f=fixture([choice],'2028-12-10')
  const box=f.rows[0]('input')
  box.checked=false
  box.onchange()
  f.renderChecks()
  assert.equal(f.reminderSummary().choices.length,1)
  f.find('#pending').checked=true
  const current=f.rows[0]('input')
  current.checked=true
  current.onchange()
  assert.equal(f.reminderSummary().choices.length,0)
  f.find('#undoBox').querySelector('button').onclick()
  assert.equal(f.reminderSummary().choices.length,1)
  assert.equal(choice[11]['2028-12'],'Groceries')
})

test('a new debit is absent in older reviews and never creates a payment',()=>{
  const debit=[...monthly,'demo.svg','2028-11']
  const f=fixture([debit],'2028-10-28')
  assert.equal(f.rows.length,0)
  assert.deepEqual(f.counts(),{fees:0,payments:0})
  f.days.us=f.days.local='2028-11-09'
  f.refreshDay()
  assert.equal(f.rows.length,1)
  assert.deepEqual(f.counts(),{fees:1,payments:0})
  f.find('#prev').onclick()
  assert.equal(f.rows.length,0)
  f.find('#now').onclick()
  assert.equal(f.rows.length,1)
  debit[5]=true
  f.renderChecks()
  assert.equal(f.rows[0]('input').checked,true)
  assert.deepEqual(f.counts(),{fees:0,payments:0})
})

test('an unpaid annual fee stays due on the first of the month and through September 5',()=>{
  const f=fixture([annual,monthly,repayment],'2026-03-31')
  for(const date of ['2026-04-01','2026-09-05']){
    f.days.local=f.days.us=date
    f.refreshDay()
    assert.deepEqual(f.counts(),{fees:1,payments:0})
    assert.equal(f.find('#badge').dataset.due,1)
    assert.equal(f.rows[1]('.entry').classList.contains('upcoming'),false)
    assert.equal(f.rows[0]('.entry').classList.contains('upcoming'),true)
    assert.equal(f.rows[2]('.entry').classList.contains('upcoming'),true)
    assert.equal(f.taskState(annual,date.slice(0,7)).key,'finance-v1:2026-03:年费:annual')
  }
})

test('a March confirmation lasts until September 6 and monthly checks use the account time zone',()=>{
  const f=fixture([annual,monthly,repayment],'2026-03-06')
  const box=f.rows[1]('input')
  box.checked=true
  box.onchange()
  f.days.local=f.days.us='2026-09-05'
  f.refreshDay()
  assert.equal(f.rows[1]('input').checked,true)
  assert.equal(f.find('#badge').dataset.due,0)
  f.days.local='2026-09-06'
  f.refreshDay()
  assert.equal(f.rows[1]('input').checked,false)
  assert.equal(f.taskState(annual,'2026-09').key,'finance-v1:2026-09:年费:annual')
  assert.deepEqual(f.counts(),{fees:1,payments:1})
  assert.equal(f.find('#badge').dataset.due,2)
  f.days.us='2026-09-06'
  f.refreshDay()
  assert.deepEqual(f.counts(),{fees:2,payments:1})
  assert.equal(f.find('#badge').dataset.due,3)
})

test('a failed check or undo cannot change the persisted completion or the due badge',()=>{
  const f=fixture(),row=f.rows[0],box=row('input'),undo=f.find('#undoBox')
  f.find('#pending').checked=true
  f.bookStore.fail=()=>true
  box.checked=true
  box.onchange()
  assert.equal(box.checked,false)
  assert.equal(row('.saveFailure').hidden,false)
  assert.equal(undo.hidden,true)
  assert.equal(f.counts().fees,1)
  assert.equal(f.find('#badge').dataset.due,1)
  assert.equal(f.data.size,0)
  f.bookStore.fail=null
  box.checked=true
  box.onchange()
  assert.equal(undo.hidden,false)
  assert.equal(f.counts().fees,0)
  f.bookStore.fail=()=>true
  undo.querySelector('button').onclick()
  assert.equal(box.checked,true)
  assert.equal(f.find('#badge').dataset.due,0)
  assert.equal(f.counts().fees,0)
  f.bookStore.fail=null
  undo.querySelector('button').onclick()
  f.renderChecks()
  assert.equal(f.rows[0]('input').checked,false)
  assert.equal(f.counts().fees,1)
})

test('a failed note stays a draft across redraws and retry preserves the saved check',()=>{
  const f=fixture()
  f.bookStore.fail=()=>true
  const note=f.rows[0]('.memo')
  note.value='draft'
  note.oninput()
  assert.equal(f.find('#draftNotice').hidden,false)
  assert.equal(f.taskState(annual,'2026-04').note,'')
  f.data.set('finance-v1:2026-03:年费:annual',JSON.stringify({done:true,date:'2026-03-08',manual:true}))
  f.renderChecks()
  assert.equal(f.rows[0]('.memo').value,'draft')
  assert.equal(f.rows[0]('.retryNote').hidden,false)
  f.bookStore.fail=null
  f.rows[0]('.retryNote').onclick()
  assert.equal(f.find('#draftNotice').hidden,true)
  const state=f.taskState(annual,'2026-04')
  assert.equal(state.note,'draft')
  assert.equal(state.done,true)
  assert.equal(state.date,'2026-03-08')
})

test('failed waiver writes revert the toggle and leave the annual fee due',()=>{
  const f=fixture(),toggle=f.rows[0]('.waiver').querySelector('input')
  f.bookStore.fail=()=>true
  toggle.checked=true
  toggle.onchange()
  assert.equal(toggle.checked,false)
  assert.equal(f.counts().fees,1)
  assert.equal(f.rows[0]('.saveFailure').hidden,false)
})

test('a delayed Hong Kong fee remains checked until March 6 without deferring repayments',()=>{
  const hk=[...annual],payment=[...repayment]
  hk[4]=payment[4]=true
  const f=fixture([hk,payment],'2028-02-06')
  assert.deepEqual(f.counts(),{fees:0,payments:1})
  f.days.local='2028-03-05'
  f.refreshDay()
  assert.equal(f.rows[0]('input').checked,true)
  assert.deepEqual(f.counts(),{fees:0,payments:0})
  f.days.local='2028-03-06'
  f.refreshDay()
  assert.equal(f.rows[0]('input').checked,false)
  assert.deepEqual(f.counts(),{fees:1,payments:1})
})

test('waiver rollback preserves a legacy uncheck if writing its replacement fails',()=>{
  const f=fixture()
  const record='finance-v1:2026-03:年费:annual'
  f.data.set(record,JSON.stringify({done:false,note:'legacy'}))
  f.renderChecks()
  const toggle=f.rows[0]('.waiver').querySelector('input')
  f.bookStore.fail=key=>key===record
  toggle.checked=true
  toggle.onchange()
  assert.equal(toggle.checked,false)
  assert.equal(f.taskState(annual,'2026-04').exempt,false)
  assert.equal(f.counts().fees,1)
  f.bookStore.fail=null
  toggle.checked=true
  toggle.onchange()
  assert.equal(f.counts().fees,0)
  assert.equal(f.taskState(annual,'2026-04').note,'legacy')
})

test('checking in a stale window preserves the newest note and its confirmation date',()=>{
  const f=fixture(),record='finance-v1:2026-03:年费:annual'
  const row=f.rows[0]
  f.data.set(record,JSON.stringify({done:true,note:'saved in another tab',date:'2026-03-13',manual:true}))
  row('input').checked=true
  row('input').onchange()
  assert.equal(row('.memo').value,'saved in another tab')
  assert.equal(f.taskState(annual,'2026-04').date,'2026-03-13')
  assert.equal(f.taskState(annual,'2026-04').note,'saved in another tab')
})

test('an unsaved note conflict cannot leak into a check, including after a redraw',()=>{
  const f=fixture(),key='finance-v1:2026-03:年费:annual'
  f.data.set(key,JSON.stringify({done:false,note:'remote'}))
  const note=f.rows[0]('.memo')
  note.value='local'
  note.oninput()
  assert.equal(f.taskState(annual,'2026-04').note,'remote')
  f.renderChecks()
  const row=f.rows[0]
  row('input').checked=true
  row('input').onchange()
  assert.equal(f.taskState(annual,'2026-04').note,'remote')
  assert.equal(f.taskState(annual,'2026-04').done,true)
  assert.equal(row('.memo').value,'local')
  assert.equal(row('.retryNote').hidden,false)
  row('.memo').value='local update'
  row('.memo').oninput()
  assert.equal(f.taskState(annual,'2026-04').note,'remote')
  assert.equal(f.find('#draftNotice').hidden,false)
})

test('corrupt records, bad dates and unreadable fee settings cannot be overwritten by a check',()=>{
  for(const raw of ['not-json','{}','{"done":true,"date":"2030-02-31"}','{"done":"yes"}']){
    const f=fixture(),key='finance-v1:2026-03:年费:annual'
    f.data.set(key,raw)
    f.renderChecks()
    f.rows[0]('input').checked=true
    f.rows[0]('input').onchange()
    assert.equal(f.data.get(key),raw)
    assert.equal(f.rows[0]('.saveFailure').hidden,false)
  }
  const f=fixture(),key='waiver:annual'
  f.data.set(key,'{"2026-03":"false"}')
  f.renderChecks()
  const toggle=f.rows[0]('.waiver').querySelector('input')
  toggle.checked=true
  toggle.onchange()
  assert.equal(f.data.get(key),'{"2026-03":"false"}')
  assert.equal(f.counts().fees,1)
})

test('coalescing queued note edits never reverts a check from another window',()=>{
  const f=fixture(),pending=[],note=f.rows[0]('.memo')
  f.bookStore.change=write=>pending.push(write)
  for(const text of ['one','two','three']){
    note.value=text
    note.oninput()
  }
  f.data.set('finance-v1:2026-03:年费:annual',JSON.stringify({done:true,manual:true,date:'2026-03-18'}))
  pending[0]()
  assert.equal(f.taskState(annual,'2026-04').note,'')
  pending[1]();pending[2]()
  const result=f.taskState(annual,'2026-04')
  assert.equal(result.note,'three')
  assert.equal(result.done,true)
  assert.equal(result.date,'2026-03-18')
})

test('statement reminders span New Year and ignore a check before issue',()=>{
  const bill=[...repayment,null,'2025-01',null,{statement:'2026-12-18',due:'2027-01-13'}]
  const key='finance-v1:2026-12:还款:payment'
  const data=new Map([[key,JSON.stringify({done:true,date:'2026-12-06'})]])
  const count=day=>fixture([bill],day,data).counts().payments
  assert.equal(count('2026-12-18'),0)
  assert.equal(count('2026-12-19'),1)
  assert.equal(count('2027-01-13'),1)
  data.set(key,JSON.stringify({done:true,date:'2026-12-20'}))
  assert.equal(count('2027-01-06'),0)
  assert.equal(count('2027-01-18'),0)
  assert.equal(count('2027-01-19'),1)
})
test('a single waiver request bypasses the semiannual schedule',()=>{
  const fee=[...annual,null,'2025-01',null,{waiver:'2028-08-01'}]
  assert.equal(fixture([fee],'2028-07-31').counts().fees,0)
  assert.equal(fixture([fee],'2028-08-01').counts().fees,1)
  const data=new Map([['finance-v1:2028-08:年费:annual',JSON.stringify({done:true,date:'2028-08-01'})]])
  assert.equal(fixture([fee],'2028-09-06',data).counts().fees,0)
})

test('introductory fee check is editable and never closes the renewal request',()=>{
  const fee=[...annual,null,'2025-01',null,{waiver:'2028-08-01'}]
  const f=fixture([fee],'2026-12-20')
  const box=f.rows[0]('input')
  assert.equal(box.disabled,false)
  assert.equal(box.checked,true)
  box.checked=false
  box.onchange()
  assert.equal(fixture([fee],'2026-12-20',f.data).counts().fees,1)
  box.checked=true
  box.onchange()
  assert.equal(fixture([fee],'2028-07-31',f.data).rows[0]('input').checked,true)
  assert.equal(fixture([fee],'2028-08-01',f.data).counts().fees,1)
})

test('a due date before the next closing stays on the preceding bill',()=>{
  const card=[...repayment,null,null,null,{statement:'2030-12-04',due:'2031-01-01',nextClosing:'2031-01-04',inferredStatement:true}]
  const f=fixture([card],'2031-01-01')
  assert.match(f.rows[0]('p').textContent,/预计 2030-12-04 出账.*2031-01-01 到期/)
  const data=new Map([['finance-v1:2030-12:还款:payment',JSON.stringify({done:true,date:'2030-12-06'})]])
  assert.equal(fixture([card],'2031-01-04',data).counts().payments,0)
  const next=fixture([card],'2031-01-05',data)
  assert.equal(next.counts().payments,1)
  assert.match(next.rows[0]('p').textContent,/^2031-01-04 出账 · 2031-01-05 提醒 · 预计 2031-02-01 到期/)
})

test('fixed same-month bills reset on the second and fall due on the tenth',()=>{
  const card=[...repayment,null,null,null,{statement:'2030-12-01',due:'2030-12-10',fixed:true}]
  const data=new Map([['finance-v1:2030-12:还款:payment',JSON.stringify({done:true,date:'2030-12-06'})]])
  assert.equal(fixture([card],'2031-01-01',data).counts().payments,0)
  const next=fixture([card],'2031-01-02',data)
  assert.equal(next.counts().payments,1)
  assert.match(next.rows[0]('p').textContent,/^2031-01-01 出账 · 2031-01-02 提醒 · 2031-01-10 到期/)
})

test('February closing reminders use the next calendar day',()=>{
  const card=[...repayment,null,null,null,{statement:'2030-12-28',due:'2031-01-16',estimatedDue:true}]
  assert.equal(fixture([card],'2030-12-28').counts().payments,0)
  assert.match(fixture([card],'2030-12-29').rows[0]('p').textContent,/2030-12-29 提醒 · 预计 2031-01-16 到期/)
  for(const [date,expected] of [['2031-03-01','2031-03-01'],['2032-02-29','2032-02-29']]){
    const f=fixture([card],date)
    assert.equal(f.counts().payments,1)
    assert.ok(f.rows[0]('p').textContent.includes(expected+' 提醒'))
  }
})

test('annual review replaces both semiannual dates and resets on the anniversary',()=>{
  const fee=[...annual,null,null,null,{annual:'2031-06-03'}]
  const count=(day,data)=>fixture([fee],day,data).counts().fees
  assert.equal(count('2031-06-02'),0)
  assert.equal(count('2031-06-03'),1)
  const saved=new Map([['finance-v1:2031-06:年费:annual',JSON.stringify({done:true,date:'2031-06-03'})]])
  for(const day of ['2031-09-06','2032-03-06','2032-06-02'])assert.equal(count(day,saved),0)
  assert.equal(count('2032-06-03',saved),1)
})

test('relative payment deadlines follow actual month lengths and exempt only the zero bill',()=>{
  const card=[...repayment,null,null,null,{statement:'2030-11-27',fixed:true,noPayment:'2030-11-27',dueDays:20}]
  assert.equal(fixture([card],'2030-12-27').counts().payments,0)
  for(const [date,due] of [['2030-12-28','2031-01-16'],['2031-02-28','2031-03-19'],['2032-02-28','2032-03-18']]){
    const f=fixture([card],date)
    assert.equal(f.counts().payments,1)
    assert.ok(f.rows[0]('p').textContent.includes(due+' 到期'))
  }
})

test('monthly fee override changes the due day without changing saved keys',()=>{
  const card=[...monthly,null,null,null,{monthlyDay:20}]
  const f=fixture([card],'2031-01-19')
  f.days.us='2031-01-19'
  assert.equal(f.counts().fees,0)
  f.days.us='2031-01-20'
  assert.equal(f.counts().fees,1)
  f.data.set('finance-v1:2031-01:月费:monthly',JSON.stringify({done:true,date:'2031-01-15',note:'saved'}))
  assert.equal(f.counts().fees,0)
  assert.equal(f.taskState(card,'2031-01').note,'saved')
  f.days.us='2031-02-20'
  assert.equal(f.counts().fees,1)
})
