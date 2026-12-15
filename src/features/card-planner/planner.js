const planView = (() => {
  const {products, priority, held, walletDebits={}} = /*catalog*/null
  const byId = new Map(products.map(item=>[item.id,item]))
  const root = document.getElementById('plan')
  const modal = document.getElementById('planDialog')
  const content = document.getElementById('planBody')
  const $ = id => document.getElementById(id)
  const key = 'finance-us-plan-v1'
  const labels = {wish:'准备办',applied:'已提交',opened:'已获批',later:'暂缓',declined:'未获批'}
  const types = {credit:'个人信用卡',debit:'借记卡',business:'商务信用卡'}
  const esc = value=>String(value??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
  const fmt = n=>'$'+n.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2})
  const price = p=>statusFor(p)?'费用待复核':p.fee===0?(p.kind==='debit'?'免月费':'免年费'):fmt(p.fee)+(p.kind==='debit'?' / 月':' / 年')
  const statusFor=p=>config.demo&&!p.checked&&!p.validThrough?'':termStatus(p.checked||config.planDate,today(config.book),p.validThrough,today(config.us))
  /* @include features/card-planner/schedule.js */
  /* @include features/card-planner/catalog.js */
  /* @include features/card-planner/backup.js */
  const catalog=createPlannerCatalog(products,types,statusFor)
  const compare = new Set()
  let kind='', lastMonth='', lastButton
  const defaultState = ()=>({cards:Object.fromEntries(priority.map(id=>[id,{status:'wish'}])),months:{},extra:[]})
  const storageWarning=$('planWarning').textContent
  // A confirmed wallet entry supersedes an older browser wish without touching storage on load.
  function withWallet(plan){
    if(!Object.keys(walletDebits).length)return plan
    const cards={...plan.cards},months={...plan.months}
    for(const [id,month] of Object.entries(walletDebits)){
      if(byId.get(id)?.kind!=='debit'||!isMonth(month))continue
      cards[id]={...cards[id],status:'opened',pinned:false}
      months[id]=month
    }
    return {...plan,cards,months}
  }
  function readPlan(){
    const raw=bookStore.getItem(key)
    const parsed=raw===null?defaultState():JSON.parse(raw)
    if(!parsed?.cards||!parsed.months||!Array.isArray(parsed.extra))throw Error('Invalid plan')
    return withWallet(parsed)
  }
  function loadPlan(){
    try {return readPlan()}
    catch {
      $('planWarning').textContent=storageWarning
      $('planWarning').hidden=false
      return withWallet(defaultState())
    }
  }
  let state = loadPlan()
  let scope=products.some(p=>state.cards[p.id]?.status==='wish')?'mine':'all'
  let reloadAfterClose=false
  function syncPlan(){
    if(modal.open){
      reloadAfterClose=true
      return
    }
    reloadAfterClose=false
    state=loadPlan()
    if(!root.hidden)refresh()
  }
  function saveError(message){
    if(!modal.open){
      $('planWarning').textContent=message
      $('planWarning').hidden=false
      return false
    }
    let warning=$('planSaveError')
    if(!warning){
      warning=document.createElement('div')
      warning.id='planSaveError'
      warning.setAttribute('role','alert')
      warning.className='loss'
      content.prepend(warning)
    }
    warning.textContent=message
    modal.scrollTop=0
    return false
  }
  function persist(next,id){
    try {
      // Treat the card and its opening month as one change. A schedule, record
      // edit or restore covers the whole snapshot and must never replace a newer one.
      const latest=readPlan()
      if(JSON.stringify(latest)!==JSON.stringify(state)){
        if(!id||JSON.stringify(latest.cards[id])!==JSON.stringify(state.cards[id])||latest.months[id]!==state.months[id]){
          syncPlan()
          return saveError(modal.open?'另一窗口已修改计划，本次未保存。请保留需要的内容，关闭后重新打开核对。':'另一窗口已修改此卡，已刷新计划。请核对后重试。')
        }
        next={...latest,cards:{...latest.cards,[id]:next.cards[id]},
          months:next.months===state.months?latest.months:{...latest.months,[id]:next.months[id]}}
      }
      next=withWallet(next)
      bookStore.setItem(key,JSON.stringify(next))
      state=next
      reloadAfterClose=false
      $('planWarning').hidden=true
      return true
    } catch {
      return saveError('未能保存，请检查本地开卡记录和浏览器存储权限后重试。')
    }
  }
  const ym = ()=>today(config.us).slice(0,7)
  const catalogDate=config.demo?'虚构样例':config.planDate||'日期待核对'
  if($('planCheckDate'))$('planCheckDate').textContent=config.demo?'个人记录为虚构样例。':'产品核对日期见各卡详情。'
  const valid=v=>isMonth(v)&&v<=ym()
  function included(){
    return held.concat(products.filter(p=>countedAccount(p,state.cards[p.id]))
      .map(p=>({id:p.id,label:p.issuer+' · '+p.name})))
  }
  function assess(){
    return assessWindow([...included().map(({id})=>state.months[id]),...state.extra.map(row=>row.month)],ym())
  }
  const icon = (name)=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${({
    arrow:'M4 12h15m-6-6 6 6-6 6',
    star:'m12 3 2.85 5.8 6.4.93-4.63 4.51 1.09 6.37L12 17.6l-5.71 3.01 1.09-6.37-4.63-4.51 6.4-.93Z',
    plus:'M5 12h14M12 5v14',edit:'m15 6 3 3M4 20l4-1L20 7l-3-3L5 16Z',
    compare:'M5 7h15l-4-4m3 14H4l4 4',check:'M4 12l5 5L20 6'
  })[name]}"/></svg>`
  const artFailures=new Set()
  function art(p, lazy=true){
    if(p.art&&!artFailures.has(p.id)){
      if(['fidelity-cma','hsbc-us-premier-checking','wells-everyday','venmo-debit','cash-app-card'].includes(p.id)){
        return `<span class="product-art crop crop-${p.id}" aria-hidden="true"><img data-art="${p.id}" src="${esc(p.art)}" alt="" ${lazy?'loading="lazy"':''} decoding="async"></span>`
      }
      return `<img class="product-art" data-art="${p.id}" alt="" src="${esc(p.art)}" ${lazy?'loading="lazy"':''} decoding="async">`
    }
    const tone=({'chase-premier-plus-checking':215,'chase-private-client-checking':224,'schwab-investor':199,'sofi-checking':179,'capital-one-360':219,'citi-access':204,'citi-regular':227,'bofa-advantage-plus':350,'pnc-virtual-wallet':24})[p.id]||212
    return `<span class="product-art illustration art-${p.id}" aria-hidden="true" style="--h:${tone}"><b>${esc(p.issuer)}</b><i></i><small>${p.kind==='debit'?'DEBIT':'CREDIT'}</small></span>`
  }
  // A missing or unreadable local file should leave a usable card in every view.
  for(const surface of [root,modal])surface.addEventListener('error',event=>{
    const img=event.target
    const p=byId.get(img.dataset?.art)
    if(!p)return
    artFailures.add(p.id)
    const frame=img.closest('.product-art')
    if(frame)frame.outerHTML=art(p)
    if(surface===modal&&$('artDisclaimer'))$('artDisclaimer').hidden=false
  },true)
  function gauge(a){
    const ring = Array.from({length:5},(_,i)=>`<circle class="${i<a.n?'used':a.unknown?'pending':''}" cx="55" cy="55" r="47" pathLength="100" stroke-dasharray="16.8 83.2" transform="rotate(${i*72-84} 55 55)"/>`).join('')
    return `<span class="gauge"><svg viewBox="0 0 110 110" aria-hidden="true">${ring}</svg>
      <span>${a.unknown&&!a.n?'<small>待补</small>':a.n+(a.unknown?'+':'')+'<small>/24</small>'}</span></span>`
  }
  const monthLabel=v=>v.slice(0,4)+' 年 '+Number(v.slice(5))+' 月'
  function highlights(){
    lastMonth=ym()
    const a=assess()
    const q=summarizeQueue(products,state.cards,lastMonth)
    const stale=kind=>q.queue.some(p=>(p.kind==='debit')===(kind==='debit')&&statusFor(p))
    const chase=q.queue.filter(p=>p.issuer==='Chase'&&p.kind!=='debit').length
    $('planSummary').textContent=monthLabel(lastMonth)+' · '+zoneName(config.us)+'时间'
    const timing=q.overdue?q.overdue+' 项待调整':q.next?monthLabel(q.next):q.queue.length?'待安排':'暂无计划'
    const hint=q.overdue?'计划月份已过':q.unscheduled?q.unscheduled+' 项未定月份':q.next?'查看或调整月份':'查看申请排期'
    $('planHighlights').innerHTML=`
      <button class="plan-meter" data-plan="records" aria-haspopup="dialog">
        ${gauge(a)}<span><small>Chase 5/24 · 估算</small><b>${a.headline}</b><span>${a.note} ${icon('arrow')}</span></span>
      </button>
      <div class="plan-budget" role="group" aria-label="准备办的卡片，按标准费用估算">
        <div><small>计划年费</small><b>${stale('credit')?'待复核':q.credit?fmt(q.annual):'—'}</b><span>${q.credit?q.credit+' 张'+(chase?' · Chase '+chase:'信用卡'):'未选信用卡'}</span></div>
        <div><small>计划月费</small><b>${stale('debit')?'待复核':q.debit?fmt(q.monthly):'—'}</b><span>${q.debit?q.debit+' 项 · 减免前':'未选借记卡'}</span></div>
        <button data-plan="schedule" aria-haspopup="dialog">
          <small>申请排期 ${icon('arrow')}</small><b>${timing}</b><span>${hint}</span>
        </button>
      </div>`
  }
  const tabs=[['mine','准备办'],['all','全部卡'],['progress','申请记录']]
  const kinds=[['','全部类型'],['credit','个人信用卡'],['debit','借记卡'],['business','商务卡']]
  const filters=[$('planIssuer'),$('planCategory'),$('planCost'),$('planStatus')]
  const search=$('planSearch'), order=$('planOrder')
  function options(input,prop,title) {
    input.add(new Option(title,''))
    const values=[...new Set(products.map(p=>p[prop]))].sort((a,b)=>a.localeCompare(b,'zh-CN'))
    for(const value of values)input.add(new Option(value,value))
  }
  options($('planIssuer'),'issuer','全部机构')
  options($('planCategory'),'category','全部场景')
  function setScope(next){
    scope=next
    const status=$('planStatus')
    status.replaceChildren(new Option('全部进度',''))
    status.hidden=scope==='mine'
    for(const [value,text] of Object.entries({...labels,none:'未加入'})){
      if(scope==='all'||!['wish','none'].includes(value))status.add(new Option(text,value))
    }
  }
  const refinements=[...filters,order]
  kind=viewPrefs.pick('plan.kind',kinds.map(k=>k[0]),kind)
  setScope(viewPrefs.pick('plan.scope',tabs.map(t=>t[0]),scope))
  for(const field of refinements)viewPrefs.restore('plan.'+field.id,field)
  if(viewPrefs.flag('plan.expanded')){
    $('planFilters').hidden=false
    $('planMore').setAttribute('aria-expanded','true')
  }
  function rememberSelection(){
    viewPrefs.save('plan.scope',scope)
    viewPrefs.save('plan.kind',kind)
    for(const field of refinements)viewPrefs.save('plan.'+field.id,field.value)
  }
  function resetFilters(){
    search.value=order.value=kind=''
    for(const input of filters)input.value=''
    rememberSelection()
  }
  function toggleFilters(){
    const panel=$('planFilters')
    panel.hidden=!panel.hidden
    $('planMore').setAttribute('aria-expanded',!panel.hidden)
    viewPrefs.save('plan.expanded',!panel.hidden)
  }
  function schedule(){
    const pending=products.filter(p=>['wish','applied'].includes(state.cards[p.id]?.status))
    const current=ym(), a=assess()
    openModal('schedule',`<h2 id="planHeading">申请排期</h2>
      <p>按${esc(zoneName(config.us))}时间安排。年费和月费只统计「准备办」，未扣除抵扣或减免。</p>
      ${pending.length?`<form id="planSchedule">
        ${pending.map(p=>`<label class="report-row" data-key="${p.id}"><span>${esc(p.name)}
          <small>${esc(p.issuer)} · ${labels[state.cards[p.id].status]} · ${price(p)}</small></span>
          <input type="month" placeholder="YYYY-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" min="1900-01" value="${esc(state.cards[p.id].target)}"></label>`).join('')}
        <div id="planPreview" role="status"></div>
        <button class="primary" type="submit">保存排期</button></form>`:'<p>在全部卡中加入准备办的卡，就可以安排申请月份。</p>'}`)
    if(!pending.length)return
    const form=$('planSchedule')
    const draft={...state.cards}
    const preview=()=>{
      for(const row of form.querySelectorAll('[data-key]')){
        const id=row.dataset.key
        const target=row.querySelector('input').value
        draft[id]={...draft[id],target}
        row.classList.toggle('past',isMonth(target)&&target<current)
      }
      const rows=projectWindow(pending,draft,current,a)
      $('planPreview').innerHTML=`<h3>5/24 试算</h3>${rows.map(r=>`<div class="forecast-row">
        <b>${r.month}</b><span>${r.batch.map(p=>esc(p.name)).join('、')}</span><strong class="${r.caution?'loss':''}">${r.label}${r.caution?' · '+r.caution:''}</strong></div>`).join('')}
        <small>${rows.length?'按准备办和已提交的个人信用卡当月全部获批估算，实际记录以开户月为准。':'填入本月或未来月份后，预览对应的 5/24 变化。'}${a.unknown?'还有 '+a.unknown+' 个开户月待补。':''}</small>`
    }
    preview()
    form.oninput=preview
    form.onsubmit=e=>{
      e.preventDefault()
      preview()
      bookStore.change(()=>{
        if(!persist({...state,cards:draft}))return
        close()
        refresh()
      },form,saveError)
    }
  }
  function saveCard(id,patch,opened){
    const cards={...state.cards,[id]:{...state.cards[id],...patch}}
    const months=opened===undefined?state.months:{...state.months,[id]:opened}
    return persist({...state,cards,months},id)
  }
  function makeCard(p){
    const saved=state.cards[p.id]||{}, wish=saved.status==='wish'
    const inCompare=compare.has(p.id)
    const alias=({csr:'CSR',csp:'CSP',cff:'CFF',cfu:'CFU',boundless:'BL'})[p.id]
    const kind=p.kind==='credit'?p.category:p.kind==='debit'?'借记卡':'商务卡'
    const month=saved.status==='opened'?state.months[p.id]:saved.target
    const late=wish&&isMonth(month)&&month<lastMonth
    const editLabel=walletDebits[p.id]?'卡包已持有':wish&&scope==='mine'?'编辑计划':labels[saved.status]
    return `<div class="product" data-id="${p.id}">
      <button class="product-open" data-plan="detail" aria-haspopup="dialog">
        <span class="product-top"><span class="product-image">${art(p)}</span>
          <span class="product-text"><small>${esc(p.issuer)} · ${esc(kind)}${alias?' · '+alias:''}</small>
          <strong>${esc(p.name)}</strong><span class="price${!statusFor(p)&&p.fee===0?' no-fee':''}">${price(p)}</span></span>
        </span>
        <span class="tagline">${statusFor(p)?'资料'+statusFor(p)+' · 请打开官网查看最新权益':esc(p.pitch)}</span>
        ${saved.note?`<span class="plan-note">备注 · ${esc(saved.note)}</span>`:''}
      </button>
      <div class="product-bottom">
        ${saved.status?`<button class="pick${late?' late':''}" data-plan="detail" aria-haspopup="dialog" aria-label="编辑 ${esc(p.name)} 申请进度">${icon('edit')}${isMonth(month)&&wish?esc(month)+(late?' 待调整':''):editLabel}</button>`:
          `<button class="pick" data-plan="mark" aria-label="加入计划 · ${esc(p.name)}">${icon('plus')}加入计划</button>`}
        ${wish?`<button class="pin" data-plan="pin" aria-pressed="${Boolean(saved.pinned)}" aria-label="优先办理 ${esc(p.name)}" title="在准备办中优先显示">${icon('star')}${saved.pinned?'已优先':'优先'}</button>`:''}
        <button class="versus" data-plan="select" aria-label="对比 ${esc(p.name)}" aria-pressed="${inCompare}" ${compare.size>=3&&!inCompare?'disabled':''}>${icon(inCompare?'check':'compare')}${inCompare?'已选':'对比'}</button>
      </div></div>`
  }
  $('planTabs').innerHTML=tabs.map(([id,title])=>`<button data-plan="scope" data-id="${id}">${title} <span></span></button>`).join('')
  $('planKinds').innerHTML=kinds.map(([id,title])=>`<button data-plan="kind" data-id="${id}">${title}</button>`).join('')
  function renderProducts(){
    const [issuer,category,cost,status]=filters.map(f=>f.value)
    const {rows,counts,inCatalog}=catalog.query(state.cards,{scope,kind,issuer,category,cost,status,search:search.value,order:order.value})
    for(const btn of $('planTabs').children){
      const id=btn.dataset.id
      btn.setAttribute('aria-pressed',scope===id)
      btn.querySelector('span').textContent=counts[id]
    }
    for(const btn of $('planKinds').children)btn.setAttribute('aria-pressed',kind===btn.dataset.id)
    const more=filters.filter(f=>f.value).length
    $('planMore').querySelector('span').textContent=more?' · '+more:''
    $('planCount').textContent=rows.length+' 项'
    $('planReset').hidden=!(more||search.value||kind||order.value)
    let empty='没有符合条件的卡片。<button data-plan="reset">清除筛选</button>'
    if(scope!=='all'&&inCatalog){
      const message=counts[scope]?'当前范围没有匹配项。':scope==='mine'?'还没有准备办的卡。':'还没有申请记录。'
      empty=message+'<button data-plan="browse">查看全部卡中的 '+inCatalog+' 项</button>'
    }
    $('planList').innerHTML=rows.length?rows.map(makeCard).join(''):'<div class="plan-empty">'+empty+'</div>'
    updateTray()
  }
  function updateTray(){
    const tray=$('compareBar')
    tray.hidden=!compare.size
    tray.innerHTML=`<span>已选 ${compare.size} / 3</span><span class="tray-images">${[...compare].map(id=>`<button data-plan="select" data-id="${id}" title="移除 ${esc(byId.get(id).name)}" aria-label="移除 ${esc(byId.get(id).name)}">${art(byId.get(id),false)}</button>`).join('')}</span>
      <button data-plan="clear">清空</button><button class="primary" data-plan="compare" ${compare.size<2?'disabled':''}>${compare.size<2?'再选一张':'开始对比'}</button>`
    root.classList.toggle('has-tray',compare.size>0)
  }
  function syncSelections(){
    root.querySelectorAll('.product').forEach(el=>{
      const id=el.dataset.id
      const button=el.querySelector('.versus')
      const selected=compare.has(id)
      button.setAttribute('aria-pressed',selected)
      button.innerHTML=icon(selected?'check':'compare')+(selected?'已选':'对比')
      button.disabled=compare.size>=3&&!selected
    })
    updateTray()
  }
  function sources(p) {
    const entries=new Map(Object.entries(p.sources||{}).map(([label,url])=>[url,label]))
    entries.delete(p.url)
    return [[p.url,'官网详情'],...entries].map(([url,title])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)} ↗</a>`).join('')
  }
  const guide=p=>p.kind==='debit'?'不计入 5/24':p.kind==='business'?'按个人信报判断 5/24':'开立后通常计入 5/24'
  const checked=p=>(config.demo&&!p.checked?'演示样例':'核对日期 '+esc(p.checked||catalogDate))+(statusFor(p)?' · '+statusFor(p)+'，以官网为准':'')
  function openModal(type,html){
    modal.dataset.mode=type
    content.innerHTML=html
    if (!modal.open) {
      lastButton=document.activeElement
      modal.showModal()
    }
    modal.scrollTop=0
    $('planClose').focus({preventScroll:true})
  }
  function close(){
    if (!modal.open) return
    modal.close()
    if(reloadAfterClose)syncPlan()
    if(lastButton?.isConnected) lastButton.focus({preventScroll:true})
  }
  const benefits=p=>'<ul>'+p.benefits.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'
  const heading=p=>p.kind!=='debit'?'消费回报':p.category==='返现'?'返现与门槛':'开户与月费'
  function detail(id){
    const p=byId.get(id), s=state.cards[id]||{}
    const selections=Object.entries({'':s.status?'移出计划':'未加入',...labels}).map(([value,text])=>`<option value="${value}" ${(s.status||'')===value?'selected':''}>${text}</option>`).join('')
    const body=`<div class="detail-title"><div>${art(p,false)}</div>
      <div><small>${esc(p.issuer)} · ${types[p.kind]}</small><h2 id="planHeading">${esc(p.name)}</h2><b>${price(p)}</b><span class="plan-impact">${guide(p)}</span></div></div>
      <form id="planForm">
        <div class="fields">
          <label>申请进度<select name="status">${selections}</select></label>
          <label id="targetField">计划申请月<input type="month" name="target" placeholder="YYYY-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" value="${esc(s.target)}"></label>
          <label id="openedField">账户开立月<input type="month" name="opened" placeholder="YYYY-MM" min="1900-01" max="${ym()}" value="${esc(state.months[id])}"></label>
        </div>
        <label id="reportField"><input type="checkbox" name="reports" ${s.reports?'checked':''}> 已上报个人信用报告，计入 5/24</label>
        <div class="memo-line"><input name="note" maxlength="500" autocomplete="off" value="${esc(s.note)}" placeholder="添加申请备注" aria-label="申请备注"><button class="primary" type="submit">保存</button></div>
        <small id="saveHint"></small>
      </form>
      <div class="intro">${statusFor(p)?'<p class="loss">以下为上次记录，费用和适用条件需要重新核实。</p>':''}<h3>${heading(p)}</h3><p>${esc(p.earn)}</p>
      <h3>申请前核对</h3><p>${esc(p.watch)}</p>
      <h3>${p.kind==='debit'?'用卡与费用':'主要权益'}</h3>${benefits(p)}
      <details class="plan-fit"><summary>适用场景</summary><p>${esc(p.fit)}</p></details>
      <div class="plan-links">${sources(p)}</div>
      <small>${checked(p)}<span id="artDisclaimer" ${p.art&&!artFailures.has(p.id)?'hidden':''}> · 示意卡面</span></small></div>`
    openModal('detail',body)
    const form=$('planForm')
    const fields=form.elements
    const linked=!!walletDebits[id]
    fields.status.disabled=linked
    const update=()=>{
      const status=fields.status.value
      const isOpened=status==='opened'
      form.querySelector('.primary').textContent=!s.status&&status==='wish'?'加入计划':!status&&s.status?'移出计划':'保存'
      const showTarget=['wish','later','applied'].includes(status)
      $('targetField').hidden=!showTarget
      fields.target.disabled=!showTarget
      $('openedField').hidden=!isOpened
      fields.opened.disabled=linked||!isOpened
      $('reportField').hidden=!isOpened||p.kind!=='business'
      const hint=$('saveHint')
      hint.textContent=linked?'开卡状态和月份来自卡包。借记卡不计入 5/24。':
        s.status==='opened'&&!isOpened&&countedAccount(p,s)?
        '更改状态会移除这条 5/24 记录。已销卡也需要计数，请保留已获批。':
        isOpened?'只更新开卡记录，卡包和还款提醒需另行添加。':
        !status?(s.status?'将保留备注和原有月份。':'可单独保存备注。选择「准备办」后可安排月份。'):''
      hint.hidden=!hint.textContent
    }
    fields.status.onchange=update
    update()
    form.onsubmit=event=>{
      event.preventDefault()
      const status=fields.status.value
      if(status==='opened' && fields.opened.value && !valid(fields.opened.value)){
        fields.opened.setCustomValidity('请输入有效开户月份，不能晚于本月')
        fields.opened.oninput=()=>fields.opened.setCustomValidity('')
        fields.opened.reportValidity()
        return
      }
      const patch={status,note:fields.note.value.trim(),target:fields.target.value,reports:fields.reports.checked}
      if(status!=='wish')patch.pinned=false
      const opened=status==='opened'?fields.opened.value:undefined
      bookStore.change(()=>{
        if(!saveCard(id,patch,opened))return
        close()
        refresh()
      },form,saveError)
    }
  }
  function comparison(ids){
    const rows=ids.map(id=>byId.get(id))
    const {spread}=rows.some(statusFor)?{spread:0}:catalog.costRange(rows)
    const monthly=rows.some(p=>p.kind==='debit'&&p.fee)
    const notice=rows.some(statusFor)?'部分条款需要复核，金额请以官网为准。':spread?`每年固定费用相差${rows.length===3?'最多':''} ${fmt(spread)}。${monthly?'月费按 12 个月计算，':''}未扣除减免和抵扣。`:''
    const section=(heading,cell)=>`<div class="compare-label">${heading}</div><div class="compare-row">${rows.map(p=>`<div>${cell(p)}</div>`).join('')}</div>`
    openModal('compare',`<h2 id="planHeading">卡片对比</h2>${notice?'<p class="compare-note">'+notice+'</p>':''}
      <div class="comparison" tabindex="0" role="region" aria-label="卡片对比明细" style="--num:${rows.length}">
      <div class="compare-inner">
      <div class="compare-row compare-titles">${rows.map(p=>`<div>${art(p,false)}<small>${esc(p.issuer)} · ${types[p.kind]}</small><strong>${esc(p.name)}</strong><b>${price(p)}</b></div>`).join('')}</div>
      ${monthly?section('标准费用折合每年',p=>statusFor(p)?'待复核':fmt(catalog.annual(p))):''}
      ${section('主要区别',p=>esc(p.pitch))}
      ${section('5/24 估算',guide)}
      ${section('消费回报与开户条件',p=>esc(p.earn))}
      ${section('申请与迎新限制',p=>esc(p.watch))}
      ${section('权益与费用',benefits)}
      ${section('核对来源',p=>'<div class="plan-links">'+sources(p)+'</div><small>'+checked(p)+'</small>')}
      </div></div>`)
  }
  function backup(){
    openModal('backup',`<h2 id="planHeading">备份与恢复</h2>
      <p>备份包含本机的开卡进度、优先顺序、申请月份、备注与 5/24 记录。文件含私人信息，请妥善保管。</p>
      <div class="plan-file"><button class="primary" id="planExport">下载备份</button>
        <button id="planImport">从文件恢复</button><input type="file" id="planFile" hidden accept=".json"></div>
      <div id="planReview" role="status"></div>`)
    const input=$('planFile'),review=$('planReview')
    $('planExport').onclick=()=>{
      const date=today(config.us)
      const data=plannerBackup(state,config.demo,date)
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}))
      link.download='folio-plan-'+(config.demo?'demo-':'')+date+'.json'
      content.append(link)
      link.click()
      link.remove()
      setTimeout(()=>URL.revokeObjectURL(link.href),5000)
    }
    $('planImport').onclick=()=>{review.replaceChildren();input.click()}
    input.onchange=async()=>{
      const file=input.files[0]
      if(!file)return
      input.value=''
      try{
        if(file.size>2*1024*1024)throw Error('文件超过 2 MB，请检查是否选择了开卡计划备份。')
        const draft=withWallet(readPlannerBackup(await file.text(),config.demo,labels))
        const {counts}=catalog.query(draft.cards)
        const missing=Object.keys(draft.cards).filter(id=>!byId.has(id)).length
        review.innerHTML=`<p>备份中有 ${counts.mine} 项准备办、${counts.progress} 项申请记录。${missing?'另有 '+missing+' 项不在当前卡库中，将保留这些记录。':''}</p>
          <p>恢复会替换当前浏览器的开卡计划，建议先下载现有备份。账本和卡包不受影响。</p>
          <button class="primary">确认替换开卡计划</button>`
        review.querySelector('button').onclick=()=>bookStore.change(()=>{
          if(!persist(draft))return
          resetFilters()
          setScope(counts.mine?'mine':'all')
          close()
          refresh()
        },review,saveError)
      }catch(error){review.textContent=error.message}
    }
  }
  function records(){
    const a=assess()
    const months=(v)=>`<input type="month" aria-label="账户开立月" placeholder="YYYY-MM" value="${esc(v)}" min="1900-01" max="${ym()}">`
    function fixed({id,label}){
      const date=state.months[id]
      return `<label class="report-row" data-key="${id}"><span>${esc(label)}<small>${!valid(date)?'未录入':agesOut(date)<=ym()?'已移出估算窗口':agesOut(date)+' 预计移出'}</small></span>${months(date)}</label>`
    }
    function extra(row){
      return `<div class="report-row extra-row"><input type="text" aria-label="其他信用卡名称" placeholder="银行或卡名" value="${esc(row.label)}" maxlength="80" required>${months(row.month)}<button type="button" aria-label="移除这条记录" data-remove>×</button></div>`
    }
    openModal('records',`<h2 id="planHeading">开卡记录</h2>
      <div class="report-summary">${gauge(a)}<span><b>${a.headline}</b><p>${a.note}</p></span></div>
      <p>按美国个人信用报告上的<strong>开户月</strong>填写，包含已销卡。待办、被拒申请和借记卡不计入。空白日期不会被当成零张。</p>
      <form id="recordForm">${included().map(fixed).join('')}
        <div id="extraRows">${state.extra.map(extra).join('')}</div>
        <button type="button" id="addExtra">＋ 添加其他信用卡</button>
        <button class="primary" type="submit">保存并更新</button>
      </form>
      <details class="plan-fit"><summary>5/24 怎么算</summary>
        <p>按常见审批经验，过去 24 个月内新开并上报至少 5 张信用卡，申请多数 Chase 卡时可能受限。</p>
        <p>这里按开户满两年后的下月 1 日移出。例如 2025 年 4 月开户，按 2027 年 5 月 1 日移出。</p>
        <p>附属卡和上报个人信用报告的商务卡也可能被计入。只在这里补录尚未列出的记录，避免重复。日期按${zoneName(config.us)}时间更新，结果仅供规划，最终以信用报告和银行审批为准。</p>
        <div class="plan-links"><a href="https://thepointsguy.com/credit-cards/ultimate-guide-chase-5-24-rule/" target="_blank" rel="noopener noreferrer">The Points Guy · 估算口径 ↗</a><a href="https://www.nerdwallet.com/travel/learn/chase-5-24-rule-explained" target="_blank" rel="noopener noreferrer">NerdWallet · 规则说明 ↗</a></div>
      </details>`)
    $('addExtra').onclick=()=>{
      $('extraRows').insertAdjacentHTML('beforeend',extra({}))
      $('extraRows').lastElementChild.firstElementChild.focus()
    }
    $('extraRows').onclick=e=>{if(e.target.matches('[data-remove]'))e.target.parentElement.remove()}
    $('recordForm').onsubmit=e=>{
      e.preventDefault()
      const rows=[...content.querySelectorAll('.report-row')]
      for (const row of rows){
        const field=row.querySelector('[type=month]')
        field.setCustomValidity(field.value&&!valid(field.value)?'请输入有效开户月份，不能晚于本月':'')
        field.oninput=()=>field.setCustomValidity('')
        if(!field.reportValidity())return
      }
      const next={...state,months:{...state.months},extra:[]}
      for(const row of rows){
        const month=row.querySelector('[type=month]').value
        if(row.dataset.key)next.months[row.dataset.key]=month
        else next.extra.push({label:row.querySelector('[type=text]').value.trim(),month})
      }
      bookStore.change(()=>{
        if(!persist(next))return
        close()
        refresh()
      },$('recordForm'),saveError)
    }
  }
  const refresh=()=>{highlights();renderProducts()}
  root.addEventListener('click',e=>{
    const button=e.target.closest('[data-plan]')
    if(!button || button.disabled) return
    const id=button.closest('[data-id]')?.dataset.id
    switch(button.dataset.plan){
      case 'records':records();break
      case 'backup':backup();break
      case 'detail':detail(id);break
      case 'scope':
      case 'kind':
        if(button.dataset.plan==='scope')setScope(id)
        else kind=id
        rememberSelection()
        renderProducts()
        reveal(root.querySelectorAll('.product'),30,8)
        break
      case 'mark':
      case 'pin':{
        const pin=button.dataset.plan==='pin'
        const patch=pin?{pinned:!state.cards[id].pinned}:{status:'wish'}
        bookStore.change(()=>{
          if(!saveCard(id,patch))return
          refresh()
          const next=root.querySelector('.product[data-id="'+id+'"] '+(pin?'.pin':'.pick'))
          if(next){
            next.focus({preventScroll:true})
            if(pin&&scope==='mine')next.scrollIntoView({block:'nearest'})
          }
        },button,saveError)
        break
      }
      case 'select':
        if(compare.has(id))compare.delete(id)
        else if(compare.size<3)compare.add(id)
        syncSelections()
        break
      case 'compare':comparison([...compare]);break
      case 'schedule':schedule();break
      case 'clear':compare.clear();syncSelections();break
      case 'browse':setScope('all');rememberSelection();renderProducts();break
      case 'reset':resetFilters();renderProducts();break
    }
  })
  $('planClose').onclick=close
  modal.onclick=e=>{if(e.target===modal && (e.clientX<modal.getBoundingClientRect().left||e.clientX>modal.getBoundingClientRect().right||e.clientY<modal.getBoundingClientRect().top||e.clientY>modal.getBoundingClientRect().bottom))close()}
  modal.oncancel=e=>{e.preventDefault();close()}
  $('planMore').onclick=toggleFilters
  for(const filter of refinements)filter.onchange=()=>{rememberSelection();renderProducts()}
  search.oninput=renderProducts
  $('planReset').onclick=()=>{resetFilters();renderProducts()}
  function show(){
    refresh()
    reveal(root.querySelectorAll('#planHighlights button,.product'),30,12)
  }
  bookStore.watch(e=>{if(e.key===key||!e.key)syncPlan()})
  function updateMonth(){
    if(!root.hidden && !modal.open && lastMonth!==ym())refresh()
  }
  window.addEventListener('focus',updateMonth)
  setInterval(updateMonth,60000)
  function counts(){
    const count=status=>products.filter(p=>state.cards[p.id]?.status===status).length
    return {wish:count('wish'),applied:count('applied')}
  }
  return {close,show,counts}
})()
