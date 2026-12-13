const planView = (() => {
  const {products, priority, held} = /*catalog*/null
  const byId = new Map(products.map(item=>[item.id,item]))
  const root = document.getElementById('plan')
  const modal = document.getElementById('planDialog')
  const content = document.getElementById('planBody')
  const $ = id => document.getElementById(id)
  const key = 'finance-us-plan-v1'
  const labels = {wish:'待申请',applied:'已提交',opened:'已获批',later:'暂缓',declined:'未获批'}
  const types = {credit:'个人信用卡',debit:'借记账户',business:'商务信用卡'}
  const esc = value=>String(value??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
  const fmt = n=>'$'+n.toLocaleString('en-US')
  const price = row=>fmt(row.fee)+(row.kind==='debit'?' / 月':' / 年')
  const compact = text=>text.toLowerCase().replace(/[\s·™®./-]/g,'')
  const issuerAliases = {'Chase':'大通 摩根大通','Bank of America':'BOA BofA 美国银行','Amex':'American Express 美国运通','Citi':'花旗','U.S. Bank':'USB US Bank','Wells Fargo':'富国银行','Capital One':'C1 第一资本'}
  const nameIndex = new Map(products.map(p=>[p.id,compact([p.issuer,p.name,p.id,p.alias,issuerAliases[p.issuer]].join(' '))]))
  const textIndex = new Map(products.map(p=>[p.id,compact([p.id,p.name,p.issuer,issuerAliases[p.issuer],p.alias,p.kind,types[p.kind],p.kind==='debit'?'借记卡 储蓄卡':'信用卡',p.category,p.pitch,p.earn,p.fit,p.watch,...p.benefits].join(' '))]))
  const codes = {csr:'csr',csp:'csp',cff:'cff',cfu:'cfu',bl:'boundless',cic:'cic',ciu:'ciu',cip:'cip',csrb:'csrb',bcp:'bcp',bce:'bce'}
  const compare = new Set()
  let scope='all', lastMonth='', lastButton
  const defaultState = ()=>({cards:Object.fromEntries(priority.map(id=>[id,{status:'wish'}])),months:{},extra:[]})
  function loadPlan(){
    try {
      const parsed = JSON.parse(bookStore.getItem(key))
      if (!parsed) return defaultState()
      if (parsed.cards && parsed.months && Array.isArray(parsed.extra)) return parsed
    } catch {}
    $('planWarning').hidden=false
    return defaultState()
  }
  let state = loadPlan()
  function persist(){
    try {
      bookStore.setItem(key,JSON.stringify(state))
      $('planWarning').hidden=true
    } catch { $('planWarning').hidden=false }
  }
  const ym = ()=>today(config.us).slice(0,7)
  const catalogDate=config.demo?'虚构样例':config.planDate||'日期待核对'
  if($('planCheckDate'))$('planCheckDate').textContent=config.demo?'个人记录为虚构样例。':'产品核对日期见各卡详情。'
  const valid = v=>/^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v>='1900-01' && v<=ym()
  function agesOut(v){
    // Use the month after the second anniversary to keep the estimate conservative.
    const [y,m] = v.split('-').map(Number)
    return String(y+2+(m===12?1:0))+'-'+String(m%12+1).padStart(2,'0')
  }
  function included(){
    return held.concat(products.filter(p=>{
      const s=state.cards[p.id]
      return s?.status==='opened' && (p.kind==='credit'||(p.kind==='business'&&s.reports))
    }).map(p=>({id:p.id,label:p.issuer+' · '+p.name})))
  }
  function assess(){
    const rows = included().map(({id,label})=>({label,month:state.months[id]})).concat(state.extra)
    const unknown=rows.filter(row=>!valid(row.month)).length
    const active=rows.filter(row=>valid(row.month)).map(row=>agesOut(row.month)).filter(end=>end>ym()).sort()
    const n=active.length
    const left=Math.max(0,5-n)
    let headline=unknown?'有 '+unknown+' 个开户月待补':n>=5?'已达到 5/24 参考线':'距 5/24 还差 '+left+' 张'
    let note=unknown?'补全记录后估算可用名额':n>=5?'预计 '+active[n-5]+' 降到 5 张以下':n?'下次释放预计在 '+active[0]:'仅按已录入的开户记录估算'
    return {n,left,unknown,active,headline,note}
  }
  const icon = (name)=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${({
    arrow:'M4 12h15m-6-6 6 6-6 6',save:'M7 3h10a2 2 0 0 1 2 2v16l-7-4-7 4V5a2 2 0 0 1 2-2Z',
    compare:'M5 7h15l-4-4m3 14H4l4 4',check:'M4 12l5 5L20 6'
  })[name]}"/></svg>`
  function art(p, lazy=true){
    if(p.art){
      if(['fidelity-cma','hsbc-us-premier-checking','wells-everyday'].includes(p.id)){
        return `<span class="product-art crop crop-${p.id}" style="background-image:url('${p.art}')" aria-hidden="true"></span>`
      }
      return `<img class="product-art" alt="" src="${esc(p.art)}" ${lazy?'loading="lazy"':''} decoding="async">`
    }
    const tone=({'chase-premier-plus-checking':215,'chase-private-client-checking':224,'schwab-investor':199,'sofi-checking':179,'capital-one-360':219,'citi-access':204,'citi-regular':227,'bofa-advantage-plus':350,'pnc-virtual-wallet':24})[p.id]||212
    return `<span class="product-art illustration art-${p.id}" aria-hidden="true" style="--h:${tone}"><b>${esc(p.issuer)}</b><i></i><small>${p.kind==='debit'?'DEBIT':'CREDIT'}</small></span>`
  }
  function gauge(a){
    const ring = Array.from({length:5},(_,i)=>`<circle class="${i<a.n?'used':a.unknown?'pending':''}" cx="55" cy="55" r="47" pathLength="100" stroke-dasharray="16.8 83.2" transform="rotate(${i*72-84} 55 55)"/>`).join('')
    return `<span class="gauge"><svg viewBox="0 0 110 110" aria-hidden="true">${ring}</svg>
      <span>${a.unknown?(a.n?a.n+'+':'—'):a.n}<small>/24</small></span></span>`
  }
  function highlights(){
    lastMonth=ym()
    const a=assess()
    const pending=products.filter(p=>['wish','applied'].includes(state.cards[p.id]?.status))
    const chase=pending.filter(p=>p.issuer==='Chase').length
    $('planSummary').textContent='美国 · '+pending.length+' 项待办'+(chase?' · Chase '+chase+' 项':'')+' · '+zoneName(config.us)+'时间'
    const used=new Set()
    function pair(ids,caption,title,style){
      const preferred=ids.every(id=>byId.has(id)&&!used.has(id))
      const rows=preferred?ids.map(id=>byId.get(id)):products.filter(p=>!used.has(p.id)).slice(0,2)
      if(rows.length!==2)return ''
      rows.forEach(p=>used.add(p.id))
      if(!preferred){
        caption='产品对比'
        title=rows.map(p=>esc(p.name)).join(' 与 ')
      }
      return `<button class="plan-pair ${style}" data-plan="pair" data-id="${rows.map(p=>p.id).join(',')}">
        <span class="fan">${rows.slice().reverse().map(p=>art(p,false)).join('')}</span>
        <span><small>${caption}</small><b>${title}</b><span class="pair-go">查看对比 ${icon('arrow')}</span></span></button>`
    }
    $('planHighlights').innerHTML=`<button class="plan-meter" data-plan="records">
      ${gauge(a)}<span><small>Chase 5/24 · 估算</small><b>${a.headline}</b><span>${a.note}</span></span>${icon('arrow')}</button>
      ${pair(['csr','csp'],'Sapphire 系列','CSR 与 CSP','sapphire')}
      ${pair(['boundless','brilliant'],'万豪迎新限制','Boundless 与 Brilliant','marriott')}`
  }
  const tabs=[
    ['all','全部',()=>true],['mine','我的清单',p=>Boolean(state.cards[p.id]?.status)],
    ['chase','Chase',p=>p.issuer==='Chase'],['credit','个人信用卡',p=>p.kind==='credit'],
    ['debit','借记卡',p=>p.kind==='debit'],['business','商务卡',p=>p.kind==='business']
  ].filter(([id,,test])=>id==='all'||id==='mine'||products.some(test))
  const filters=[$('planIssuer'),$('planCategory'),$('planCost')]
  const search=$('planSearch')
  function options(index,prop,title) {
    filters[index].add(new Option(title,''))
    for(const value of new Set(products.map(p=>p[prop]))) filters[index].add(new Option(value,value))
  }
  options(0,'issuer','全部机构')
  options(1,'category','全部场景')
  function resetFilters(){
    search.value=''
    for(const input of filters) input.value=''
  }
  function forecast(){
    const panel=$('planForecast')
    panel.hidden=scope!=='mine'
    if(panel.hidden)return
    const a=assess()
    const pending=products.filter(p=>p.kind==='credit' && ['wish','applied'].includes(state.cards[p.id]?.status))
    const grouped=new Map()
    for(const card of pending){
      const target=state.cards[card.id].target
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(target)||target<ym())continue
      if(!grouped.has(target))grouped.set(target,[])
      grouped.get(target).push(card)
    }
    const ends=[...a.active]
    const rows=[...grouped.keys()].sort().map(month=>{
      const batch=grouped.get(month)
      const before=ends.filter(end=>end>month).length
      ends.push(...batch.map(()=>agesOut(month)))
      const after=before+batch.length
      const count=a.unknown?'待补开户月':before+'/24 → '+after+'/24'
      const caution=before>=5?'月初已到参考线':after>5?'同月顺序有影响':after===5?'达到参考线':''
      return '<div class="forecast-row"><b>'+month+'</b><span>'+batch.map(p=>esc(p.name)).join('、')+'</span><strong class="'+(caution?'loss':'')+'">'+count+(caution?' · '+caution:'')+'</strong></div>'
    })
    const chase=pending.filter(p=>p.issuer==='Chase').length
    const total=pending.reduce((sum,p)=>sum+p.fee,0)
    const intro=pending.length+' 张个人卡待办'+(chase?'，其中 Chase '+chase+' 张':'')+'。合计年费 '+fmt(total)+'，未扣除抵扣。'
    panel.innerHTML='<b>5/24 试算</b><span>'+intro+'</span>'+rows.join('')+'<p>'+
      (rows.length?'按计划当月全部获批估算，只含填了本月或未来月份的待办个人卡。实际 5/24 仍以开卡记录为准。':'在卡片详情里填写计划申请月，即可预览各月 5/24 变化。')+'</p>'
  }
  function makeCard(p){
    const saved=state.cards[p.id]||{}
    const marked=Boolean(saved.status)
    const inCompare=compare.has(p.id)
    const alias=({csr:'CSR',csp:'CSP',cff:'CFF',cfu:'CFU',boundless:'BL'})[p.id]
    return `<div class="product" data-id="${p.id}">
      <button class="product-open" data-plan="detail" aria-haspopup="dialog">
        <span class="product-top"><span class="product-image">${art(p)}</span>
          <span class="product-text"><small>${esc(p.issuer)} · ${p.kind==='business'?'商务':esc(p.category)}${alias?' · '+alias:''}</small>
          <strong>${esc(p.name)}</strong><span class="price${p.fee===0?' no-fee':''}">${price(p)}</span></span>
        </span>
        <span class="tagline">${esc(p.pitch)}</span>
      </button>
      <div class="product-bottom">
        <button class="pick" data-plan="mark" aria-pressed="${marked}" aria-label="${esc(p.name)} · ${marked?'管理申请进度':'加入待办'}">${icon('save')}${marked?labels[saved.status]:'加入待办'}${marked && saved.target && ['wish','later'].includes(saved.status)?' · '+esc(saved.target):''}</button>
        <button class="versus" data-plan="select" aria-pressed="${inCompare}" ${compare.size>=3&&!inCompare?'disabled':''}>${icon(inCompare?'check':'compare')}${inCompare?'已选':'对比'}</button>
        <button data-plan="detail" class="learn">详情 ${icon('arrow')}</button>
      </div></div>`
  }
  function renderProducts(){
    const tab=tabs.find(t=>t[0]===scope)
    for(const [id,title,test] of tabs){
      const btn=$('planTabs').querySelector('[data-id="'+id+'"]')
      btn.setAttribute('aria-pressed',scope===id)
      btn.querySelector('span').textContent=products.filter(test).length
    }
    const [issuer,category,cost]=filters.map(f=>f.value)
    const terms=search.value.trim().split(/\s+/).map(compact).filter(Boolean)
    const filtered=products.filter(p=>tab[2](p)&&(!issuer||p.issuer===issuer)&&(!category||p.category===category)&&
      (!cost || (cost==='free'?p.fee===0:cost==='monthly'?p.kind==='debit'&&p.fee>0:p.kind!=='debit'&&(cost==='low'?p.fee<=100:p.fee>100)))&&
      terms.every(t=>Object.hasOwn(codes,t)?codes[t]===p.id:textIndex.get(p.id).includes(t)))
    if(terms.length){
      // A competitor's name in eligibility terms should not outrank the requested card.
      const score=p=>terms.filter(t=>nameIndex.get(p.id).includes(t)).length
      filtered.sort((a,b)=>score(b)-score(a))
    }else if(scope==='mine'){
      const rank={wish:0,applied:1,later:2,opened:3,declined:4}
      filtered.sort((a,b)=>{
        const x=state.cards[a.id],y=state.cards[b.id]
        return rank[x.status]-rank[y.status]||(x.target||'z').localeCompare(y.target||'z')
      })
    }
    $('planCount').textContent='共 '+filtered.length+' 项'
    forecast()
    $('planReset').hidden=!(issuer||category||cost||terms.length)
    $('planList').innerHTML=filtered.length?filtered.map(makeCard).join(''):
      '<div class="plan-empty">没有匹配的卡片。<button data-plan="all">显示全部</button></div>'
    updateTray()
  }
  $('planTabs').innerHTML=tabs.map(([id,title])=>`<button data-plan="scope" data-id="${id}">${title} <span></span></button>`).join('')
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
    return Object.entries({'官网详情':p.url,...p.sources}).map(([title,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)} ↗</a>`).join('')
  }
  function guide(p){
    if (p.kind==='debit') return '借记账户不计入 5/24。开户赠金、免月费和免境外取现费各有独立条件。'
    if (p.kind==='business') return '仅适用于真实经营用途。Chase 审批通常仍看 5/24，获批后一般不计入。若显示在个人信用报告中，请勾选计入。'
    return (p.issuer==='Chase'?'Chase 通常参考 5/24。':'')+'获批开立的个人信用卡通常计入 5/24，申请未通过不计入。'
  }
  function openModal(type,html){
    modal.dataset.mode=type
    content.innerHTML=html
    if (!modal.open) {
      lastButton=document.activeElement
      modal.showModal()
      motion(modal,[{transform:'translateY(14px) scale(.98)',opacity:.25},{transform:'none',opacity:1}],260)
    }
    modal.scrollTop=0
    $('planClose').focus({preventScroll:true})
  }
  function close(){
    if (!modal.open) return
    modal.close()
    if(lastButton?.isConnected) lastButton.focus({preventScroll:true})
  }
  const benefits=p=>'<ul>'+p.benefits.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul>'
  const heading=(p)=>p.kind==='debit'?'开户与月费':'消费回报'
  function detail(id){
    const p=byId.get(id), s=state.cards[id]||{}
    const selections=Object.entries({'':'不在清单',...labels}).map(([value,text])=>`<option value="${value}" ${(s.status||'wish')===value?'selected':''}>${text}</option>`).join('')
    const body=`<div class="detail-title"><div>${art(p,false)}</div>
      <div><small>${esc(p.issuer)} · ${types[p.kind]}</small><h2 id="planHeading">${esc(p.name)}</h2><b>${p.kind==='debit'?'标准月费':'常规年费'} ${fmt(p.fee)}</b></div></div>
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
      <div class="intro"><h3>${heading(p)}</h3><p>${esc(p.earn)}</p>
      <h3>${p.kind==='debit'?'账户与用卡':'主要权益'}</h3>${benefits(p)}
      <h3>申请前核对</h3><p>${esc(p.watch)}</p><p>${guide(p)}</p>
      <h3>适合谁</h3><p>${esc(p.fit)}</p>
      <div class="plan-links">${sources(p)}</div>
      <small>${config.demo&&!p.checked?'演示数据仅供体验':'核对于 '+esc(p.checked||catalogDate)+' · 以申请页显示的个性化条款为准'}${p.art?'':' · 配图为账户示意'}</small></div>`
    openModal('detail',body)
    const form=$('planForm')
    const fields=form.elements
    const update=()=>{
      const status=fields.status.value
      const isOpened=status==='opened'
      form.querySelector('.primary').textContent=!s.status&&status==='wish'?'加入待办':'保存'
      $('targetField').hidden=isOpened
      fields.target.disabled=isOpened
      $('openedField').hidden=!isOpened
      fields.opened.disabled=!isOpened
      $('reportField').hidden=!isOpened||p.kind!=='business'
      $('saveHint').textContent=isOpened?'仅记录审批结果和开户月，不会自动添加持卡或还款提醒。':status?'只保存本地记录，不会提交申请。':s.status==='opened'?'移出清单会取消此处的 5/24 计数。已销户仍需计数，请保留获批状态。':'选择进度即可加入清单。'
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
      state.cards[id]={status,note:fields.note.value.trim(),target:fields.target.value,reports:fields.reports.checked}
      if(status==='opened')state.months[id]=fields.opened.value
      persist()
      close()
      refresh()
    }
  }
  function comparison(ids){
    const rows=ids.map(id=>byId.get(id))
    let notice=''
    if(ids.includes('brilliant') && ids.some(id=>['boundless','bold','bountiful'].includes(id))){
      notice='这两家银行的万豪卡有交叉迎新限制。近期获批另一张卡通常要查 90 天窗口，拿过另一张的迎新或升级优惠还要查 24 个月窗口。两项分别判断，不能只等 90 天。'
    }else if(ids.includes('csp')&&ids.includes('csr')){
      notice='CSR 常规年费比 CSP 高 $700。先按自己原本就会发生的旅行、酒店和用餐支出算能用掉多少抵扣，再衡量休息室和保障。两款的迎新资格需分别核对。'
    }
    const section=(heading,cell)=>`<div class="compare-label">${heading}</div><div class="compare-row">${rows.map(p=>`<div>${cell(p)}</div>`).join('')}</div>`
    openModal('compare',`<h2 id="planHeading">卡片对比</h2>${notice?'<p class="compare-note">'+notice+'</p>':''}
      <div class="comparison" tabindex="0" role="region" aria-label="卡片对比明细" style="--num:${rows.length}">
      <div class="compare-inner">
      <div class="compare-row compare-titles">${rows.map(p=>`<div>${art(p,false)}<small>${esc(p.issuer)}</small><strong>${esc(p.name)}</strong><b>${price(p)}</b></div>`).join('')}</div>
      ${section('适合谁',p=>esc(p.fit))}
      ${section('申请与迎新限制',p=>esc(p.watch))}
      ${section('消费回报与开户条件',p=>esc(p.earn))}
      ${section('主要权益',benefits)}
      ${section('5/24 影响',guide)}
      ${section('核对来源',p=>'<div class="plan-links">'+sources(p)+'</div>')}
      </div></div>`)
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
      <div class="intro"><h3>怎样安排 Chase 申请</h3>
        <p>按照常见审批经验，过去 24 个月在各家银行新开并上报 5 张或更多信用卡时，申请多数 Chase 卡可能受限。若有明确需求，先比较想办的 Chase 卡，再安排其他银行的个人卡。</p>
        <p>估算按开户满两年后的下月 1 日移出。例如 2025 年 4 月开户，按 2027 年 5 月 1 日移出。达到 5 张时，按第 5 笔最新开户记录计算何时回落至 5 张以下。</p>
        <p>附属卡和上报个人信用报告的商务卡也可能被计入。只在这里补录尚未列出的记录，避免重复。日期按${zoneName(config.us)}时间更新，结果仅供规划，最终以信用报告和银行审批为准。</p>
        <div class="plan-links"><a href="https://thepointsguy.com/credit-cards/ultimate-guide-chase-5-24-rule/" target="_blank" rel="noopener noreferrer">The Points Guy · 估算口径 ↗</a><a href="https://www.nerdwallet.com/travel/learn/chase-5-24-rule-explained" target="_blank" rel="noopener noreferrer">NerdWallet · 规则说明 ↗</a></div>
      </div>`)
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
      state.extra=[]
      for(const row of rows){
        const month=row.querySelector('[type=month]').value
        if(row.dataset.key)state.months[row.dataset.key]=month
        else state.extra.push({label:row.querySelector('[type=text]').value.trim(),month})
      }
      persist()
      close()
      refresh()
    }
  }
  const refresh=()=>{highlights();renderProducts()}
  root.addEventListener('click',e=>{
    const button=e.target.closest('[data-plan]')
    if(!button || button.disabled) return
    const id=button.closest('[data-id]')?.dataset.id
    switch(button.dataset.plan){
      case 'records':records();break
      case 'detail':detail(id);break
      case 'scope':
        scope=id
        resetFilters()
        renderProducts()
        reveal(root.querySelectorAll('.product'),30,8)
        break
      case 'mark':
        if(state.cards[id]?.status){detail(id);break}
        state.cards[id]={...state.cards[id],status:'wish'}
        persist()
        refresh()
        root.querySelector('[data-id="'+id+'"] .pick')?.focus({preventScroll:true})
        break
      case 'select':
        if(compare.has(id))compare.delete(id)
        else if(compare.size<3)compare.add(id)
        syncSelections()
        break
      case 'compare':comparison([...compare]);break
      case 'pair':comparison(id.split(','));break
      case 'clear':compare.clear();syncSelections();break
      case 'all':scope='all';resetFilters();renderProducts();break
    }
  })
  $('planClose').onclick=close
  modal.onclick=e=>{if(e.target===modal && (e.clientX<modal.getBoundingClientRect().left||e.clientX>modal.getBoundingClientRect().right||e.clientY<modal.getBoundingClientRect().top||e.clientY>modal.getBoundingClientRect().bottom))close()}
  modal.oncancel=e=>{e.preventDefault();close()}
  for(const filter of filters) filter.onchange=renderProducts
  search.oninput=renderProducts
  $('planReset').onclick=()=>{resetFilters();renderProducts()}
  function show(){
    refresh()
    reveal(root.querySelectorAll('#planHighlights button,.product'),30,12)
  }
  bookStore.watch(e=>{
    if((e.key===key||!e.key)&&!modal.open){
      state=loadPlan()
      if(!root.hidden)refresh()
    }
  })
  function updateMonth(){
    if(!root.hidden && !modal.open && lastMonth!==ym()){highlights();forecast()}
  }
  window.addEventListener('focus',updateMonth)
  setInterval(updateMonth,60000)
  return {close,show}
})()
