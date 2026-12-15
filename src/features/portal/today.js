const portal=(()=>{
  const root=document.getElementById('today')
  const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'
  const esc=v=>String(v??'').replace(/[<>"'&]/g,s=>'&#'+s.charCodeAt(0)+';')
  const find=id=>document.getElementById('fl-'+id)
  const svg=(path,cls='')=>`<svg class="fl-i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`
  const next=svg('m9 6 6 6-6 6'),arrow=svg('M4 12h15m-6-6 6 6-6 6')
  const icon=name=>document.querySelector(`.pages a[href="#${name}"] svg`).outerHTML
  const dateLabel=day=>`${+day.slice(5,7)} 月 ${+day.slice(-2)} 日`
  let displayZone=systemZone()
  const time=t=>wallTime(new Date(t),displayZone)
  const localDate=t=>today(displayZone,new Date(t))
  const localStamp=t=>{
    const date=localDate(t)
    return (date===today(displayZone)?'':dateLabel(date)+' ')+time(t)
  }
  const area={life:'生活',finance:'财务',health:'健康',career:'求职',mail:'邮件'}
  const actionIcons={
    apple:'M10 6h11M10 12h11M10 18h11M3 6l1.4 1.5L7 4.7M3 12l1.4 1.5L7 10.7M3 18l1.4 1.5L7 16.7',
    career:'M3 6h18v15H3ZM8 6V3h8v3M3 11q9 5 18 0M12 12v3',
    mail:'M3 5h18v14H3zM3 6l9 7 9-7',
    payments:'M2 6h20v13H2zM2 10h20M6 15h4',
    fees:'M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h4',
    choices:'M3 3h9l9 9-9 9-9-9zM8 8h.1M10 13l2 2 4-4',
    pending:'M4 20h16V4H4ZM8 9h8m-8 5h4',
    meals:'M4 3v6q0 3 4 3t4-3V3M8 3v18M20 3q-5 2-5 10h5m0-10v18',
    points:'m2 10 5-6h10l5 6-10 11ZM2 10h20M12 4l-4 6 4 11 4-11Z',
    warranty:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM9 12l2 2 4-5'
  }
  let visible=false,health,jobs,mail,ledger,editions,position=0,request=0,lastDay='',lastRead=0
  root.innerHTML=`
    <div class="fl-head">
      <div><h1 id="fl-hello"></h1><span id="fl-date"></span></div>
      <div class="fl-actions">
        <button id="fl-meal">${svg(actionIcons.meals)}记一餐</button>
        <button id="fl-add">${svg('M5 12h14M12 5v14')}记一笔</button>
      </div>
    </div>
    <div id="fl-offline" hidden><span>当前打开的是离线文件。双击「启动 Orbit.command」即可查看邮件、求职、健康和每日简报。</span><a href="http://127.0.0.1:${config.demo?4821:4820}/">打开完整版 ${arrow}</a></div>
    <div class="fl-top">
      <div class="fl-brief">
        <div class="fl-brow">${icon('today')}${local?'AI 每日简报':'本月收支'}<span id="fl-stamp"></span></div>
        <div id="fl-story" aria-live="polite"></div>
        <div class="fl-tools">
          <button id="fl-archive">${svg('M3 12a9 9 0 1 0 3-6L3 9m0-6v6h6m3-2v5l3 2')}近七日</button>
          <button id="fl-read" hidden></button>
          <div id="fl-pager"><button aria-label="上一条">${svg('m15 6-6 6 6 6')}</button><span></span><button aria-label="下一条">${next}</button></div>
        </div>
      </div>
      <div class="fl-panel fl-tasks">
        <div class="fl-row"><h2>优先处理</h2><div class="fl-links"><button id="fl-past" hidden>近七日简报</button><a href="#checks">账户提醒 ${next}</a></div></div>
        <div id="fl-list"></div><button id="fl-expand" hidden></button>
      </div>
    </div>
    <div class="fl-row fl-label"><h2>我的近况</h2><div class="fl-utils"><button id="fl-sources" aria-haspopup="dialog" aria-controls="fl-inspect"><i></i><span>数据状态</span></button><button id="fl-edit">${svg('M4 6h4m5 0h7M4 18h7m5 0h4M8 4h5v4H8zM11 16h5v4h-5z')}我想关注</button><button id="fl-refresh" aria-label="刷新" title="重新读取本机数据">${svg('M20 11a8 8 0 1 0-1 5M20 4v7h-7')}刷新</button></div></div>
    <div class="fl-grid">
      <button class="fl-panel fl-tile" id="fl-finance"></button>
      <button class="fl-panel fl-tile" id="fl-career"></button>
      <button class="fl-panel fl-tile" id="fl-journal"></button>
    </div>
    <div id="fl-streams" hidden>
      <section class="fl-panel fl-stream" aria-labelledby="fl-inbox-heading">
        <div class="fl-row"><h2 id="fl-inbox-heading">其他重要通知</h2><button id="fl-allmail">全部摘要 ${next}</button></div>
        <small id="fl-mail-check" role="status"></small>
        <div id="fl-inbox"></div>
      </section>
      <section class="fl-panel fl-stream" aria-labelledby="fl-agenda-heading">
        <div class="fl-row"><h2 id="fl-agenda-heading">后续日程</h2><button id="fl-schedule">邮件日程 ${next}</button></div>
        <small id="fl-agenda-meta"></small>
        <div id="fl-agenda"></div>
        <button id="fl-agenda-more" hidden></button>
      </section>
    </div>
    <dialog id="fl-focus" aria-labelledby="fl-topics">
      <div class="fl-row"><h2 id="fl-topics">我想关注</h2><button aria-label="关闭">${svg('m6 6 12 12M18 6 6 18')}</button></div>
      <p>写下想让 AI 持续研究的问题。每天生成简报时，会优先查找有依据的新变化。</p>
      <textarea rows="5" aria-label="我的关注事项" placeholder="例如，最近餐饮支出增长，是几次大额采购，还是日常花费变多了？"></textarea>
      <small>限 500 字，仅存本机。清空后保存即可取消关注。</small>
      <div class="fl-row"><span id="fl-feedback" role="status"></span><button id="fl-save">保存</button></div>
    </dialog>
    <dialog id="fl-inspect" aria-labelledby="fl-inspect-title">
      <div class="fl-row"><h2 id="fl-inspect-title">数据状态</h2><button id="fl-dismiss" aria-label="关闭">${svg('m6 6 12 12M18 6 6 18')}</button></div>
      <div id="fl-inspect-tabs" hidden>
        <button id="fl-state" type="button" aria-pressed="true" aria-controls="fl-data-pane">来源</button>
        <button id="fl-log" type="button" aria-pressed="false" aria-controls="fl-log-pane">操作日志</button>
      </div>
      <section id="fl-data-pane">
      <p id="fl-observed" role="status"></p>
      <div id="fl-sources-list"></div>
      <div class="fl-row fl-inspect-actions"><button id="fl-backup">浏览器备份与迁移</button><button id="fl-copy" hidden>从本机补入记录</button><button id="fl-recheck">重新读取</button></div>
      <small>重新读取只检查本机已有记录。不会收取邮件、导入健康数据或生成简报。</small>
      </section>
      <section id="fl-log-pane" hidden>
        <div class="fl-log-tools">
          <select id="fl-log-area" aria-label="筛选日志模块"><option value="">全部模块</option></select>
          <label><input type="checkbox" id="fl-log-issues">只看异常</label>
          <button id="fl-log-refresh" type="button">刷新</button>
          <input type="search" id="fl-log-key" aria-label="按请求编号或批次筛选" placeholder="请求编号或批次" maxlength="64" autocomplete="off" spellcheck="false">
        </div>
        <p role="status" id="fl-log-status"></p>
        <ol id="fl-events"></ol>
        <button id="fl-earlier" type="button" hidden>更早的操作</button>
      </section>
    </dialog>
    <div class="fl-meta"><span id="fl-status"></span><button id="fl-transfer">浏览器备份与迁移 ${next}</button></div>
    <dialog id="fl-history" aria-label="近七日简报"><div class="fl-row"><h2>近七日简报</h2><button aria-label="关闭">${svg('m6 6 12 12M18 6 6 18')}</button></div><div id="fl-issues"></div></dialog>`
  root.querySelector('.fl-brief').prepend(find('scene').content.cloneNode(true))
  find('add').onclick=()=>finance.view({},true)
  find('meal').onclick=()=>healthView.newMeal()
  find('transfer').onclick=()=>portalTransfer.open()
  find('finance').onclick=()=>finance.view({year:ledger.period.slice(0,4),month:ledger.period.slice(-2),status:'已入账',base:'CNY',mode:'priced'})
  for(const name of ['meal','journal','career'])find(name).hidden=!local
  find('offline').hidden=local
  root.classList.toggle('fl-file',!local)
  find('career').onclick=()=>location.hash='career'
  find('journal').onclick=()=>{
    if(health?.diet&&!health.diet.count&&health.meals===0)return healthView.newMeal()
    location.hash='health/meals'
  }
  find('streams').hidden=!local
  find('allmail').onclick=()=>mailView.open('all')
  find('schedule').onclick=()=>mailView.open('calendar')
  let agendaExpanded=false
  find('agenda-more').onclick=()=>{agendaExpanded=!agendaExpanded;streams()}
  window.addEventListener('orbit-mail-changed',()=>{mail=undefined;if(visible)sync()})
  find('refresh').onclick=()=>{finance.refresh();show()}
  function welcome(){
    const now=new Date(),day=today(displayZone,now),hour=+time(now).slice(0,2)
    find('hello').textContent=hour<5?'夜深了':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':'晚上好'
    find('date').innerHTML=`${dateLabel(day)}，星期${'日一二三四五六'[new Date(day).getUTCDay()]}<span> · ${esc(zoneName(displayZone))}时间</span>`
  }
  const current=()=>editions?.find(e=>!e.unreadable&&e.date===today())
  const unreadable=()=>editions?.some(e=>e.unreadable&&e.date===today())
  const storyNumber=()=>position-Number(!!current()?.summary)
  const readKey=()=>`folio-brief:${current().date}:${current().generatedAt}`
  function readMask(){
    try{return Number(bookStore.getItem(readKey()))||0}catch{return 0}
  }
  function updateRead(){
    const button=find('read')
    button.hidden=!current()?.items[storyNumber()]
    if(button.hidden)return
    const read=!!(readMask()&(1<<storyNumber()))
    button.setAttribute('aria-pressed',read)
    button.innerHTML=svg('m4 12 5 5L20 6')+(read?'已读':'标为已读')
  }
  find('read').onclick=()=>{
    try{bookStore.setItem(readKey(),String(readMask()^(1<<storyNumber())));updateRead()}
    catch{find('read').textContent='无法保存'}
  }
  const link=item=>item.href?`<a href="${esc(item.href)}">${esc(item.action)}${arrow}</a>`:''
  /* @include features/portal/edition.js */
  /* @include features/portal/outcomes.js */
  function brief(){
    const edition=current(),items=edition?.summary?[edition.summary,...edition.items]:edition?.items||[]
    // Keep history reachable without reserving a second column on quiet days.
    const quiet=local&&!items.length
    root.querySelector('.fl-brief').hidden=quiet
    find('past').hidden=!quiet||!editions?.some(e=>e.summary||e.items?.length||e.blocks?.length)
    if(quiet){
      position=0
      find('story').replaceChildren()
      return
    }
    if(position>=items.length)position=0
    const item=items[position],pager=find('pager')
    pager.hidden=items.length<2
    pager.querySelector('span').textContent=`${position+1} / ${items.length}`
    find('archive').hidden=!local
    const summary=storyNumber()<0
    const published=summary&&edition?.updatedAt||edition?.generatedAt
    find('stamp').textContent=published?`${localStamp(published)} 更新`:''
    updateRead()
    let title,body,cta=''
    if(item){
      title=item.title
      body=item.body
      cta=`${link(item)}${summary?'':resultButton(edition,storyNumber())}<span>${esc(item.source)}</span>`
    }else if(!local){
      title=ledger.count?'本月结余 '+finance.fmt(ledger.net):'本月还没有已入账明细'
      body=ledger.count?`本月收入 ${finance.fmt(ledger.income)}，净支出 ${finance.fmt(ledger.expense)}。${ledger.unpriced?ledger.unpriced+' 笔缺少汇率，未计入。':''}`:'可以先记一笔收支，或查看过去的月报。'
      cta=`<a href="#investments">查看月报 ${arrow}</a>`
    }
    find('story').innerHTML=`<h2>${esc(title)}</h2><p>${esc(body)}</p><div>${cta}</div>`
    const destination=find('story').querySelector('a')
    if(item?.evidence&&destination)destination.onclick=event=>{event.preventDefault();openEvidence(item)}
  }
  function turn(direction){
    const n=(current()?.items.length||0)+Number(!!current()?.summary)
    if(!n)return
    position=(position+n+direction)%n
    brief()
    motion(find('story'),[{opacity:.35,transform:`translateX(${direction*8}px)`},{opacity:1,transform:'none'}],220)
  }
  find('pager').firstElementChild.onclick=()=>turn(-1)
  find('pager').lastElementChild.onclick=()=>turn(1)
  const history=find('history')
  find('past').onclick=find('archive').onclick=()=>{
    find('issues').innerHTML=editions?.map(e=>e.unreadable?`<h3>${dateLabel(e.date)} · 读取失败</h3>`:`<h3>${dateLabel(e.date)} · ${wallTime(new Date(e.generatedAt),config.book)}${displayZone===config.book?"":" "+esc(zoneName(config.book))+"时间"}</h3>`+
      (e.summary?`<div><small>${esc(e.summary.source)}</small><b>${esc(e.summary.title)}</b><p>${esc(e.summary.body)}</p>${link(e.summary)}</div>`:'')+
      (e.items.map((item,i)=>`<div><small>${area[item.area]} · ${esc(item.source)}</small><b>${esc(item.title)}</b><p>${esc(item.body)}</p>${resultButton(e,i)}${link(item)}</div>`).join('')||(!e.summary&&!e.blocks?.length?'<p>当日没有重要新事项。</p>':''))+blocks(e,true)).join('')||
      `<p>${editions?'近七日还没有简报。':'简报暂时无法读取。'}</p>`
    for(const button of find('issues').querySelectorAll('[data-result]')){
      const edition=editions.find(e=>e.date===button.dataset.day)
      const item=edition.items[button.dataset.result]
      const a=button.nextElementSibling
      if(a&&item.evidence)a.onclick=event=>{event.preventDefault();history.close();openEvidence(item)}
    }
    history.showModal()
    history.scrollTop=0
  }
  history.querySelector('button').onclick=()=>history.close()
  history.onclick=e=>{if(e.target===history||e.target.closest('a'))history.close()}

  // The mail archive contains summaries only. Keep sender addresses, links and details off the overview.
  const mailTitle=item=>item.category==='健康'?'健康事项':item.title
  function mailStatus(){
    if(!mail)return mail===undefined?'正在读取邮件摘要':'邮件摘要暂不可用'
    const checked=mail.checkedAt?localStamp(mail.checkedAt):''
    const missing=['gmail','outlook'].filter(key=>mail.sources?.[key]!=='ok').map(k=>k==='gmail'?'Gmail':'Outlook')
    if(mail.status==='ready'&&!missing.length)return 'Gmail · Outlook'+(checked?' · '+checked+' 检查':'')
    if(mail.status==='partial')return (missing.join('、')||'部分邮箱')+' 未完成检查'
    if(mail.status==='failed')return '邮箱检查失败，待重试'
    if(mail.status==='stale')return checked?'上次检查于 '+checked:'今日尚未检查'
    return '等待今日邮件整理'
  }
  function streamRows(name,rows,empty){
    const panel=find(name)
    panel.replaceChildren()
    if(!rows.length){
      const note=document.createElement('span')
      note.className='fl-stream-empty'
      note.textContent=empty
      panel.append(note)
    }
    for(const {lead,title,detail,tone,open} of rows){
      const row=document.createElement('button')
      row.className='fl-stream-item'
      row.innerHTML=`<span class="fl-stream-tag ${tone}">${esc(lead)}</span><span><b>${esc(title)}</b><small>${esc(detail)}</small></span>${next}`
      row.onclick=open
      panel.append(row)
    }
  }
  /* @include features/portal/priorities.js */
  const actionDay=()=>planDay(jobs,mail)
  function eventRow(row){
    const [first]=row.emails,job=row.job
    const rawDay=row.at&&row.at.length===10
    const device=displayZone
    const day=row.at&&(rawDay?row.at:today(device,new Date(row.at)))
    const localDay=today(device)
    const date=day===localDay?'今天':day?(day.slice(0,4)===localDay.slice(0,4)?'':day.slice(2,4)+'/')+(+day.slice(5,7))+'/'+(+day.slice(-2)):''
    const kind=first&&row.at===first.deadline?'deadline':'event'
    const hint=rawDay&&first?.[kind+'Time']
    const assumed=first?.[kind+'Zone']
    const stamp=day?date+(rawDay?(hint?' '+hint:row.end?' 全天':''):' '+time(row.at)):''
    const sources=[]
    if(job)sources.push(['投递表',()=>careerView.open('record:'+job.id)])
    for(const item of row.emails)sources.push([item.source==='gmail'?'Gmail':'Outlook',()=>mailView.open('all',item.id)])
    const title=job?job.company+' · '+row.kind:mailTitle(first)
    const flag=row.review?'变更待复核':row.estimated?'预计时间':row.phase==='稍后'?'':row.phase
    const lead=stamp||flag||'待处理'
    const type=job?'求职':first.category+(row.kind==='待处理'?'':' · '+row.kind)
    const meta=[stamp&&flag,hint?'时区待确认':rawDay&&!row.end?'未注明时刻':'',
      !rawDay&&device!==config.book?zoneName(device)+'时间':'',assumed&&!hint?'推测为'+zoneName(assumed)+'时间':'',type,sources.length===1?sources[0][0]:''].filter(Boolean)
    const line=document.createElement('div')
    line.className='ob-event'
    line.dataset.urgency=row.order<2?'bad':row.order<5?'warn':'normal'
    const btn=document.createElement('button')
    btn.type='button'
    btn.className='ob-event-main'
    btn.dataset.keep=row.key
    const parts=lead.split(' ')
    const leadText=stamp&&parts.length===2?esc(parts[0])+' <b>'+esc(parts[1])+'</b>':esc(lead)
    btn.innerHTML='<span class="ob-event-time">'+leadText+'</span><span class="ob-event-title"><strong>'+esc(title)+'</strong><small>'+esc(meta.join(' · '))+'</small></span>'+next
    btn.onclick=(row.review&&row.emails.length?sources.at(-1):sources[0])[1]
    btn.setAttribute('aria-label',lead+'，'+title+'，'+meta.join('，'))
    line.append(btn)
    if(sources.length>1){
      const group=document.createElement('div')
      group.className='ob-event-links'
      group.setAttribute('role','group')
      group.setAttribute('aria-label',title+'的相关记录')
      for(const [index,[label,open]] of sources.entries()){
        const b=document.createElement('button')
        b.type='button';b.className='ob-link';b.textContent=label+(sources.filter(s=>s[0]===label).length>1?' '+sources.slice(0,index+1).filter(s=>s[0]===label).length:'')
        b.onclick=open
        group.append(b)
      }
      line.append(group)
    }
    return line
  }
  function streams(){
    if(!local)return
    const {news,later}=actionDay()
    const stamp=find('mail-check')
    stamp.textContent=mailStatus()
    stamp.classList.toggle('fl-stream-warning',['failed','partial','stale'].includes(mail?.status)||mail===null)
    streamRows('inbox',news.slice(0,3).map(item=>({
      lead:item.category,title:mailTitle(item),
      detail:[item.source==='gmail'?'Gmail':'Outlook',item.priority,item.state].join(' · '),
      tone:item.priority==='紧急'?'fl-stream-hot':'',
      open:()=>mailView.open('all',item.id)
    })),mail?.status==='ready'?'没有其他重要通知':'暂时没有可显示的邮件摘要')
    const meta=[zoneName(displayZone)+'时间']
    if(!jobs)meta.push(jobs===undefined?'正在读取求职表':'求职表未连接')
    if(mail?.status!=='ready')meta.push('邮件待更新')
    find('agenda-meta').textContent=meta.join(' · ')
    const agenda=find('agenda')
    if(later.length)agenda.replaceChildren(...later.slice(0,agendaExpanded?undefined:3).map(eventRow))
    else streamRows('agenda',[],'已读取的记录中暂无后续日程')
    const more=find('agenda-more')
    more.hidden=later.length<=3
    more.setAttribute('aria-expanded',String(agendaExpanded))
    more.textContent=agendaExpanded?'收起日程':'查看全部 '+later.length+' 项'
    const sections=find('streams').querySelectorAll('section')
    sections[0].hidden=!news.length&&mail?.status==='ready'
    sections[1].hidden=!later.length&&!!jobs
    find('streams').hidden=Array.from(sections).every(n=>n.hidden)
  }

  let expanded=false
  find('expand').onclick=()=>{expanded=!expanded;todo()}
  function todo(){
    const {counts,review,choices}=reminderSummary()
    const {actions}=actionDay()
    const apple=appleTasks.summary()
    const work=[
      ['apple',apple.label,apple.count,'apple'],
      ['career','已过截止的投递待核对',jobs?.overdue,'expired'],
      ['meals','饮食同步冲突',health?.conflicts,'health/meals'],
      ['choices',choices[0]&&choices.length===1?choices[0]:'选择返现类别',choices.length,'checks'],
      ['payments','信用账户还款',counts.payments,'checks'],
      ['fees','账户费用',counts.fees,'checks'],
      ['pending','待确认明细',ledger.pending,'ledger'],
      ['meals','待确认餐食',health?.unconfirmed,'health/meals'],
      ['points','积分到期提醒',+document.getElementById('badge').dataset.points,'points'],
      ['warranty','设备保修提醒',+document.getElementById('equipmentChecks')?.dataset.count,'assets']
    ].filter(row=>row[2]>0)
    const box=find('list')
    const active=box.contains(document.activeElement)?document.activeElement:null
    box.replaceChildren()
    const expand=find('expand')
    const count=actions.length+work.length
    expand.hidden=count<=4
    expand.textContent=expanded?'收起':`另有 ${Math.max(0,count-4)} 项待办`
    expand.setAttribute('aria-expanded',String(expanded))
    if(review.total&&count<=2){
      const info=document.createElement('div')
      info.className='fl-review'
      info.innerHTML=`<div class="fl-row"><span>本期账户核对</span><b>${review.complete} / ${review.total}</b></div>
        <progress aria-label="本期账户核对进度" value="${review.complete}" max="${review.total}"></progress>
        <small>按账户所在地计算，已豁免的费用除外</small>`
      box.append(info)
    }
    for(const row of actions.slice(0,expanded?undefined:4))box.append(eventRow(row))
    for(const [kind,title,n,target] of work.slice(0,expanded?work.length:Math.max(0,4-actions.length))){
      const btn=document.createElement('button')
      const text=esc(title)
      btn.dataset.keep=kind+':'+target
      btn.innerHTML=`<span class="fl-chip fl-${kind}">${svg(actionIcons[kind])}</span>${text}<b>${n}</b>${next}`
      btn.onclick=()=>{
        if(target==='apple')return appleTasks.open()
        if(target==='expired')return careerView.open('expired')
        if(target==='ledger')return finance.view({status:'待确认'})
        if(target==='checks'){
          document.getElementById('now').click()
          document.querySelector(`#jump button[data-panel=${kind==='choices'?'categoryChecks':kind}]`).click()
        }
        location.hash=target
      }
      box.append(btn)
    }
    if(!count){
      const incomplete=!!ledger.warning||local&&(!jobs||jobs.stale||mail?.status!=='ready'||!health||health.conflicts==null)
      const note=ledger.warning?'请检查本机账本提示':jobs?.stale?'有投递记录待核对':health&&health.conflicts==null?'未读取餐食状态':!local?'此处仅含离线财务提醒':!jobs?'未读取求职数据':mail?.status!=='ready'?mailStatus():health?'可以继续查看今日近况':'健康数据尚未接入本页'
      box.innerHTML+=`<div class="fl-clear">${incomplete?'':svg('M21 12a9 9 0 1 1-4-7M8 11l4 4L22 4')}<b>${incomplete?'部分来源尚未就绪':'暂时没有待核对项'}</b><small>${esc(note)}</small></div>`
    }
    if(active){
      const keep=active.dataset.keep||active.closest('.ob-event')?.querySelector('.ob-event-main')?.dataset.keep
      const matched=Array.from(box.querySelectorAll('[data-keep]')).find(b=>b.dataset.keep===keep)
      let target=matched
      if(matched&&active.closest('.ob-event-links')){
        const links=matched.parentNode.querySelectorAll('.ob-event-links button')
        target=Array.from(links).find(b=>b.textContent===active.textContent)||matched
      }
      if(target)target.focus({preventScroll:true})
      else{
        const title=box.closest('.fl-tasks')?.querySelector('h2')||box
        title.tabIndex=-1
        title.focus({preventScroll:true})
      }
    }
  }
  const heading=(name,label)=>`<span class="fl-row"><span class="fl-chip">${icon(name)}</span>${label}${next}</span>`
  function spark(points){
    const min=Math.min(...points),max=Math.max(...points)
    const trace=points.map((v,i)=>`${i?'L':'M'}${(i*300/(points.length-1)).toFixed(2)} ${(max===min?23:4+38*(max-v)/(max-min)).toFixed(2)}`).join(' ')
    return `<svg class="fl-chart" viewBox="0 0 300 50" preserveAspectRatio="none" role="img" aria-label="本月至今每日累计结余">
      <defs><linearGradient id="fl-water" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".23"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient></defs>
      <path fill="url(#fl-water)" d="${trace}V50H0Z"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2.25" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${trace}"/></svg>`
  }
  function refreshFinance(){
    if(!visible)return
    ledger=finance.snapshot()
    const f=ledger
    find('finance').innerHTML=heading('home','本月结余')+`<strong>${f.count?finance.fmt(f.net):'—'}</strong>`+
      `<small>${f.unpriced?`${f.unpriced} 笔缺少汇率，未计入`:f.count?`<span>收入 ${finance.fmt(f.income)}</span> <span>净支出 ${finance.fmt(f.expense)}</span>`:'本月还没有已入账明细'}</small>`+spark(f.progress)
    todo()
    if(observed||inspect.open)sourceStatus(find('refresh').hasAttribute('aria-busy'))
    if(!local)brief()
  }
  function career(){
    const panel=find('career')
    panel.innerHTML=heading('career','求职进展')
    if(!jobs){
      panel.innerHTML+='<strong>'+(jobs===undefined?'读取中…':'暂不可用')+'</strong>'
      return
    }
    const {upcoming=[],applied,recent,progressing,waiting,offers}=jobs
    const nextEvent=upcoming[0]
    const headline=nextEvent?esc(localStamp(nextEvent.deadline)):
      (Number.isInteger(recent)?recent+' <em>个近 7 日新投岗位</em>':applied+' <em>个已投岗位</em>')
    const sub=nextEvent?esc(nextEvent.company+' · '+nextEvent.event+(nextEvent.estimated?'（推算）':'')):
      '已投 '+applied+' 个岗位 · '+jobs.companies+' 家企业'
    const marks=[['待反馈',waiting],['进展中',progressing],['获 Offer',offers]].filter(([,v])=>Number.isInteger(v))
    panel.innerHTML+='<strong>'+headline+'</strong><small>'+sub+'</small>'+
      '<span class="fl-hiring">'+marks.map(([key,n])=>'<span><b>'+n+'</b>'+key+'</span>').join('')+'</span>'
  }
  function journal(){
    const info=find('journal'),d=health?.diet
    const title=heading('health','今日饮食')
    info.hidden=!local
    if(!local)return
    if(!d||d.day!==today(displayZone)){
      info.innerHTML=title+'<strong>'+(health===undefined?'读取中…':health?.meals==null?'暂不可用':'查看餐食明细')+'</strong>'
      return
    }
    const window=d.previousHigh?'此前 6 天有 '+d.previousHigh+' 天已记钠达到参考线':
      d.days?'近 7 天有 '+d.days+' 天记餐'+(d.sodiumDays!==d.days?'，其中 '+d.sodiumDays+' 天有钠记录':''):''
    const summary=window?'<span class="fl-diet">'+svg(actionIcons.meals)+esc(window)+'</span>':''
    if(!d.known){
      const detail=d.count?d.count+' <em>餐已确认</em>':health.meals?'查看待核对餐次':'记下第一餐'
      info.innerHTML=title+'<strong>'+detail+'</strong>'+(d.count?'<small>已确认餐次缺少钠的记录</small>':'')+summary
      return
    }
    const fmt=v=>v.toLocaleString('zh-CN',{maximumFractionDigits:1})
    const pct=d.amount*100/d.line
    const scope=d.count===d.known?d.count+' 餐已记':d.known+'/'+d.count+' 餐有值'
    info.innerHTML=title+'<strong><em>钠'+(d.estimated?'约':'')+'</em> '+fmt(d.amount)+' <em>mg</em></strong>'+
      '<small>'+scope+' · 全天参考低于 '+fmt(d.line)+' mg</small>'+
      '<span class="fl-sodium'+(pct>=100?' fl-high':'')+'"><progress aria-label="已记钠占每日参考值" value="'+Math.min(100,pct)+'" max="100"></progress>'+
      '<b>'+fmt(pct)+'%</b></span>'+summary
  }
  async function load(name,signal){
    if(!local)return null
    try{
      const r=await fetch('/portal/'+name,{cache:'no-store',signal})
      if(r.ok)return await r.json()
    }catch{}
    return null
  }
  /* @include features/portal/sources.js */
  /* @include features/portal/activity.js */
  let controller
  async function sync(){
    const id=++request
    controller?.abort()
    controller=new AbortController()
    const pending=controller,signal=pending.signal,timer=setTimeout(()=>pending.abort(),12000)
    find('refresh').setAttribute('aria-busy','true')
    sourceStatus(true)
    lastRead=Date.now()
    await Promise.all([
      appleTasks.refresh().then(()=>{if(id===request)todo()}),
      load('career-summary',signal).then(data=>{
        if(id!==request)return
        jobs=data?.available?data:null
        career();todo();streams()
      }),
      load('mail',signal).then(data=>{
        if(id!==request)return
        mail=Array.isArray(data?.items)?data:null
        streams();todo()
      }),
      load('health-summary?zone='+encodeURIComponent(displayZone),signal).then(h=>{
        if(id!==request)return
        health=h
        journal();todo()
      }),
      load('briefings',signal).then(data=>{
        if(id!==request)return
        if(data?.[0]?.generatedAt!==editions?.[0]?.generatedAt||data?.[0]?.updatedAt!==editions?.[0]?.updatedAt)position=0
        editions=Array.isArray(data)?data:null
        brief()
      })
    ])
    clearTimeout(timer)
    if(id!==request)return
    find('refresh').removeAttribute('aria-busy')
    sourceStatus(false,true)
  }
  function show(){
    visible=true
    displayZone=systemZone()
    if(lastDay!==today(displayZone)){
      lastDay=today(displayZone);observed=0
      position=0;agendaExpanded=false;health=jobs=mail=editions=undefined
    }
    welcome();refreshFinance();journal();career();streams();brief();sync()
  }
  function hide(){
    visible=false
    request++
    controller?.abort()
    document.querySelector('dialog.ob-result[open]')?.close()
    history.close()
    inspect.close()
    focus.close()
  }
  function tick(){
    if(!visible||document.hidden)return
    if(lastDay!==today(displayZone)||displayZone!==systemZone())return show()
    welcome()
    if(Date.now()-lastRead>=60000&&!history.open)sync()
  }
  setInterval(tick,30000)
  document.addEventListener('visibilitychange',tick)
  window.addEventListener('focus',tick)
  bookStore.watch(()=>{if(visible){refreshFinance();updateRead()}})
  return {show,hide,refreshFinance}
})()
