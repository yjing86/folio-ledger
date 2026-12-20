const period = document.querySelector('#period')
const checklist = document.querySelector('#checklist')
const warning = document.querySelector('#saveError')
const sections = [
  {id:'categoryChecks', title:'每月权益', cadence:'每月 1 日重新选择', groups:['每月权益'], start:1},
  {id:'fees', title:'账户费用', cadence:'月费按月 · 年费按卡片规则', groups:['美国账户月费','内地信用卡年费','香港年费']},
  {id:'payments', title:'还款', cadence:'每月核对 · 双币账单分别确认', groups:['内地信用卡','香港信用卡','美国信用卡','信用账户']}
]
const pendingFilter=document.querySelector('#pending')
pendingFilter.checked=viewPrefs.flag('checks.pending')
pendingFilter.onchange=()=>{
  if(!viewPrefs.save('checks.pending',pendingFilter.checked))warning.hidden=false
}
let activePanel=viewPrefs.pick('checks.panel',sections.map(s=>s.id),'fees')
for (const button of document.querySelectorAll('#jump button')) {
  button.onclick = () => {
    const jump = document.querySelector('#jump')
    const offset=parseFloat(getComputedStyle(jump).top)||0
    const pinned = jump.offsetHeight>0&&jump.getBoundingClientRect().top <= offset+1
    activePanel = button.dataset.panel
    viewPrefs.save('checks.panel',activePanel)
    for (const panel of checklist.children) panel.classList.toggle('active',panel.id === activePanel)
    reveal(document.getElementById(activePanel).querySelectorAll('.checkGroup'),45,12)
    for (const tab of document.querySelectorAll('#jump button')) tab.setAttribute('aria-pressed', tab === button)
    if (pinned) window.scrollBy(0,checklist.getBoundingClientRect().top - offset - jump.offsetHeight - 10)
  }
}
const undoBox = document.querySelector('#undoBox')
const noticeToggle = document.querySelector('#noticeToggle')
noticeToggle.setAttribute('aria-expanded',String(viewPrefs.flag('checks.notices')))
noticeToggle.onclick = () => {
  const open = noticeToggle.getAttribute('aria-expanded')!=='true'
  noticeToggle.setAttribute('aria-expanded', String(open))
  viewPrefs.save('checks.notices',open)
  if (open) reveal(document.querySelectorAll('#checkNotices>div:not([hidden])'),24,6)
}
let undoTimer
function dismissUndo() {
  clearTimeout(undoTimer)
  undoBox.hidden = true
  undoBox.querySelector('button').onclick = null
}
// Drafts are deliberately separate from the saved state used for progress and migration.
const reminderDrafts = new Map()
const draftNotice = document.querySelector('#draftNotice')
const categoryTasks = tasks.filter(task=>task[0]==='返现选类')
let followRegions=true
function taskMonth(task){
  return followRegions?today(task[8]).slice(0,7):period.value
}
function feePeriod(month,zone='Asia/Shanghai') {
  const now = today(zone)
  const date = month === now.slice(0,7) ? now : month + '-06'
  const year = Number(month.slice(0,4))
  if (date < year+'-03-06') return (year-1)+'-09'
  return year + (date < year+'-09-06' ? '-03' : '-09')
}
function taskState(task, month) {
  const [type,id,title,hint,hk,free] = task
  const rule=task[12],now=today(task[8])
  if(rule?.statement && month===now.slice(0,7) && now.slice(-2)<=rule.statement.slice(-2))
    month=shiftBillMonth(month,-1)
  // Acknowledging the introductory waiver cannot dismiss the renewal request.
  const introductory=rule?.waiver && (month===now.slice(0,7)?now:month+'-31')<rule.waiver
  const asOf=month===now.slice(0,7)?now:month+'-31'
  if(rule?.annual){
    const year=Number(asOf.slice(0,4))-(asOf.slice(4)<rule.annual.slice(4)?1:0)
    month=year+rule.annual.slice(4,7)
  }else if (type === '年费') month = introductory ? task[10] : rule?.waiver?.slice(0,7) || feePeriod(month,task[8])
  const key = ['finance-v1',month,type,id].join(':')
  let exempt = free,invalid=false
  try {
    if (type === '年费' && !rule?.waiver && !rule?.annual) {
      const changes = JSON.parse(bookStore.getItem('waiver:'+id) || '{}')
      if(!changes||typeof changes!=='object'||Array.isArray(changes)||
        Object.entries(changes).some(([day,val])=>!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(day)||typeof val!=='boolean'))throw Error()
      const effective = Object.keys(changes).filter(date => date <= month).sort().at(-1)
      if (effective) exempt = changes[effective]
    }
  } catch { invalid=true;warning.hidden = false }
  const deferred = type === '年费' && hk && !rule?.waiver && !free && month < config.hkStart
  let reason = introductory ? '当前免年费' : deferred ? config.hkStart+' 起检查' : ''
  if(rule?.noPayment?.slice(0,7)===month)reason='本期无需还款'
  if(rule?.previousPaid && rule.previousDue?.slice(0,7)===shiftBillMonth(month,1))reason='上期已还清'
  if(rule?.annual && asOf<rule.annual)reason=rule.annual+' 首次复核'
  if (exempt) reason = type === '月费' ? '按设置免月费' : '免年费'
  if (type === '返现选类') reason = task[11]?.[month] || ''
  const state = {key,reason,exempt,invalid,done:Boolean(reason),note:'',date:''}
  try {
    const saved = bookStore.getItem(key)
    if (saved!==null) {
      const record = JSON.parse(saved)
      if(!record||typeof record.done!=='boolean'||record.note!=null&&typeof record.note!=='string'||
        record.manual!==undefined&&typeof record.manual!=='boolean'||record.date&&(
          !/^\d{4}-\d\d-\d\d$/.test(record.date)||!Number.isFinite(Date.parse(record.date))||
          new Date(record.date).toISOString().slice(0,10)!==record.date))throw Error()
      // 旧版在香港还款项只填写备注时也会保存默认勾选，手动确认则有日期。
      if (hk && type === '还款' && !record.date) record.done = false
      if (!record.date && record.manual !== true && type === '月费' && free) record.done = true
      if (type === '年费' && !record.date && record.manual === false) record.done = Boolean(reason)
      if (type === '返现选类' && !record.manual && !record.date) record.done = Boolean(reason)
      if(rule?.statement && record.done && record.date<=month+rule.statement.slice(7))
        return {...state,note:record.note||''}
      return {...state,done:record.done,manual:record.manual,note:record.note||'',date:record.date||''}
    }
  } catch { state.invalid=true;warning.hidden = false }
  return state
}
function shiftBillMonth(month,n){
  const date=new Date(month+'-01T00:00:00Z')
  date.setUTCMonth(date.getUTCMonth()+n)
  return date.toISOString().slice(0,7)
}
function activeAccount(task,month){
  return !task[10]||task[10]<=month
}
function reminderDue(task, date) {
  const rule=task[12]
  if(rule?.annual)return date>=rule.annual
  if(rule?.waiver)return date>=rule.waiver
  if(rule?.statement)return date>rule.statement
  return activeAccount(task,date.slice(0,7))&&(task[0] === '年费' || task[0] === '返现选类' || +date.slice(-2) >= (rule?.monthlyDay || 6))
}
function reminderSummary() {
  const counts={payments:0,fees:0},review={total:0,complete:0},choices=[]
  for (const task of tasks) {
    const date=today(task[8])
    if (!reminderDue(task,date) && !((task[12]?.waiver||task[12]?.annual) && activeAccount(task,date.slice(0,7)))) continue
    const state=taskState(task,date.slice(0,7))
    if (task[0]==='返现选类') {
      if (!state.done) choices.push(task[2])
      continue
    }
    if (!state.done) counts[task[0]==='还款'?'payments':'fees']++
    if (!state.reason || !state.done) {
      review.total++
      if (state.done) review.complete++
    }
  }
  return {counts,review,choices}
}
const checkZones=[...new Set([config.book,...tasks.map(task=>task[8])])]
function updateProgress() {
  const local=today()
  const dates=checkZones.map(zone=>({zone,day:today(zone)}))
  const {counts,choices}=reminderSummary()
  const due=counts.fees+counts.payments+choices.length
  const alerts=pointsView.alerts()
  const important=dates.filter(({zone,day})=>zone===config.book||zone===config.us||day!==local)
  const stamp=day=>day.slice(0,4)===local.slice(0,4)?day.slice(5).replace('-','/'):day
  const hint=document.querySelector('#dateHint')
  hint.textContent=followRegions?
    important.map(({zone,day})=>zoneName(zone)+' '+stamp(day)).join(' · '):
    '核对月份 '+period.value
  hint.title=dates.map(({zone,day})=>zoneName(zone)+' '+day).join(' · ')
  const warranty=Number(document.getElementById('equipmentChecks')?.dataset.count||0)
  noticeToggle.hidden=!(alerts+warranty)
  noticeToggle.querySelector('span').textContent=[
    alerts&&'积分到期 '+alerts+' 批', warranty&&'保修到期 '+warranty+' 件'
  ].filter(Boolean).join('  ·  ')
  noticeToggle.setAttribute('aria-label','按今天提醒，'+noticeToggle.querySelector('span').textContent)
  if(noticeToggle.hidden)noticeToggle.setAttribute('aria-expanded','false')
  const badge=document.querySelector('#badge')
  badge.textContent=(due+alerts+warranty)||''
  badge.dataset.due=due
  badge.dataset.points=alerts
  for (const section of sections) {
    const panel = document.getElementById(section.id)
    const start=panel.querySelector('.entry.upcoming')?'未到提醒日':'本期无核对项'
    const boxes = [...panel.querySelectorAll('.entry:not(.upcoming) > label input')]
    const count = boxes.filter(box => box.checked).length
    const left = boxes.length - count
    const ring = panel.querySelector('.completion')
    ring.hidden=!boxes.length
    ring.style.setProperty('--filled',100*count/(boxes.length||1)+'%')
    ring.textContent = boxes.length ? Math.round(100*count/boxes.length)+'%' : '—'
    for (const group of panel.querySelectorAll('.checkGroup')) {
      const pending = group.querySelectorAll('.entry:not(.upcoming) > label input:not(:checked)').length
      group.querySelector('h3 span').textContent = pending ? pending+' 待办' : group.querySelector('.entry:not(.upcoming)') ? '✓ 已完成' : start
    }
    panel.querySelector('output').textContent = !boxes.length ? start : left ? left+' 项待办' : '已全部核对'
    panel.querySelector('small').textContent = left ? count+' / '+boxes.length : ''
    panel.querySelector('progress').max = boxes.length||1
    panel.querySelector('progress').value = count
    const tab=document.querySelector('[data-panel="'+section.id+'"]')
    tab.textContent=section.title+(left?' · '+left:'')
    tab.setAttribute('aria-label',section.title+'，'+(boxes.length ? left+' 待办' : start))
  }
}
function addTask(group,task) {
  const month = taskMonth(task)
  const state = taskState(task,month)
  const row = document.querySelector('#entry').content.cloneNode(true)
  const entry = row.querySelector('.entry')
  const localDay = today(task[8])
  const choice=task[0]==='返现选类'
  const rule=task[12]
  const future=(choice||!!rule) && month>localDay.slice(0,7) || !!rule?.statement && !reminderDue(task,month===localDay.slice(0,7)?localDay:month+'-31')
  entry.classList.toggle('upcoming',future || !rule?.waiver && !rule?.annual && month === localDay.slice(0,7) && !reminderDue(task,localDay))
  const failure = row.querySelector('.saveFailure')
  const retry = row.querySelector('.retryNote')
  const checkbox = row.querySelector('input')
  const note = row.querySelector('.memo')
  const status = row.querySelector('small')
  row.querySelector('b').textContent = task[2]
  const face = document.querySelector('#wallet .'+CSS.escape(task[7])+'.face')
  const mini = row.querySelector('.mini')
  if (face) {
    mini.append(face.cloneNode(true))
  } else {
    const image = document.createElement('img')
    image.src = config.art+encodeURIComponent(task[9] || task[7]+'.png')
    image.className = 'face'
    image.alt = ''
    mini.append(image)
  }
  if (task[0] !== '还款' || task[6] === '信用账户') row.querySelector('p').textContent = task[3]
  if(rule){
    checkbox.disabled=future
    if(future)row.querySelector('details').hidden=true
    if(rule.statement){
      const cycle=state.key.split(':')[1], day=cycle+rule.statement.slice(7)
      const reminder=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10)
      const sameMonth=rule.statement.slice(0,7)===rule.due?.slice(0,7)
      const due=rule.dueDays
        ? new Date(Date.parse(day+'T00:00:00Z')+rule.dueDays*86400000).toISOString().slice(0,10)
        : (sameMonth?cycle:shiftBillMonth(cycle,1))+rule.due.slice(7)
      const confirmed=rule.fixed || day===rule.nextClosing || day===rule.statement && !rule.inferredStatement && !rule.estimated
      row.querySelector('p').textContent=rule.noPayment===day?day+' 出账 · 本期无需还款':(confirmed?'':'预计 ')+day+' 出账 · '+reminder+' 提醒 · '+
        (due!==rule.previousDue&&(rule.estimatedDue||rule.estimated||!rule.fixed&&day!==rule.statement)?'预计 ':'')+due+' 到期'+(rule.estimated?'（港币日期待核实）':'')
    }
  }
  if (choice) {
    row.querySelector('p').textContent=month+'-01 · '+zoneName(task[8])+'时间 · 每月重新选择'
    note.placeholder='记录已选类别（可选）'
    checkbox.disabled=future
    if (future) row.querySelector('details').hidden=true
  }
  const summary = row.querySelector('summary')
  function noteLabel() {
    summary.textContent = note.value ? '有备注' : task[0] === '年费' ? '设置' : '备注'
  }
  note.value = reminderDrafts.get(state.key)?.value ?? state.note
  note.setAttribute('aria-label',task[2]+'备注')
  checkbox.checked = state.done
  function showStatus() {
    status.textContent = choice
      ? state.done ? '已选择 · '+(state.note || state.reason || state.date || month) : ''
      : state.done ? state.date ? '手动确认 · '+state.date : '默认勾选 · '+state.reason : ''
    if (choice && !state.done && !future) status.textContent = task[3]
  }
  showStatus()
  function showFailure(message='') {
    const draft = reminderDrafts.has(state.key)
    draftNotice.hidden = !reminderDrafts.size
    retry.hidden = !draft
    failure.textContent = message || (draft ? '备注未保存，请展开重试。' : '')
    failure.hidden = !failure.textContent
    entry.classList.toggle('saveFailed',!failure.hidden)
  }
  function save(current, noteOnly=false) {
    const manual = current.manual ?? (Boolean(current.date) || current.done !== Boolean(current.reason))
    const record = {done:current.done,date:current.date,note:note.value,manual}
    try {
      const latest=taskState(task,month)
      if(latest.invalid||state.invalid||latest.key!==state.key||future||choice&&followRegions&&taskMonth(task)!==month){
        checkbox.checked=state.done
        showFailure('核对周期已切换或原记录无法读取。请保留草稿并刷新，未覆盖原记录。')
        return false
      }
      const draft=reminderDrafts.get(state.key)
      // A check never edits the note. A note never decides the check or its date.
      if(noteOnly){
        if(latest.note!==(draft?.base??state.note)&&record.note!==latest.note){
          checkbox.checked=latest.done
          showFailure('另一窗口修改了备注，当前草稿未覆盖它。请展开后核对。')
          return false
        }
      }else{
        record.note=latest.note
        if((latest.date!==state.date||latest.done!==state.done)&&latest.done!==record.done){
          checkbox.checked=latest.done
          showFailure('另一窗口已修改此项，请核对最新记录后再保存。')
          return false
        }
        if(record.done&&latest.done&&latest.date)record.date=latest.date
      }
      bookStore.setItem(state.key,JSON.stringify(record))
    } catch {
      checkbox.checked = state.done
      showFailure(noteOnly ? '' : '勾选未保存，请检查浏览器存储后重试。')
      return false
    }
    if(noteOnly)reminderDrafts.delete(state.key)
    if(!reminderDrafts.has(state.key))note.value=record.note
    noteLabel()
    Object.assign(state,record)
    checkbox.checked = state.done
    showFailure()
    showStatus()
    return true
  }
  checkbox.onchange = () => bookStore.change(()=>{
    dismissUndo()
    const before = {done:state.done,date:state.date,manual:state.manual,reason:state.reason}
    const done = checkbox.checked
    if (!save({done,date:done ? today(task[8]) : '',manual:true})) return
    updateProgress()
    if (state.done && checkbox.offsetWidth) confirmPulse(checkbox)
    motion(checkbox,[{scale:1},{scale:1.1,offset:.4},{scale:1}],200)
    if (state.done && document.querySelector('#pending').checked) {
      undoBox.querySelector('span').textContent = '已核对 · '+(choice||task[1].startsWith('orbit-') ? task[2] : task[1])
      undoBox.hidden = false
      motion(undoBox,[{opacity:0,translate:'0 15px'},{opacity:1,translate:'0 0'}])
      undoBox.querySelector('button').onclick = () => bookStore.change(()=>{
        if (!save(before)) return
        updateProgress()
        dismissUndo()
        checkbox.focus()
      },checkbox,showFailure)
      undoTimer = setTimeout(dismissUndo,7000)
    }
  },checkbox,message=>{checkbox.checked=state.done;showFailure(message)})
  const waiver = row.querySelector('.waiver')
  if (task[0] === '年费' && !rule?.waiver && !rule?.annual) {
    const toggle = waiver.querySelector('input')
    toggle.checked = state.exempt
    toggle.onchange = () => bookStore.change(()=>{
      try {
        const current=taskState(task,month)
        if(state.invalid||current.invalid||current.key!==state.key||current.exempt!==state.exempt||current.date!==state.date){
          toggle.checked=current.exempt
          showFailure('记录有变化或无法读取，请刷新后再核对免年费设置。')
          return
        }
        const key = 'waiver:'+task[1]
        const changes = JSON.parse(bookStore.getItem(key) || '{}')
        const previous = JSON.stringify(changes)
        // Reconcile existing explicit unchecks and pre-manual-flag records only.
        const reconcile = !state.date && state.manual !== false && bookStore.getItem(state.key) !== null
        changes[feePeriod(month,task[8])] = toggle.checked
        bookStore.setItem(key,JSON.stringify(changes))
        if (reconcile) {
          const next = taskState(task,month)
          if (!save({...next,manual:false,done:Boolean(next.reason)})) {
            try { bookStore.setItem(key,previous) }
            catch {
              renderChecks()
              warning.textContent='免年费设置仅部分保存，请核对当前勾选与免年费设置。'
              warning.hidden=false
              return
            }
            toggle.checked = state.exempt
            showFailure('免年费设置未保存，请重试。')
            return
          }
        }
        renderChecks()
      } catch {
        toggle.checked = state.exempt
        showFailure('免年费设置未保存，请重试。')
      }
    },toggle,message=>{toggle.checked=state.exempt;showFailure(message)})
  } else waiver.remove()
  noteLabel()
  function saveNote() {
    const draft={value:note.value,base:reminderDrafts.get(state.key)?.base??state.note}
    reminderDrafts.set(state.key,draft)
    bookStore.change(()=>{
      if(reminderDrafts.get(state.key)!==draft)return
      save(taskState(task,month),true)
    },null,showFailure)
  }
  note.oninput = saveNote
  retry.onclick = ()=>{
    const draft=reminderDrafts.get(state.key)
    const current=taskState(task,month)
    if(draft&&draft.base!==current.note&&draft.value!==current.note){
      if(!confirm('另一窗口保存的备注是“'+current.note+'”。要用当前草稿替换吗？'))return
      draft.base=current.note
    }
    saveNote()
  }
  showFailure(state.invalid?'原记录无法读取，已暂停覆盖此项。':'')
  showStatus()
  group.append(row)
}
function renderChecks() {
  dismissUndo()
  checklist.replaceChildren()
  const showChoices=categoryTasks.some(task=>activeAccount(task,taskMonth(task)))
  document.querySelector('#checkScope').textContent=(showChoices?'每月 1 日选权益，':'')+
    (tasks.some(t=>t[12])?'账户费用与还款按各账户日期核对。':'每月 6 日核对月费与还款，3 月和 9 月 6 日核对年费。')
  if(!showChoices&&activePanel==='categoryChecks')activePanel='fees'
  for (const section of sections) {
    const panel = document.createElement('div')
    panel.id = section.id
    const tab=document.querySelector('[data-panel="'+section.id+'"]')
    tab.hidden=panel.hidden=section.id==='categoryChecks'&&!showChoices
    tab.setAttribute('aria-pressed',String(section.id===activePanel))
    panel.className = 'checkPanel'
    panel.classList.toggle('active',section.id === activePanel)
    panel.innerHTML = '<div class="checkHead"><span class="completion" aria-hidden="true"></span><h2>'+section.title+'<output></output></h2><div>'+section.cadence+'<small></small></div><progress aria-label="'+section.title+'进度"></progress></div>'
    for (const title of section.groups) {
      const items = tasks.filter(task => task[6] === title && activeAccount(task,taskMonth(task)))
      if (!items.length) continue
      const group = document.createElement('div')
      group.className = 'checkGroup'
      const heading = document.createElement('h3')
      heading.append(section.start===1?'返现类别':title,document.createElement('span'))
      group.append(heading)
      const zone=items[0][8],month=taskMonth(items[0])
      if (title.endsWith('年费') && items.every(t=>!t[12])) {
        const cycle=feePeriod(month,zone),year=Number(cycle.slice(0,4))
        const nextFeeDate=cycle.endsWith('-03')?year+'-09-06':(year+1)+'-03-06'
        const range = document.createElement('p')
        range.className = 'range'
        range.textContent = '本期自 '+cycle+'-06 起 · 下次更新 '+nextFeeDate
        group.append(range)
      }
      if(!title.endsWith('年费')&&section.start!==1&&items.some(t=>!t[12]&&!t[5])){
        const range=document.createElement('p')
        range.className='range'
        range.textContent=(items.some(t=>t[12])?items.filter(t=>!t[12]&&!t[5]).map(t=>t[2]).join('、')+' · ':'')+month+'-06 · '+zoneName(zone)+'时间'
        group.append(range)
      }
      for (const task of items) addTask(group,task)
      panel.append(group)
    }
    checklist.append(panel)
  }
  updateProgress()
  if (checklist.offsetWidth) reveal(checklist.querySelectorAll('.checkGroup'),30,9)
}
function setReviewMonth(value) {
  followRegions=!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value)
  period.value=followRegions ? today().slice(0,7) : value
  viewPrefs.save('checks.month',followRegions?'':value,today())
  renderChecks()
}
function changeMonth(offset) {
  const [year,month] = period.value.split('-').map(Number)
  if (!Number.isInteger(year)||!Number.isInteger(month)||year<1000||year>9999||month<1||month>12) return setReviewMonth('')
  const next = new Date(Date.UTC(year,month-1+offset,1))
  if(next.getUTCFullYear()>=1000&&next.getUTCFullYear()<=9999)setReviewMonth(next.toISOString().slice(0,7))
}
period.onchange = () => setReviewMonth(period.value)
document.querySelector('#prev').onclick = () => changeMonth(-1)
document.querySelector('#next').onclick = () => changeMonth(1)
document.querySelector('#now').onclick = () => setReviewMonth('')
const priorReview=viewPrefs.read('checks.month',v=>typeof v==='string'&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(v),'',today())
followRegions=!priorReview
period.value=priorReview||today().slice(0,7)
renderChecks()
let lastDay = zoneDayKey()
function refreshDay() {
  if (zoneDayKey() === lastDay) return
  if (followRegions) period.value = today().slice(0,7)
  lastDay = zoneDayKey()
  finance.refresh()
  pointsView.refresh()
  renderChecks()
}
window.addEventListener('focus',refreshDay)
window.addEventListener('pageshow',refreshDay)
document.addEventListener('visibilitychange',() => {
  if (!document.hidden) refreshDay()
})
setInterval(refreshDay,60000)
bookStore.watch(event => {
  if (!event.key || event.key.startsWith('finance-v1:') || event.key.startsWith('waiver:')) {
    if (document.activeElement.matches('.memo')) {
      document.activeElement.addEventListener('blur',renderChecks,{once:true})
    } else renderChecks()
  }
})
