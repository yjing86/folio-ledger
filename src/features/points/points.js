const pointsView = (() => {
  const programs = /*pointdata*/null
  const prefix = 'finance-points-v1:'
  const el = id => document.getElementById(id)
  const modal = el('pointsDialog')
  const body = el('ptBody')
  const get = id => programs.find(p=>p.id===id)
  const esc = s => String(s).replace(/[&<>"']/g, x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
  const fmt = n => n == null ? '待补充' : n.toLocaleString('zh-CN',{maximumFractionDigits:2})
  const value = (p,n) => n == null ? '数量待查' : fmt(n)+' '+p.unit
  const stamp=config.demo?'演示数据':config.pointsDate||'待核对'
  el('pointsCheckDate').textContent=config.demo?'演示数据仅供体验。':config.pointsDate?'规则核对于 '+config.pointsDate+'。':''
  el('points').querySelector('[data-action="calc"]').disabled=!programs.length
  for(const p of programs){
    const zone=p.id==='skypass'?'Asia/Seoul':p.zone||config.book
    try {p.zone=registerZone(zone)} catch {p.zone=config.book}
  }
  const localDay=p=>today(p.zone)
  const policyOld=p=>{
    const reviewed=p.checked||stamp,day=today(config.book)
    return (!config.demo||p.checked)&&(!dateOK(reviewed)||reviewed>day)||!!p.validThrough&&(!dateOK(p.validThrough)||p.validThrough<localDay(p))
  }
  const iso = date => date.toISOString().slice(0,10)
  const dateOK = d => typeof d==='string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(d) && isFinite(Date.parse(d)) && iso(new Date(d))===d
  // Clamp to the target month before moving the day, including leap years.
  function shift(date,months,monthEnd=false) {
    const [y,m,d] = date.split('-').map(Number)
    const end = new Date(Date.UTC(y,m+months,0))
    if(!monthEnd) end.setUTCDate(Math.min(d,end.getUTCDate()))
    return iso(end)
  }
  const before = date=>shift(date,-3)
  const estimates={
    eastern:['普通积分最近有效增减日',d=>shift(d,36,true)],
    fortune:['消费积分最近有效累积或兑换日',d=>shift(d,24)],
    hworld:['本批积分产生日期',d=>shift(d,24)],
    marriott:['最近一次合格活动日期',d=>shift(d,24)],
    skypass:['本批飞行登机日期（2008 年 7 月起）',d=>shift(d,120).slice(0,4)+'-12-31']
  }
  const lastUse = (p,date) => p.id==='panda' ? iso(new Date(Date.parse(date)-86400000)) : date
  const days = b => Math.round((Date.parse(b.last)-Date.parse(localDay(b.p)))/86400000)
  const cutoff = (p,d) => (p.id==='panda' ? '最迟 '+lastUse(p,d)+' 使用' : d+' 到期')+' · '+zoneName(p.zone)+'时间'
  // 跨地区按最后可用日的当地时间排序，同日到期的项目不会按设备时区提前过期。
  const deadline=b=>zonedMillis(b.last,b.p.zone,23)
  function state(p) {
    try {
      const s = JSON.parse(bookStore.getItem(prefix+p.id))
      if (s && dateOK(s.updated) && Array.isArray(s.lots) && s.lots.every(b=>dateOK(b.date) && (b.amount==null || Number.isFinite(b.amount))) &&
          (s.balance===null || Number.isFinite(s.balance))) return s
    } catch {}
    // Keep the original batches intact until validation and storage both succeed.
    return {balance:p.balance, lots:p.lots.map(lot=>({...lot})), updated:p.updated||stamp, memo:''}
  }
  function live(p) {
    const s=state(p)
    const upcoming=s.lots.filter(b=>!b.done).map(b=>({...b,p,when:before(b.date),last:lastUse(p,b.date)}))
                        .sort((a,b)=>a.date.localeCompare(b.date))
    return {...s,upcoming}
  }
  const timeline = () => programs.flatMap(p=>live(p).upcoming).sort((a,b)=>deadline(a)-deadline(b))
  const isDue = b => b.when<=localDay(b.p)
  function label(b) {
    const n=days(b)
    if(n<0) return '已过期 · 待核对'
    if(n===0) return '今天最后使用'
    return isDue(b) ? '剩 '+n+' 天' : '最近到期'
  }
  const groups=['全部','航空','酒店','银行']
  let filter=viewPrefs.pick('points.kind',groups,'全部'),missing=viewPrefs.flag('points.missing'),opened=null,screen=''
  if(missing)filter='全部'
  function rememberFilter(){
    viewPrefs.save('points.kind',filter)
    viewPrefs.save('points.missing',missing)
  }
  const flag = b => b.estimate?'预计':''
  function mark(p) {
    const paths={
      航空:'M3 11l7-2 5-6 2 1-2 6 6 3v2l-7-1-3 6-2-1 1-6-5-1-2 1Z',
      酒店:'M3 21h18M6 21V4h12v17M10 21v-4h4v4M10 8h.5m3 0h.5M10 12h.5m3 0h.5',
      银行:'M2 12l5-7h10l5 7-10 9L2 12Zm0 0h20M7 5l5 16 5-16'
    }
    return `<span class="ptMark"><svg viewBox="0 0 24 24" aria-hidden="true" fill="${p.type==='航空'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[p.type]}"/></svg></span>`
  }
  const openAttr = p => `data-action="detail" data-pt="${p.id}"`
  function hero(all) {
    const b = all[0]
    const due = all.filter(isDue).length
    el('ptFirst').innerHTML = b ? `<span class="ptKicker"><i></i>${flag(b)}${label(b)}<em>／</em>${b.p.program}</span>
      <h2>${b.p.name} <span>${value(b.p,b.amount)}</span></h2>
      <div>${cutoff(b.p,b.date)}</div>
      <button ${openAttr(b.p)}>查看兑换建议 <span>↗</span></button>` :
      '<span class="ptKicker">到期提醒</span><h2>暂无待提醒批次</h2><div>在账户中填写有效期，提前三个月提醒。</div>'
    el('ptDates').innerHTML = all.slice(0,2).map(x=>`<button ${openAttr(x.p)} class="ptNotice">
      <span class="ptDot" style="--brand:${x.p.color}"></span><span>${x.p.name}<small>${flag(x)}${x.date} 到期</small></span>
      <span class="${isDue(x)?'ptRed':''}">${isDue(x)?label(x):x.when}<small>${isDue(x)?'请核对':'提醒'}</small></span>
      </button>`).join('') || '<span class="ptQuiet">尚未登记待提醒的日期</span>'
    el('ptSummary').innerHTML = `<span>${due?'当前 '+due+' 批待处理':'提前 3 个自然月'} · 项目当地时间</span> <button data-action="list">全部 ${all.length} 批 ›</button>`
    el('points').querySelector('[data-action="ics"]').disabled=!all.length
  }
  function show(){
    hero(timeline())
    el('ptFilters').innerHTML=groups.map(k=>`<button data-filter="${k}" aria-pressed="${filter===k}">${k}<small>${programs.filter(p=>k==='全部'||k===p.type).length}</small></button>`).join('')
    const noDates = p=>!state(p).lots.length
    el('ptMissing').textContent='待补日期 '+programs.filter(noDates).length
    el('ptMissing').setAttribute('aria-pressed',missing)
    const rows=programs.filter(p=>(filter==='全部'||p.type===filter) && (!missing||noDates(p)))
    el('ptGrid').innerHTML=rows.map((p,i)=>{
      const s=live(p), b=s.upcoming[0]
      return `<button class="ptCard" ${openAttr(p)} style="--brand:${p.color};--order:${i}">
        <span class="ptTitle">${mark(p)}<span><b>${p.name}</b><small>${p.program}</small></span><span class="ptCode">${p.code}</span></span>
        <span class="ptAmount">${s.balance===null?'<span>待补余额</span>':fmt(s.balance)+' <small>'+p.unit+'</small>'}</span>
        <span class="ptRow"><span>${p.term}</span><span class="${b&&isDue(b)?'ptRed':''}">${b?(isDue(b)?label(b):flag(b)+b.date+' 到期'):(s.lots.length?'已处理':'待补日期')} <i>›</i></span></span>
      </button>`
    }).join('') || '<button class="ptButton" data-filter="全部">此类没有待补日期的账户，查看全部</button>'
  }
  function alerts(){
    const due=timeline().filter(isDue)
    const box=el('expiryChecks')
    box.hidden=!due.length
    box.innerHTML=due.length?`<div class="ptRow"><strong>积分到期 · 当前 ${due.length} 批待处理</strong><a href="#points">全部积分 ›</a></div>`+due.map(b=>`<button ${openAttr(b.p)} class="ptRow"><span>${b.p.name} · ${value(b.p,b.amount)}<small>${flag(b)}${cutoff(b.p,b.date)}</small></span><strong class="ptRed">${label(b)} ›</strong></button>`).join(''):''
    return due.length
  }
  const close = () => { if(modal.open) modal.close() }
  function panel(heading,html,p=null,kind='detail'){
    screen=kind
    opened=p
    modal.style.setProperty('--brand',p?.color||'#2868be')
    body.innerHTML=`<h2 id="ptHeading" tabindex="-1">${p&&kind==='detail'?mark(p):''}${heading}</h2>${html}`
    if(!modal.open) modal.showModal()
    el('ptHeading').focus({preventScroll:true})
    modal.scrollTop=0
  }
  function list(){
    const items=timeline()
    panel('提醒日程',`<p>按到期日提前三个月。目标月份没有同一天时，取当月最后一天。日历设在项目所在地上午 9 点，错过的提醒安排在导出 5 分钟后。</p>`+
      (items.map(b=>`<button ${openAttr(b.p)} class="ptLot ptRow"><span>${b.p.name} · ${value(b.p,b.amount)}<small>${flag(b)}${cutoff(b.p,b.date)}</small></span><b>${isDue(b)?label(b):b.when+' 提醒'} ›</b></button>`).join('')||'<p>暂无待提醒批次。</p>')+
      `<h3>待补日期</h3>${programs.filter(p=>!state(p).lots.length).map(p=>`<button class="ptButton" ${openAttr(p)}>${p.name} ›</button>`).join(' ')||'已全部登记'}`,null,'list')
  }
  function guidance(p,s){
    if(policyOld(p)||!p.goal||s.balance===null) return ''
    const [n,name]=p.goal, diff=n-s.balance
    return `<div class="ptGoal">${name}需 ${value(p,n)}，${diff>0?'还差 '+value(p,diff):'总量已够，须确认可用类型和余位'}。</div>`
  }
  function detail(p){
    const s=state(p)
    const items=s.lots.map((b,i)=>`<div class="ptLot ptRow"><div>
      <strong>${value(p,b.amount)} · ${b.estimate?'预计':''}${b.date} ${p.id==='panda'?'零时失效':'到期'}</strong>
      <small class="${!b.done&&before(b.date)<=localDay(p)?'ptRed':''}">${b.done?'已处理':before(b.date)+' 提醒'} · ${esc(b.source||'手动登记')}</small>
      ${p.id==='panda'?'<small>最迟 '+lastUse(p,b.date)+' 使用</small>':''}
      </div><button data-action="done" data-index="${i}">${b.done?'恢复提醒':'标为已处理'}</button></div>`).join('')
    const sections=[['怎么兑换更划算',p.spend],['有效期与延期',p.validity]]
    panel(p.name,`<div class="ptRow"><div><span class="ptQuiet">${p.program} · ${zoneName(p.zone)}时间 · ${esc(s.updated)}</span><div class="ptAmount">${s.balance===null?'待补余额':value(p,s.balance)}</div></div>
      <button class="ptButton" data-action="edit">更新记录</button></div>
      ${policyOld(p)?'<p class="ptRed">规则待复核。已登记的批次继续提醒，估算前请查官方规则。</p>':''}
      <p>${p.rule}</p>
      ${items||'<button class="ptLot ptRow" data-action="edit">尚未登记到期日 <b>＋ 添加批次</b></button>'}
      ${s.memo?'<p class="ptMemo">'+esc(s.memo)+'</p>':''}
      <p class="ptQuiet">初始记录 · ${esc(stamp)}<br>${p.note}</p>
      <div class="ptTip">${guidance(p,s)}${p.tip}<br><button data-action="calc">试算这次兑换 ›</button></div>
      ${sections.map(([title,lines])=>`<h3>${title}</h3><ul>${lines.map(x=>'<li>'+x+'</li>').join('')}</ul>`).join('')}
      <h3>参考来源 · ${esc(p.checked||stamp)}</h3>
      <div class="ptLinks">${Object.entries(p.sources).map(([label,url])=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`).join('')}</div>
      <p class="ptQuiet">标为已处理仅关闭这批提醒。余额和延期后的日期需按最新账单更新。</p>
      <div role="alert" id="ptError"></div>`,p)
  }
  function save(p,data,expected){
    if(expected!==JSON.stringify(state(p))){
      el('ptError').textContent='另一窗口已修改这条积分记录。请保留改动，重新打开后核对。'
      return
    }
    const next={...data, updated:localDay(p)}
    try { bookStore.setItem(prefix+p.id, JSON.stringify(next)) }
    catch {
      el('ptError').textContent='保存失败。请检查浏览器是否允许本地存储。'
      el('ptError').scrollIntoView({block:'nearest'})
      return
    }
    refresh()
    updateProgress()
    detail(p)
  }
  const amountField=(p,name,n,min=0)=>`<input type="number" inputmode="decimal" name="${name}" min="${min}" max="9999999999" step="0.01" placeholder="待补充" value="${n??''}">`
  function edit(p){
    const s=state(p)
    panel('更新记录 · '+p.name,`<form id="ptForm">
      <label>当前可用余额（${p.unit}）${amountField(p,'balance',s.balance)}</label>
      <h3>到期批次</h3><p>按${zoneName(p.zone)}时间填写账户显示的日期。可分批登记，数量留空表示待核对。已处理的批次不计入余额校验。</p>
      <div id="ptBatches"></div>
      <button type="button" class="ptButton" id="ptAdd">＋ 添加批次</button>
      <label>备注<input name="memo" maxlength="300" value="${esc(s.memo||'')}" placeholder="如最近一次合格活动"></label>
      <p class="ptQuiet">保存后更新网页内的提醒。日历和对话里的提醒不会自动跟随。</p>
      <div role="alert" id="ptError"></div>
      <div class="ptActions"><button type="button" data-action="back">取消</button><button class="ptButton ptSave" type="submit">保存记录</button></div>
    </form>`,p,'edit')
    function add(b={}){
      const row=document.createElement('div')
      row.className='ptBatch'
      row.innerHTML=`<div class="ptPair"><label>到期日期<input type="date" name="date" min="1900-01-01" max="2199-12-31" required value="${b.date||''}"></label>
        <label>本批数量${amountField(p,'amount',b.amount,0.01)}</label></div>
        <div class="ptRow"><label><input type="checkbox" name="estimate" ${b.estimate?'checked':''}>预计日期</label>
        <button type="button" class="ptRed">移除</button></div>
        <small></small>`
      const date=row.querySelector('[name=date]')
      const estimate=row.querySelector('[name=estimate]')
      const hint=row.querySelector('small')
      let basis=b.basis||''
      if(estimates[p.id]&&!policyOld(p)){
        const [title,compute]=estimates[p.id]
        const helper=document.createElement('details')
        helper.innerHTML='<summary>按活动日期估算</summary><label>'+title+
          '<input type="date" min="'+(p.id==='skypass'?'2008-07-01':'1900-01-01')+'" max="'+localDay(p)+'"></label>'+
          '<button class="ptButton" type="button">填入预计到期日</button><small>仅适用于普通积分，特殊批次请以官方账户为准。</small>'
        const input=helper.querySelector('input')
        input.value=basis
        helper.querySelector('button').onclick=()=>{
          if(!input.value||!input.reportValidity()) {input.focus();return}
          basis=input.value
          date.value=compute(basis)
          estimate.checked=true
          helper.open=false
          preview()
        }
        row.append(helper)
      }
      function preview(){
        hint.textContent=dateOK(date.value) ? ((b.done&&date.value===b.date)?'已处理':before(date.value)+' 开始提醒')+' · '+cutoff(p,date.value):'选定日期后自动计算提醒日'
      }
      date.oninput=()=>{basis='';preview()}
      preview()
      row.querySelector('button').onclick=()=>row.remove()
      row.read=()=>{
        const amount=row.querySelector('[name=amount]').valueAsNumber
        const same=b.date===date.value
        const calculated=estimate.checked && dateOK(basis)
        return {date:date.value,amount:isNaN(amount)?null:amount,done:!!(same&&b.done),estimate:estimate.checked,basis:calculated?basis:'',
          source:calculated?'按 '+basis+' 估算':same && (b.amount??null)===(isNaN(amount)?null:amount) && !!b.estimate===estimate.checked?b.source:'手动登记'}
      }
      el('ptBatches').append(row)
    }
    s.lots.forEach(add)
    el('ptAdd').onclick=()=>{add();el('ptBatches').lastChild.querySelector('input').focus()}
    el('ptForm').onsubmit=e=>{
      e.preventDefault()
      const form=e.target.elements
      const lots=[...el('ptBatches').children].map(row=>row.read()).sort((a,b)=>a.date.localeCompare(b.date))
      const balance=form.balance.value===''?null:form.balance.valueAsNumber
      const current=lots.filter(b=>!b.done)
      let error=''
      if(lots.some(b=>!dateOK(b.date))) error='请填完整日期。'
      else if(new Set(current.map(b=>b.date)).size!==current.length) error='同一天到期的数量请合并到一批。'
      else if(balance!==null && current.reduce((n,b)=>n+Math.round(b.amount*100),0)>Math.round(balance*100)) error='待处理批次数量合计不能超过可用余额。'
      else if(JSON.stringify(state(p))!==JSON.stringify(s)) error='另一窗口已修改这条记录，请取消后重新打开。'
      if(error){el('ptError').textContent=error; return}
      const data={balance,lots,memo:form.memo.value.trim()}
      bookStore.change(()=>save(p,data,JSON.stringify(s)),e.target)
    }
  }
  function calculator(p){
    panel('兑换试算',`<form id="ptCalc">
      <p>按相同航班、房型和退改条件比较。所有金额使用同一币种，无需输入银行信息。</p>
      <div class="ptPair"><label>积分账户<select name="program">${programs.map(x=>`<option value="${x.id}" ${x===p?'selected':''}>${x.name}</option>`).join('')}</select></label>
      <label>金额币种<select name="currency"><option>CNY</option><option>HKD</option><option>USD</option><option>KRW</option><option>JPY</option><option>EUR</option></select></label></div>
      <div class="ptPair"><label>现金购买含税总价<input name="cash" type="number" min="0" step=".01" placeholder="必填" inputmode="decimal" required></label>
      <label>兑换另付税费及差额<input name="tax" type="number" min="0" step=".01" placeholder="0" inputmode="decimal"></label></div>
      <div class="ptPair"><label>使用数量<input name="cost" type="number" min=".01" step=".01" inputmode="decimal" required></label>
      <label>放弃的返利等价值<input name="loss" type="number" min="0" step=".01" placeholder="0" inputmode="decimal"></label></div>
      <output id="ptOutput" class="ptTip" aria-live="polite"></output>
      <p class="ptQuiet">净节省为现金购买价减去另付金额和放弃的返利。再除以兑换数量，可比较同一计划的不同兑换方案。试算不修改余额。</p>
      ${p?'<button class="ptButton" type="button" data-action="back">‹ 返回账户</button>':''}
      </form>`,p,'calc')
    const calc=el('ptCalc'),f=calc.elements,out=el('ptOutput')
    const pick=()=>{
      const x=get(f.program.value)
      f.currency.value=x.unit==='RC'?'HKD':'CNY'
      f.cost.value=''
      f.cost.placeholder=state(x).balance===null?'必填':'可用 '+fmt(state(x).balance)
      f.cash.value=f.tax.value=f.loss.value=''
    }
    function result(){
      const x=get(f.program.value), n=Number(f.cost.value), balance=state(x).balance
      const unit=f.currency.value
      if(!calc.matches(':valid')) {
        out.textContent='填入含税总价和使用数量即可试算。'+(balance===null?'余额待补充。':'已登记 '+value(x,balance)+'。')
        return
      }
      const net=Number(f.cash.value)-Number(f.tax.value)-Number(f.loss.value)
      const money=a=>unit+' '+a.toLocaleString('zh-CN',{minimumFractionDigits:2, maximumFractionDigits:2})
      const base=x.id==='rewardcash'?1:x.id==='hworld'?100:10000
      const comparable=base===1&&unit==='HKD'||base===100&&unit==='CNY'
      const rate=Math.round(net*base/n*10000)/10000
      out.innerHTML=`<b>净节省 ${money(net)}</b><br>每 ${fmt(base)} ${x.unit} 可省 ${money(rate)}。`
      if(net<=0) out.append('现金购买更合适。')
      else if(comparable&&!policyOld(x)) out.append((rate===1?'等于':rate>1?'高于':'低于')+'标准抵扣的 '+money(1)+'。')
      if(policyOld(x))out.append(' 兑换门槛待核实，未自动比较标准抵扣。')
      if(balance!==null && n>balance) out.append('按登记余额还差 '+value(x,n-balance)+'。')
    }
    pick()
    result()
    calc.oninput=e=>{if(e.target===f.program)pick();result()}
    calc.onsubmit=e=>e.preventDefault()
  }
  function calendar(){
    const items=timeline()
    if(!items.length) return
    const utc=date=>date.toISOString().replace(/[-:]/g,'').split('.')[0]+'Z'
    const now=Date.now(),stamp=utc(new Date(now))
    const calendarText=s=>String(s).replaceAll('\\','\\\\').replace(/\r?\n/g,'\\n').replace(/[;,]/g,'\\$&')
    const lines=['BEGIN:VCALENDAR','PRODID:-//Finance//Mileage//ZH','VERSION:2.0','CALSCALE:GREGORIAN']
    for(const b of items){
      const alarm=zonedMillis(b.when,b.p.zone)
      const start=alarm>now?alarm:now+5*60000
      lines.push('BEGIN:VEVENT','UID:'+b.p.id+'-'+b.date+'@finance.local','DTSTAMP:'+stamp,
        'DTSTART:'+utc(new Date(start)),'DURATION:PT15M',
        'SUMMARY:核对'+calendarText(b.p.name)+'积分有效期','DESCRIPTION:'+calendarText(flag(b)+cutoff(b.p,b.date)),
        'BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:核对积分有效期','END:VALARM','END:VEVENT')
    }
    lines.push('END:VCALENDAR')
    const blob=new Blob([lines.join('\r\n')+'\r\n'],{type:'text/calendar;charset=utf-8'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(blob)
    link.download='积分提醒-'+today()+'.ics'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),15000)
  }
  function event(e){
    const button=e.target.closest('button')
    if(!button) return
    const {action,filter:k,pt,index}=button.dataset
    if(k){filter=k;missing=false;rememberFilter();show();el('ptFilters').querySelector('[aria-pressed=true]').focus({preventScroll:true});return}
    if(button.id==='ptMissing'){missing=!missing;filter='全部';rememberFilter();show();return}
    switch(action){
      case 'detail': detail(get(pt));break
      case 'list': list();break
      case 'ics': calendar();break
      case 'edit': edit(opened);break
      case 'back': detail(opened);break
      case 'calc': calculator(modal.open?opened:null);break
      case 'done':{
        const account=opened,s=state(account),b=s.lots[index],expected=JSON.stringify(s)
        if(!b)return
        b.done=!b.done
        if(!b.done&&s.lots.some(x=>x!==b&&!x.done&&x.date===b.date)){
          el('ptError').textContent='已有同日到期的批次，请先在更新记录中合并。'
          el('ptError').scrollIntoView({block:'nearest'})
          return
        }
        if(!b.done&&s.balance!==null&&s.lots.reduce((n,x)=>n+(x.done?0:Math.round(x.amount*100)),0)>Math.round(s.balance*100)){
          el('ptError').textContent='恢复后到期数量超过余额，请先更新记录。'
          el('ptError').scrollIntoView({block:'nearest'})
          return
        }
        bookStore.change(()=>save(account,s,expected),button)
        break
      }
    }
  }
  function refresh(){
    if(!el('points').hidden) show()
    if(modal.open && screen==='detail') detail(opened)
    if(modal.open && screen==='list') list()
  }
  for(const id of ['points','ptBody','expiryChecks']) el(id).addEventListener('click',event)
  el('ptClose').onclick=close
  modal.onclick=e=>{if(e.target===modal)close()}
  bookStore.watch(e=>{if(e.key===null||e.key.startsWith(prefix)){refresh();updateProgress()}})
  return {show,close,alerts,refresh}
})()
