// Calendar export and task state are local. Mailbox actions stay with the mail agent.
/* @include features/mail/agenda.js */
const mailView=(()=>{
  const root=document.getElementById('mail')
  const strip=document.getElementById('ml-related')
  let relatedRequest,selection
  const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'
  const el=id=>root.querySelector('#ml-'+id)
  const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';')
  const svg=path=>`<svg class="fl-i" aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`
  const icons={
    today:'M3 6h18v13H3zM3 6l9 7 9-7',pending:'M5 3h14v18H5zM8 9l2 2 5-5M9 16h6',
    calendar:'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8 15h3',
    done:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9ZM8 12l3 3 5-6',
    all:'M4 6h16v14H4zM2 3h20v5H2zM9 12h6'
  }
  const tabs={today:'今日摘要',pending:'待处理',calendar:'日程',done:'已完成',all:'全部摘要'}
  const providers={gmail:'Gmail',outlook:'Outlook'}
  const states={ready:'已整理',partial:'部分完成',failed:'检查失败',waiting:'等待整理',stale:'待更新'}
  const targets={'#career':'求职进展','#checks':'账户提醒','#points':'积分里程','#rewards':'银行奖励','#assets':'设备资产','#health':'健康总览','#health/records':'检查记录','#ledger':'明细','#cards':'银行卡','#home':'财务总览','#plan':'开卡计划'}
  const categories=['求职','财务','学校','生活','健康','设备','积分','其他']
  // Display instants in the current system zone. The morning digest still
  // belongs to its Beijing processing day, even while the owner travels.
  let zone,clock,localLabel
  function updateZone(){
    const next=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'
    if(next===zone)return false
    zone=next
    localLabel=zoneName(zone)+'时间'
    clock=new Intl.DateTimeFormat('zh-CN',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
    return true
  }
  updateZone()
  const zoneNote=(item,kind)=>{
    const assumed=item[kind+'Zone']
    if(!assumed||item[kind+'Time'])return ''
    return ' · 推测为'+zoneName(assumed)+'时间'
  }
  const day=t=>t.length===10?t:today(zone,new Date(t))
  const stamp=t=>`${day(t).replaceAll('-','/')}${t.length===10?'':' '+clock.format(new Date(t))}`
  const short=t=>{
    const current=today(zone),value=day(t)
    return value===current?'今天':value.slice(0,4)===current.slice(0,4)?value.slice(5).replace('-','/'):value.replaceAll('-','/')
  }
  const key=t=>t.length===10?Date.parse(t+'T23:59:59.999+08:00'):Date.parse(t)
  const due=(t,approx=false)=>`${approx?'约 ':''}${short(t)}${t.length===10?'':' '+clock.format(new Date(t))}`
  const finished=i=>i.done||i.state==='已完成'
  const pending=i=>i.state==='待处理'&&!finished(i)
  const deadline=i=>i.deadline||i.eventAt
  const priority={'紧急':0,'重要':1,'一般':2}
  const size=15
  let visible=false,data,serial=0,request,signature='',busy=false,mode='today',page=0,jump,rows=[]
  root.innerHTML=`<div class="fl-head">
    <div><h1>邮件</h1><small id="ml-date"></small></div>
    <button id="ml-refresh" class="ml-btn" title="重新读取已整理的邮件">${svg('M20 11a8 8 0 1 0-1 5M20 4v7h-7')}刷新</button>
  </div>
  <div id="ml-note" role="status" class="fl-panel"></div>
  <div id="ml-body" hidden>
    <div class="fl-panel" id="ml-tabs" role="group" aria-label="邮件视图">${Object.entries(tabs).map(([id,title])=>`<button data-mode="${id}" aria-pressed="false"><span>${svg(icons[id])}${title}</span><b></b></button>`).join('')}</div>
    <div id="ml-columns">
      <section class="fl-panel" id="ml-list" tabindex="-1">
        <div class="fl-row"><h2 id="ml-heading"></h2><small id="ml-count" aria-live="polite"></small></div>
        <div id="ml-options">
          <input id="ml-search" type="search" autocomplete="off" aria-label="在当前视图搜索" placeholder="搜索发件人、主题或摘要">
          <select id="ml-source" aria-label="来源邮箱"><option value="">全部邮箱</option><option value="gmail">Gmail</option><option value="outlook">Outlook</option></select>
          <select id="ml-category" aria-label="邮件分类"><option value="">全部分类</option>${categories.map(c=>`<option>${c}</option>`).join('')}</select>
          <button id="ml-clear" hidden>重置</button>
        </div>
        <div id="ml-calendar" hidden>
          <div><b>Apple 日历</b><small id="ml-explain"></small></div>
          <div><button class="ml-btn" id="ml-choose">批量导入</button>
            <button class="ml-btn" id="ml-download" hidden>下载 .ics</button>
            <button class="ml-btn" id="ml-batch" hidden></button></div>
        </div>
        <div id="ml-rows"></div>
        <div id="ml-feedback" hidden role="status"></div>
        <div id="ml-pages"><button class="ml-btn" id="ml-back">上一页</button><span></span><button class="ml-btn" id="ml-next">下一页</button></div>
        <p id="ml-hint" hidden></p>
      </section>
      <div id="ml-side">
        <section class="fl-panel"><div class="fl-row"><h2>近期日程</h2><button data-view="calendar">查看全部</button></div><div id="ml-agenda"></div></section>
        <section class="fl-panel"><div class="fl-row"><h2>邮箱检查</h2><small id="ml-localzone"></small></div><div id="ml-sync"></div>
        <details id="ml-history"><summary>处理记录</summary><div></div></details></section>
      </div>
    </div>
  </div>`
  el('note').textContent='正在读取邮件摘要…'
  el('refresh').hidden=!local
  if(!local)el('note').innerHTML=`邮件保存在本机。双击「启动 Orbit.command」后，<a href="http://127.0.0.1:${config.demo?4821:4820}/#mail">进入邮件页 ↗</a>`

  function linkFor(item){
    if(!item.link)return ''
    try{
      const u=new URL(item.link)
      const hosts=item.source==='gmail'?['mail.google.com']:['outlook.office.com','outlook.office365.com','outlook.live.com']
      if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.includes(u.hostname)){
        return `<a class="ml-btn" href="${esc(u.href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">查看原邮件 ↗</a>`
      }
    }catch{}
    return ''
  }
  // Store only revision fingerprints on this browser. Opening an import sheet
  // does not tell us whether the user saved anything in Calendar.
  const calendarHistory='orbit.mail.calendar.v1'+(config.demo?'.demo':'')
  const exported=new Set()
  function readExports(){
    try{
      const ids=JSON.parse(localStorage.getItem(calendarHistory))
      if(Array.isArray(ids))for(const id of ids)if(/^[a-f0-9]{64}$/.test(id))exported.add(id)
    }catch{}
  }
  readExports()
  let batch=null,exporting=false,alertTimer
  const slotKey=i=>i.calendar?.[i.kind==='截止'?'deadline':'event']
  const dateLabel=(item,at,label)=>{
    const end=label==='日程'&&item.eventEndAt
    const hint=label==='日程'?item.eventTime:item.deadlineTime
    const until=label==='日程'&&item.eventEndTime
    let value=due(at)
    if(at.length===10)value+=hint?' '+hint+(until?' – '+until:'')+' · 时区待确认':end?' · 全天':' · 可补时间'
    if(end){
      if(at.length===10){
        const last=new Date(Date.parse(end)-86400000).toISOString().slice(0,10)
        value=last===at?value:short(at)+' 至 '+short(last)+' · 全天'
      }else value+=' – '+(day(end)===day(at)?clock.format(new Date(end)):due(end))
    }
    return (item.estimated?'预计':'')+label+' · '+value+zoneNote(item,label==='日程'?'event':'deadline')
  }
  function calendarButton(item,kind){
    const id=item.calendar?.[kind]
    if(!id)return ''
    const label=kind==='event'?'日程':'截止'
    if(batch&&item.kind){
      return `<label class="ml-pick"><input type="checkbox" data-pick="${esc(id)}"
        aria-label="选择${label} · ${esc(item.title)}" ${batch.has(id)?'checked':''} ${exporting?'disabled':''}>选择</label>`
    }
    const again=exported.has(id)
    const title=again?'已发起过导入或下载，请核对日历以免重复':'在 Apple 日历中选择日历并确认'
    const both=!item.kind&&item.calendar.deadline&&item.calendar.event
    const action=(again?'重新打开':'加入日历')+(both?' · '+label:'')
    return `<button class="ml-btn ml-add" data-calendar="${esc(id)}" ${exporting?'disabled':''}
      title="${title}" aria-label="${action} · ${esc(item.title)}">${svg(icons.calendar)}${action}</button>`
  }
  function calendarBar(){
    const bar=el('calendar')
    bar.hidden=mode!=='calendar'||!rows.length
    if(bar.hidden){batch=null;return}
    if(batch){
      const allowed=new Set(rows.map(slotKey))
      for(const id of batch)if(!allowed.has(id))batch.delete(id)
    }
    el('choose').textContent=batch?'取消选择':'批量导入'
    el('choose').disabled=exporting
    el('batch').hidden=!batch
    el('download').hidden=!batch
    el('batch').textContent='加入日历 · '+(batch?.size||0)
    el('batch').disabled=el('download').disabled=exporting||!batch?.size
    el('explain').textContent=batch?'默认只选尚未导出的未来日程，预计时间和推测时区需手动勾选。':
      '已有时间的日程按原时刻导入。缺少时间或时区时，可在导入前补全。'
  }
  function feedback(text){
    const node=el('feedback')
    clearTimeout(alertTimer)
    node.textContent=text
    node.hidden=false
    alertTimer=setTimeout(()=>{node.hidden=true},6500)
  }
  /* @include features/mail/time-picker.js */
  async function exportCalendar(keys,action){
    if(exporting||!keys.length||picker.open)return
    if(keys.length>200)return feedback('一次可导入 200 项，请缩小筛选范围。')
    const times=await chooseTimes(keys,action)
    if(!times||exporting||!visible)return
    exporting=true
    root.querySelectorAll('[data-calendar],[data-pick]').forEach(b=>b.disabled=true)
    calendarBar()
    try{
      const r=await fetch('/portal/mail/calendar',{method:'PUT',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json'},
        body:JSON.stringify({keys,mode:action,...(Object.keys(times).length?{times}:{})})})
      if(r.status===400)return feedback('请核对日程时间和时区后重新导入。')
      if(r.status===409){
        await sync(true)
        return feedback('日程有变动，请核对更新后的时间再导入。')
      }
      if(r.status===429)return feedback('日历正在打开，请稍候。')
      if(!r.ok)throw Error()
      if(r.headers.get('content-type')?.startsWith('text/calendar')){
        const url=URL.createObjectURL(await r.blob())
        const link=document.createElement('a')
        link.href=url
        link.download='Orbit.ics'
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(()=>URL.revokeObjectURL(url),60000)
        feedback((action==='open'&&!config.demo?'无法直接打开日历，已改为下载。':'')+'请打开 Orbit.ics，确认导入 '+keys.length+' 项。')
      }else{
        if(!(await r.json()).opened)throw Error()
        feedback('已交给 Apple 日历，请在弹窗中确认添加 '+keys.length+' 项。')
      }
      readExports()
      keys.forEach(id=>{
        exported.add(id)
        if(times[id])chosenTimes.set(id,times[id])
        else chosenTimes.delete(id)
      })
      try{localStorage.setItem(calendarHistory,JSON.stringify([...exported].slice(-1000)))}catch{}
      batch=null
    }catch{
      feedback('日程导出未完成，请刷新后重试。')
    }finally{
      exporting=false
      render()
    }
  }
  function timing(item){
    const dates=item.kind?[[item.at,item.kind]]:[[item.deadline,'截止'],[item.eventAt,'日程']]
    return dates.filter(([t])=>t).map(([at,label])=>
      `<time datetime="${esc(at)}" class="${key(at)<Date.now()&&!finished(item)?'ml-late':''}">${esc(dateLabel(item,at,label))}</time>`).join('')
  }
  function message(item,index,expand){
    const done=finished(item)
    const urgent=!done&&item.priority==='紧急'
    const target=Object.hasOwn(targets,item.target)?item.target:''
    const canEdit=item.state==='待处理'
    return `<details class="ml-item" data-id="${esc(item.id)}" data-row="${esc(item.kind?slotKey(item):item.id)}" ${expand?'open':''}>
      <summary>
        <span class="ml-meta">${urgent?'<strong>紧急</strong>':!done&&item.priority==='重要'?'<strong class="ml-important">重要</strong>':''}<b>${esc(item.category)}</b>
          <span>${esc(item.sender)} · ${esc(providers[item.source])}</span><time title="${esc(stamp(item.receivedAt))}">${esc(due(item.receivedAt))}</time></span>
        <span class="ml-title">${esc(item.title)}</span>
        <span class="ml-excerpt">${esc(item.summary)}</span>
        <span class="ml-foot"><span class="${done?'ml-ok':pending(item)?'ml-open':''}">${done?'已完成':item.review?'日程变更待复核':esc(item.state)}</span>${timing(item)}</span>
        ${svg('m6 9 6 6 6-6')}
      </summary>
      <div class="ml-detail">
        ${item.review?'<p><b>日程有变</b>原安排已勾选。请核对最新时间和地点，再确认这次变更。</p>':''}
        ${item.location&&item.kind!=='截止'?`<p><b>地点</b>${esc(item.location)}</p>`:''}
        ${item.action?`<p><b>下一步</b>${esc(item.action)}</p>`:''}
        ${item.english?`<p lang="en">${esc(item.english)}</p>`:''}
        <small>收到于 ${esc(stamp(item.receivedAt))} · ${esc(localLabel)}${item.estimated?' · 时间为推算，请核对原件':''}</small>
        <div>${!item.kind?calendarButton(item,'event')+calendarButton(item,'deadline'):''}${linkFor(item)}${target==='#career'&&item.careerId?`<button class="ml-btn" data-career="${esc(item.careerId)}">查看对应投递 →</button>`:target?`<a class="ml-btn" href="${target}">${targets[target]} →</a>`:''}
          ${canEdit?`<button class="ml-btn" data-toggle="${index}" title="仅更新 Orbit，原邮箱不变">${item.done?'恢复待办':svg(icons.done)+(item.review?'确认已核对变更':'标记完成')}</button>`:''}
        </div>
      </div>
    </details>`
  }
  function collect(){
    const all=[...data.items].sort((a,b)=>key(b.receivedAt)-key(a.receivedAt))
    const tasks=all.filter(pending).sort((a,b)=>{
      const aDue=deadline(a),bDue=deadline(b)
      return (aDue?key(aDue):Infinity)-(bDue?key(bDue):Infinity)||priority[a.priority]-priority[b.priority]
    })
    const agenda=[]
    for(const item of all.filter(i=>!finished(i))){
      if(item.deadline&&pending(item))agenda.push({...item,at:item.deadline,kind:'截止'})
      if(item.eventAt)agenda.push({...item,at:item.eventAt,kind:'日程'})
    }
    agenda.sort((a,b)=>key(a.at)-key(b.at))
    return {today:all.filter(i=>i.day===data.date).sort((a,b)=>priority[a.priority]-priority[b.priority]),
      pending:tasks,calendar:agenda,done:all.filter(finished),all}
  }
  function side(calendar){
    const now=Date.now()
    const state=i=>agendaState(i.at,i.kind==='日程'?i.eventEndAt:null,now)
    const upcoming=calendar.filter(i=>state(i)!=='past').slice(0,4)
    const agendaTime=i=>{
      const hint=i.kind==='日程'?i.eventTime:i.deadlineTime
      return due(i.at,i.estimated)+(hint?' '+hint+' · 时区待确认':zoneNote(i,i.kind==='日程'?'event':'deadline'))
    }
    el('agenda').innerHTML=upcoming.map(i=>`<button data-id="${esc(i.id)}">
      <span class="ml-badge"><small>${+day(i.at).slice(5,7)} 月</small><b>${day(i.at).slice(-2)}</b></span>
      <span><b>${esc(i.title)}</b><small>${state(i)==='live'?'进行中':i.kind} · ${esc(agendaTime(i))}</small></span>
      ${svg('m9 6 6 6-6 6')}</button>`).join('')||'<p>已整理邮件中暂无后续日程。</p>'
    el('sync').innerHTML=Object.entries(providers).map(([key,label])=>{
      const status=data.sources[key]
      const checked=data.sourceTimes?.[key]
      const result=status==='error'?'检查失败':status==='ok'?(data.status==='stale'?'上次成功':'已检查'):'待检查'
      return `<div class="fl-row"><b>${label}</b><span class="${status==='ok'?'ml-ok':status==='error'?'ml-late':''}">${result}${checked?" · "+esc(stamp(checked)):""}</span></div>`
    }).join('')
    el('history').querySelector('div').innerHTML=data.runs.map(run=>`<p>${esc(run.checkedAt?stamp(run.checkedAt):run.day)} · ${esc(states[run.status]||'待核对')}<br>${run.initial?'首次整理':'整理'} ${esc(run.count)} 条 · 静默归档 ${esc(run.archived)} 封</p>`).join('')||'<p>暂无整理记录。</p>'
  }
  function render(){
    if(!data)return
    const groups=collect()
    side(groups.calendar)
    el('tabs').querySelectorAll('button').forEach(btn=>{
      const id=btn.dataset.mode
      btn.setAttribute('aria-pressed',id===mode)
      btn.querySelector('b').textContent=groups[id].length
    })
    el('heading').textContent=tabs[mode]
    const terms=el('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const source=el('source').value,category=el('category').value
    el('clear').hidden=!terms.length&&!source&&!category&&!selection
    if(selection)el('heading').textContent=selection.label
    rows=groups[mode].filter(i=>{
      if(selection&&!selection.ids.has(i.id))return false
      if(source&&source!==i.source||category&&category!==i.category)return false
      const txt=[i.sender,i.title,i.summary,i.action,i.english,i.day,i.category,i.priority,finished(i)?'已完成':i.state].join(' ').toLowerCase()
      return terms.every(q=>txt.includes(q))
    })
    calendarBar()
    const total=Math.ceil(rows.length/size)
    const wanted=rows.findIndex(i=>i.id===jump)
    if(wanted>=0)page=Math.floor(wanted/size)
    page=Math.max(0,Math.min(page,total-1))
    const start=page*size
    el('count').textContent=`${rows.length} ${mode==='calendar'?'项 · '+localLabel:'封'}`
    const expanded=new Set([...el('rows').querySelectorAll('details[open]')].map(d=>d.dataset.row))
    let date=''
    el('rows').innerHTML=rows.slice(start,start+size).map((item,n)=>{
      let title=''
      if(mode==='calendar'&&date!==day(item.at)){
        date=day(item.at)
        title=`<h3>${esc(date.replaceAll('-',' / '))}${date===today(zone)?' · 今天':''}</h3>`
      }
      const body=message(item,start+n,wanted>=0?item.id===jump:expanded.has(item.kind?slotKey(item):item.id))
      if(!item.kind)return body
      return title+`<div class="ml-slot">${body}${calendarButton(item,item.kind==='截止'?'deadline':'event')}</div>`
    }).join('')
    el('hint').hidden=!rows.length||mode!=='calendar'
    el('hint').textContent=el('hint').hidden?'':'导入后如有改期或取消，请在 Apple 日历更新原日程。'
    if(!rows.length){
      const empty=!el('clear').hidden?'没有匹配的邮件':mode==='today'&&data.status!=='ready'?'今日摘要尚未齐全':'暂时没有相关记录'
      el('rows').innerHTML=`<div class="ml-empty">${svg(icons[mode])}${empty}
        ${mode!=='all'?'<button data-view="all">浏览全部摘要</button>':''}</div>`
    }
    el('pages').hidden=total<2
    el('pages').querySelector('span').textContent=`${page+1} / ${total}`
    el('back').disabled=!page
    el('next').disabled=page+1>=total
    if(wanted>=0)requestAnimationFrame(()=>el('rows').querySelector('details[open]')?.scrollIntoView({block:'center'}))
    jump=null
  }
  function notice(text){
    el('note').hidden=!text
    el('note').textContent=text||''
  }
  function display(){
    const notices={waiting:'等待今日邮件整理。可先查看已保存的记录。',stale:'尚未收到今天的整理结果。以下是上次保存的记录。',partial:'部分邮箱未完成检查，今日摘要可能不完整。',failed:'本次邮箱检查失败，历史待办仍保留。'}
    notice(notices[data.status])
    el('date').textContent=(config.demo?'演示数据 · ':'')+(data.checkedAt?stamp(data.checkedAt)+' 更新 · ':'')+localLabel+(zone==='Asia/Shanghai'?'':' · 摘要按北京日期整理')
    el('localzone').textContent=localLabel
    el('body').hidden=false
    render()
  }
  async function sync(force=false){
    if(!visible||!local||busy)return
    request?.abort()
    const id=++serial,ctrl=request=new AbortController()
    const timer=setTimeout(()=>ctrl.abort(),12000)
    el('refresh').disabled=true
    try{
      const res=await fetch('/portal/mail',{cache:'no-store',signal:ctrl.signal})
      const next=await res.json()
      if(id!==serial)return
      if(!res.ok||!Array.isArray(next.items))throw Error()
      const sig=JSON.stringify(next)
      if(updateZone()||sig!==signature||force||jump){
        data=next
        display()
        signature=sig
      }else if(!el('agenda').contains(document.activeElement)){
        side(collect().calendar)
      }
    }catch{
      if(id===serial){
        signature=''
        notice(data?'无法刷新本机记录，仍显示上次读取的内容。':'邮件数据暂时不可用，请确认本机服务已启动后刷新。')
      }
    }finally{
      clearTimeout(timer)
      if(id===serial)el('refresh').disabled=false
    }
  }
  async function toggle(item,button){
    if(busy||item?.state!=='待处理')return
    busy=true
    button.disabled=true
    request?.abort()
    serial++
    const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12000)
    let ok=false
    try{
      const r=await fetch('/portal/mail',{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:item.id,done:!item.done,previous:item.done,revision:item.revision}),signal:ctrl.signal})
      ok=r.ok&&(await r.json()).ok
    }catch{}finally{
      clearTimeout(timeout)
      busy=false
      button.disabled=false
    }
    if(ok){
      item.done=!item.done
      window.dispatchEvent(new Event('orbit-mail-changed'))
    }
    await sync(true)
    if(!ok)notice('未能确认修改。请刷新后核对当前状态。')
  }
  function reset(){
    selection=null
    for(const key of ['search','source','category'])el(key).value=''
    page=0
  }
  function open(filter='today',id,subset){
    mode=Object.hasOwn(tabs,filter)?filter:'all'
    jump=id
    reset()
    selection=subset
    const hash=mode==='calendar'?'#mail/calendar':'#mail'
    if(location.hash!==hash)location.hash=hash
    else render()
  }
  mode=viewPrefs.pick('mail.mode',Object.keys(tabs).filter(k=>k!=='calendar'),'today')
  for(const id of ['source','category'])viewPrefs.restore('mail.'+id,el(id))
  function rememberFilters(){
    for(const id of ['source','category'])viewPrefs.save('mail.'+id,el(id).value)
  }
  for(const id of ['search','source','category'])el(id).oninput=()=>{
    if(id!=='search')rememberFilters()
    page=0;render()
  }
  el('choose').onclick=()=>{
    readExports()
    batch=batch?null:new Set(rows.filter(i=>key(i.at)>=Date.now()&&!i.estimated&&!(i.kind==='日程'?i.eventZone:i.deadlineZone)&&!exported.has(slotKey(i)))
      .map(slotKey).filter(Boolean).slice(0,200))
    render()
  }
  el('rows').addEventListener('change',event=>{
    const id=event.target.dataset.pick
    if(!batch||!id)return
    if(event.target.checked)batch.add(id)
    else batch.delete(id)
    calendarBar()
  })
  el('batch').onclick=()=>exportCalendar([...batch],'open')
  el('download').onclick=()=>exportCalendar([...batch],'download')
  el('clear').onclick=()=>{reset();rememberFilters();render()}
  el('refresh').onclick=()=>sync(true)
  root.addEventListener('click',event=>{
    const button=event.target.closest('button')
    if(!button)return
    const d=button.dataset
    if(d.calendar)return exportCalendar([d.calendar],'open')
    if(d.mode){
      mode=d.mode
      if(mode!=='calendar')viewPrefs.save('mail.mode',mode)
      selection=null
      page=0
      history.replaceState(history.state,'',mode==='calendar'?'#mail/calendar':'#mail')
      render()
    }
    if(d.view)open(d.view)
    if(d.career)careerView.open('record:'+d.career)
    if(d.id)open('all',d.id)
    if(d.toggle!==undefined)toggle(rows[Number(d.toggle)],button)
    if(button===el('back')||button===el('next')){
      page+=button===el('next')?1:-1
      render()
      el('list').scrollIntoView({block:'start'})
    }
  })
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
  setInterval(()=>{if(!document.hidden)sync()},60000)
  async function related(route){
    relatedRequest?.abort()
    strip.hidden=true
    strip.replaceChildren()
    if(!local||!Object.hasOwn(targets,route))return
    const ctrl=relatedRequest=new AbortController()
    const timer=setTimeout(()=>ctrl.abort(),8000)
    try{
      const response=await fetch('/portal/mail',{cache:'no-store',signal:ctrl.signal})
      if(!response.ok)return
      const info=await response.json()
      if(ctrl.signal.aborted||relatedRequest!==ctrl)return
      const rows=info.items.filter(i=>i.target===route&&pending(i))
      if(!rows.length)return
      const label=targets[route]+' · 关联邮件'
      const first=rows.sort((a,b)=>(deadline(a)?key(deadline(a)):Infinity)-(deadline(b)?key(deadline(b)):Infinity))[0]
      strip.innerHTML='<strong>邮件待办</strong><span></span><button type="button"></button>'
      const at=deadline(first)
      strip.querySelector('span').textContent=(route==='#health'?'健康事项':first.title)+(at?' · '+due(at,first.estimated):'')
      const button=strip.querySelector('button')
      button.textContent='查看 '+rows.length+' 封 →'
      button.onclick=()=>open('pending',rows.length===1?first.id:null,{label,ids:new Set(rows.map(i=>i.id))})
      strip.hidden=false
    }catch{
      if(!ctrl.signal.aborted)strip.hidden=true
    }finally{clearTimeout(timer)}
  }
  return {open,related,show(calendar){visible=true;if(calendar)mode='calendar';else if(mode==='calendar')mode='today';sync(true)},hide(){visible=false;serial++;batch=null;picker.close();request?.abort()}}
})()
