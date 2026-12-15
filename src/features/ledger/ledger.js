const finance = (() => {
  'use strict'
  /* @include features/ledger/sort.js */
  /* @include features/ledger/sort-controls.js */
  /* @include features/ledger/editor.js */
  /* @include features/assets/inventory.js */
  /* @include lib/exchange-rates.js */
  /* @include features/dashboard/insights.js */
  const pack = JSON.parse(document.getElementById('finance-source').textContent)
  document.getElementById('finance-source').remove()
  const fixed=new Map(pack.rows.map(row=>[row[0],Object.fromEntries(pack.fields.map((key,i)=>[key,row[i]]))]))
  pack.rows=null
  const storageKey='finance-ledger-v2'
  const primaryCodes=['CNY','USD','HKD']
  const unitLabel=code=>({CNY:'人民币',USD:'美元',HKD:'港币',EUR:'欧元',GBP:'英镑',JPY:'日元'}[code]||code)
  const el=id=>document.getElementById(id)
  const esc=v=>String(v??'').replace(/[<>"'&]/g,s=>'&#'+s.charCodeAt(0)+';')
  const cents=r=>Math.round(Number(r.金额)*100)||0
  const nf=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
  function fmt(value,code='CNY'){
    return (value<0?'−':'')+({CNY:'¥',USD:'$',HKD:'HK$',EUR:'€',GBP:'£',JPY:'JP¥'}[code]||code+' ')+nf.format(Math.abs(value)/100)
  }
  const iso=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
  const fx=createRateService({initial:pack.fx,today,iso,cents,notify:onRates})
  function checked(item){
    if(!item||typeof item.id!=='string')throw Error('记录编号不符')
    if(/^settlement-\d{4}$/.test(item.id))return annualTarget(item.id.slice(-4),item.amount)
    const r=Object.fromEntries(pack.fields.map(k=>[k,item[k]??'']))
    if(Object.values(r).some(v=>typeof v!=='string'||v.length>500)||
       (!fixed.has(r.id)&&!/^manual-[a-z0-9-]+$/i.test(r.id))||
       !['已入账','预记','待确认','忽略'].includes(r.状态))throw Error('记录格式不符')
    if(['已入账','预记'].includes(r.状态)&&(!iso(r.日期)||!/^\d{1,12}(\.\d{1,2})?$/.test(r.金额)||cents(r)<=0||
        !/^[A-Z]{3}$/.test(r.币种)||!['支出','收入','退款'].includes(r.类型)||!r.分类))throw Error('请检查交易日期、币种、分类与金额')
    if(r.汇率&&(r.币种==='CNY'||!fx.validRate(r.汇率)))throw Error('请核对手填汇率')
    if(r.时区){
      if(!/^[a-zA-Z][a-zA-Z0-9_+\-/]*$/.test(r.时区))throw Error('请核对交易时区')
      registerZone(r.时区)
    }
    const src=fixed.get(r.id)
    // Older browser edits used a gift category instead of a separate purpose tag.
    if(r.分类==='给对象'&&['支出','退款'].includes(r.类型)){
      r.分类='礼物'
      r.用途标记='给对象'
    }
    if(src?.用途标记!=null)r.用途标记=src.用途标记
    if(!['支出','退款'].includes(r.类型)||r.用途标记!=='给对象'||bucket(r)!=='expense')r.用途标记=''
    r.来源=src?.来源||'手动'
    r.定位=src?.定位||''
    r.原分类=src?.原分类||src?.分类||''
    r.原金额=src?.原金额||''
    r.到期入账=src?.到期入账||''
    r.奖励说明=src?.奖励说明&&r.币种===src.币种&&cents(r)===cents(src)?src.奖励说明:''
    return r
  }
  // Read old edits defensively. A missing source is not a new manual expense.
  // Never pick a winner when multiple changes claim the same identifier.
  function inspectEdits(items){
    if(!Array.isArray(items))throw Error('账本更改应为列表')
    const counts=new Map(),valid=new Map()
    for(const item of items)counts.set(item?.id,(counts.get(item?.id)||0)+1)
    let orphan=0,invalid=0
    for(const item of items){
      const id=item?.id
      if(pack.retired.includes(id))continue
      if(typeof id!=='string'||counts.get(id)!==1){invalid++;continue}
      if(!fixed.has(id)&&!/^manual-[a-z0-9-]+$/i.test(id)&&!/^settlement-\d{4}$/.test(id)){
        orphan++
        continue
      }
      try{valid.set(id,checked(item))}catch{invalid++}
    }
    const issues=[orphan&&orphan+' 笔找不到原始明细',invalid&&invalid+' 笔格式异常或编号重复'].filter(Boolean)
    const warning=issues.length?issues.join('，')+'，已隔离。其余 '+valid.size+' 笔本机更改正常加载。':''
    return {valid,warning}
  }
  // Backup restore and cross-browser transfer must reject the entire invalid
  // payload. Partial reads are only for viewing and rescuing local data.
  function currentEdits(items){
    const {valid,warning}=inspectEdits(items)
    if(warning)throw Error('备份含有失效或异常记录，未合并任何更改。')
    return [...valid.values()]
  }
  function read(){
    let raw
    try{raw=bookStore.getItem(storageKey)}
    catch{return {valid:null,warning:'无法读取本机更改，请检查浏览器存储权限。'}}
    try{return {...inspectEdits(JSON.parse(raw??'[]')),raw}}
    catch{return {valid:new Map(),raw,warning:'本机更改内容损坏，仅显示文件数据。'}}
  }
  let {valid:edits,warning}=read(), rows=[], active=[], report=[], missing=[], combined=true, currency='CNY', year=today().slice(0,4),month='', page='', inbound=null, startNew=false
  function merge(){
    const all=new Map(fixed)
    if(edits) for(const [id,r] of edits)if(!id.startsWith('settlement-'))all.set(id,r)
    // Browser-only manual additions may precede a later screenshot of the same bill.
    const fingerprint=r=>[r.日期,r.币种,r.类型,cents(r)].join('|')
    const manual=new Set([...all.values()].filter(r=>r.来源==='手动'&&r.状态==='已入账').map(fingerprint))
    rows=Array.from(all.values(),r=>{
      const day=today(r.时区||config.book)
      if(['截图','文字','图文'].includes(r.来源)&&r.状态==='已入账'&&!edits?.has(r.id)&&manual.has(fingerprint(r)))return {...r,状态:'待确认'}
      if(r.状态==='预记'||r.状态==='已入账'&&r.日期>day)return {...r,状态:r.日期>day?'计划':'待确认'}
      return r
    })
    for(const item of pack.adjustments)rows.push({...item,提示:pack.audit.find(a=>a.年份===item.年度)?.提示||''})
    if(edits)for(const [id,target] of edits){
      if(!id.startsWith('settlement-')||id.slice(-4)>today().slice(0,4))continue
      const {recorded}=settlementSnapshot(id.slice(-4))
      rows.push(annualDifference(target,recorded,today()))
    }
    active=rows.filter(r=>r.状态==='已入账')
    if(combined&&!primaryCodes.includes(currency)&&!convertedCodes().includes(currency))currency='CNY'
    project()
  }
  function project(){
    missing=[]
    if(!combined){report=active.filter(r=>r.币种===currency);return}
    report=[]
    for(const row of active){
      if(currency!=='CNY'&&yearOf(row)<'2026')continue
      if(row.币种===currency){report.push(row);continue}
      const q=fx.quote(row,currency)
      if(!q){missing.push(row);continue}
      report.push({...row,金额:(q.value/100).toFixed(2),币种:currency})
    }
  }
  // Use the same reporting rules as monthly statistics, regardless of the last report's currency.
  function snapshot(){
    const day=today(),period=day.slice(0,7)
    const daily=Array(+day.slice(-2)).fill(0),priced=[]
    let unpriced=0
    for(const row of active){
      if(!row.日期.startsWith(period+'-')||row.日期>day||!iso(row.日期))continue
      const quote=row.币种==='CNY'?{value:cents(row)}:fx.quote(row,'CNY')
      if(!quote){unpriced++;continue}
      const converted={...row,金额:(quote.value/100).toFixed(2),币种:'CNY'}
      priced.push(converted)
      if(bucket(converted)!=='transfer')daily[+row.日期.slice(-2)-1]+=signed(converted)
    }
    const progress=[0]
    for(const n of daily)progress.push(progress.at(-1)+n)
    return {period,...flow(priced),progress,unpriced,count:priced.length,warning,
      pending:rows.filter(row=>row.状态==='待确认').length}
  }
  function switchUnit(value){
    combined=value.startsWith('ALL-')
    currency=value.replace('ALL-','')
    project()
  }
  const detailCurrency=()=>combined?'':currency
  function onRates(changed){
    if(changed){
      const prev=report
      merge()
      if(page==='#today')portal.refreshFinance()
      if(page==='#assets')devices.refresh()
      if(page==='#ledger')ledger.reprice()
      else if(page==='#rewards')rewardView()
      else if(page==='#home'||page==='#investments'){
        const optionsChanged=(page!=='#home'||year>='2026')&&
          document.querySelectorAll(page+' .fn-unit option[value^="ALL-"]').length!==convertedCodes().length
        const pricesChanged=(combined||currency==='CNY')&&
          (prev.length!==report.length||prev.some((r,i)=>r.id!==report[i].id||r.金额!==report[i].金额))
        if(optionsChanged||pricesChanged){
          const opened=[...document.querySelectorAll(page+' details')].map(el=>el.open)
          show(page,true)
          document.querySelectorAll(page+' details').forEach((el,i)=>{el.open=!!opened[i]})
        }
      }
    }
    paintRate()
  }
  function paintRate(){
    const {q,busy,offline,unsaved}=fx.status()
    const usd=q?.rates.CNY,hkd=q?.rates.HKD
    for(const bar of document.querySelectorAll('.fx-bar')){
      const stamp=q?.source==='Coinbase'?fx.clock.format(q.time)+' 获取':q?.date
      const kind=q?.source==='Coinbase'?(offline||Date.now()-q.time>=600000?'缓存':'当日参考'):'日参考'
      const fresh=q?.source==='Coinbase'&&!offline&&Date.now()-q.time<600000
      bar.classList.toggle('fx-fresh',fresh)
      bar.querySelector('.fx-quote').textContent=q?'1 USD ≈ ¥'+Number(usd).toFixed(4)+(hkd?'　1 HKD ≈ ¥'+(usd/hkd).toFixed(4):''):'今日暂无参考价'
      bar.querySelector('.fx-time').textContent=(q?kind+' · '+q.source+' · '+stamp:'暂未取得汇率')+(offline?' · 即时价不可用':'')+(unsaved?' · 未写入缓存':'')
      const btn=bar.querySelector('.fx-reload')
      btn.disabled=busy
      btn.textContent=busy?'更新中…':'↻ 更新汇率'
      btn.onclick=()=>fx.sync(true)
    }
  }
  function rateBar(){
    return '<div class="fx-bar"><details class="fx-info"><summary><b class="fx-quote"></b><span class="fx-time"></span></summary>'+
      '<p>按交易地日历日记账，汇率采用账本时区的当日牌价。今天按最新参考价估算，打开页面时更新，停留在前台时每 5 分钟刷新，也可手动更新。时间表示获取时间。跨日后保留该日缓存，补记时使用历史日汇率，休市日最多回溯 7 天。实际结算汇率可在明细中填写。</p>'+
      '<p>换算逐笔四舍五入到分。缺少牌价的交易保留原币，暂不计入折算合计。自动折算从 2026 年开始。</p></details>'+
      '<button type="button" class="fx-reload">↻ 更新汇率</button></div>'
  }
  function pendingNote(prefix=''){
    const n=missing.filter(r=>!prefix||r.日期.startsWith(prefix)).length
    return n?'<button class="fx-missing" data-period="'+prefix+'">'+n+' 笔缺汇率，未计入折算报表 · 查看明细 ↗</button>':''
  }
  function bindRates(container){
    paintRate()
    const btn=container.querySelector('.fx-missing')
    if(btn)btn.onclick=()=>view({status:'已入账',missing:currency,from:btn.dataset.period||(currency==='CNY'?'':'2026'),yearPrefix:btn.dataset.period,base:currency})
  }
  // Compare the stored edit, not a displayed status projected from today's date.
  const editVersion=(id,source=edits)=>JSON.stringify(source?.get(id)??null)
  function commit(changes,removeId,expected,sourceVersion){
    try{
      const {valid:data,warning:blocked,raw}=read()
      if(blocked||warning)throw Error('账本已暂停写入，请在「备份与恢复」中检查本机更改。')
      if(sourceVersion!==undefined&&sourceVersion!==raw)throw Error('选择备份后本机账本有更新，请先重新核对。')
      if(expected!==undefined&&editVersion(removeId||changes[0].id,data)!==expected){
        throw Error('这笔明细已在其他窗口更新或移除。草稿仍留在表单中，请复制改动后重新打开最新记录。')
      }
      if(removeId)data.delete(removeId)
      changes.forEach(r=>data.set(r.id,checked(r)))
      const next=JSON.stringify([...data.values()])
      if(bookStore.getItem(storageKey)!==raw)throw Error('本机更改已更新，请刷新后再试。')
      bookStore.setItem(storageKey,next)
      edits=data
      merge()
      return true
    } catch(e){alert('保存失败。'+e.message);return false}
  }
  function save(row,expected=editVersion(row.id)){
    const r={...row}
    if(!r.id)r.id='manual-'+crypto.randomUUID()
    const auto=r.到期入账==='是'&&r.类型==='收入'
    if(r.状态==='计划'||r.状态==='已入账'&&r.日期>today(r.时区||config.book))r.状态=auto?'已入账':'预记'
    if(r.状态==='已入账'&&active.some(x=>x.id!==r.id&&x.日期===r.日期&&x.类型===r.类型&&x.币种===r.币种&&cents(x)===cents(r))){
      if(!confirm('同一天已有同币种、同方向、同金额的记录。确定是另一笔交易吗？'))return false
    }
    return commit([r],null,expected)
  }
  function showWarning(){
    const old=el('ledger-recovery')
    if(!warning||!['#today','#home','#ledger','#investments','#rewards','#assets'].includes(page)){
      old?.remove()
      return
    }
    if(old?.dataset.message===warning)return
    const bar=document.createElement('div')
    bar.id='ledger-recovery'
    bar.className='fn-title'
    bar.dataset.message=warning
    bar.setAttribute('role','alert')
    bar.innerHTML='<strong class="loss">账本暂停写入</strong><span>'+esc(warning)+'</span><button type="button" class="fn-link">备份与恢复 ↗</button>'
    bar.querySelector('button').onclick=openBackup
    old?.remove()
    el('money-nav').after(bar)
  }
  function openBackup(){
    const {valid,raw,warning:blocked}=read()
    const d=document.createElement('dialog')
    d.className='fn-backup'
    const rescue=blocked&&typeof raw==='string'
    const message=blocked?'<p role="alert"><strong class="loss">'+esc(blocked)+'</strong></p><p>为保留原记录，已暂停写入与恢复。'+
      (rescue?'先下载完整原文并妥善保存，核对原始明细后再刷新。原文包含异常内容，不能直接作为备份导入。':'')+'</p>':
      '<p>网页上的新增和修改保存在当前浏览器。备份包含这 '+valid.size+' 笔本机更改和本机汇率缓存，换浏览器或清除数据前请先下载。原始导入和截图流水由 Mac 文件保留。</p>'
    d.innerHTML='<h2>备份与恢复</h2>'+message+'<div class="fn-tools">'+
      '<button class="fn-main">'+(blocked?'只下载有效更改':'下载更改')+'</button><button>恢复备份</button><button>关闭</button>'+
      (rescue?'<button class="fn-main">下载完整原文</button>':'')+'</div><input hidden type="file" accept=".json">'
    const [out,load,exit,original]=d.querySelectorAll('button'),file=d.querySelector('input')
    function download(content,name,type){
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([content],{type}))
      a.download=name
      d.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    }
    if(original)original.onclick=()=>download(raw,'本机账本原文-'+today()+'.txt','text/plain;charset=utf-8')
    out.onclick=()=>download(JSON.stringify({version:2,demo:config.demo,changes:[...valid.values()],quotes:fx.snapshot()},null,2),
      '本机账本更改-'+today()+'.json','application/json')
    out.disabled=!!blocked&&!valid?.size
    load.disabled=!!blocked
    load.onclick=()=>file.click()
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return
      try{
        if(f.size>12*1024*1024)throw Error('文件过大')
        const data=JSON.parse(await f.text())
        if(!!data.demo!==config.demo)throw Error('正式账本和演示账本不能互相恢复。')
        if(data.version!==2||!Array.isArray(data.changes))throw Error('请选择本页下载的更改备份')
        const changes=currentEdits(data.changes)
        if(confirm('合并 '+changes.length+' 笔本机更改？相同编号会以备份为准。')){
          await bookStore.change(()=>{
            if(!commit(changes,null,undefined,raw??null))return
            if(fx.ingest(data.quotes)){fx.persist();merge()}
            d.close();ledger.refresh();paintRate()
          },file)
        }
      }catch(e){alert('无法恢复。'+e.message)}
      file.value=''
    }
    exit.onclick=()=>d.close()
    d.onclose=()=>d.remove()
    document.body.append(d);d.showModal()
  }
  const early=pack.audit.find(a=>a.年度.includes('以前'))?.年份||''
  function yearOf(r){const y=r.日期.slice(0,4);return y&&y<early?early:y}
  function signed(r){return ['支出','收入冲减'].includes(r.类型)?-cents(r):cents(r)}
  function spending(r){return bucket(r)==='expense'&&r.类型==='支出'&&r.来源!=='历史补充'}
  function flow(list){
    const f={income:0,expense:0,investment:0,transfer:0,net:0}
    for(const r of list){
      const key=bucket(r),n=signed(r)
      f[key]+=key==='expense'?-n:n
      if(key!=='transfer')f.net+=n
    }
    return f
  }
  /* @include features/rewards/rewards.js */
  /* @include features/ledger/categories.js */
  merge()
  const deviceRow=r=>{
    const type=['expense','income'].includes(bucket(r))?reportingKind(r):''
    return type===r.类型?r:{...r,类型:type}
  }
  const ledger=createLedgerUI({deviceAction:r=>devices.action(deviceRow(r)),transferLabels:pack.transfers,categoryGroup,settle,yearOf,bucket,signed,zone:()=>config.book,rows:()=>rows,editVersion,save,today,fmt,cents,openBackup,fx,rateBar,paintRate})
  function view(f={},create=false){
    inbound={base:combined?currency:'CNY',...f};startNew=create
    if(location.hash==='#ledger')show('#ledger')
    else location.hash='ledger'
  }
  function showEvidence({start,end,view:kind}){
    if(kind==='month')return openMonth(start.slice(0,7),false)
    const draft=kind==='pending'
    const matches=rows.filter(r=>r.日期>=start&&r.日期<=end&&r.状态===(draft?'待确认':'已入账')&&
      (draft||kind==='all'||(kind==='unpriced'?!fx.quote(r,'CNY'):bucket(r)===kind)))
    view({ids:new Set(matches.map(r=>r.id)),base:'CNY',evidence:true,comparison:'简报 · '+start+' 至 '+end})
  }
  const sum=(list,fn=cents)=>list.reduce((n,r)=>n+fn(r),0)
  const group=(list,field,amount=cents)=>{
    const items=new Map()
    for(const r of list){
      const key=typeof field==='function'?field(r):r[field]
      items.set(key,(items.get(key)||0)+amount(r))
    }
    return [...items.entries()].sort((a,b)=>b[1]-a[1])
  }
  const yearsList=()=>[...new Set([today().slice(0,4),...active.map(yearOf)])].sort().reverse()
  function yearFilters(y){
    return {year:y,currency:detailCurrency(),status:'已入账',mode:combined?'priced':''}
  }
  function yearView(y,flow=''){view({...yearFilters(y),flow})}
  const codes=()=>[...new Set([...primaryCodes,...rows.map(r=>r.币种).filter(x=>/^[A-Z]{3}$/.test(x))])]
  function convertedCodes(){
    // Additional currencies without a quote remain available as native filters.
    const extra=new Set(active.map(r=>r.币种).filter(code=>!primaryCodes.includes(code)))
    if(!extra.size)return [...primaryCodes]
    const quotes=Object.values(fx.snapshot())
    return [...primaryCodes,...[...extra].filter(code=>quotes.some(q=>Object.hasOwn(q.rates,code))).sort()]
  }
  const opt=(v,l,w)=>'<option value="'+esc(v)+'" '+(v===w?'selected':'')+'>'+esc(l)+'</option>'
  function selectUnit(value){
    switchUnit(value)
    viewPrefs.save('finance.unit',value)
  }
  function unit(periodYear=page==='#home'?year:''){
    const selected=combined?'ALL-'+currency:currency
    const options=periodYear&&periodYear<'2026'?['CNY']:convertedCodes()
    return '<select class="fn-unit" aria-label="报表币种">'+
      options.map(c=>opt('ALL-'+c,'折合'+unitLabel(c),selected)).join('')+
      codes().map(c=>opt(c,'仅 '+c,selected)).join('')+'</select>'
  }
  const cash=v=>fmt(v,currency)
  /* @include features/reports/month-data.js */
  /* @include features/reports/calendar.js */
  /* @include features/reports/trends.js */
  /* @include features/reports/monthly.js */
  /* @include features/reports/report.js */
  /* @include features/dashboard/dashboard.js */
  // Restore only explicit display choices. An evidence link can temporarily
  // open a different month without changing the next visit's starting page.
  function restoreReportViews(){
    const period=firstMonth()
    const valid=yearsList()
    year=viewPrefs.pick('overview.year',valid,period.slice(0,4),period)
    month=viewPrefs.read('overview.month',v=>typeof v==='string'&&/^(0[1-9]|1[0-2])$/.test(v),'',period)
    selectedMonth=viewPrefs.read('report.period',v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)&&
      v<period&&v>=valid.at(-1)+'-01','',period)
    reportMode=viewPrefs.pick('report.mode',['month','year'],'month')
    comparisonCount=Number(viewPrefs.pick('report.baseline',['1','3','6','12'],'12'))
    changeSide=viewPrefs.pick('report.side',['expense','income'],'expense')
    rewardYear=viewPrefs.pick('rewards.year',valid,'',period)
    rewardBank=viewPrefs.read('rewards.bank',v=>typeof v==='string'&&v.length<=200,'',period)
    const unit=viewPrefs.pick('finance.unit',[...codes(),...convertedCodes().map(c=>'ALL-'+c)],'ALL-CNY')
    if(unit!=='ALL-CNY')switchUnit(unit)
  }
  const devices=createInventory({rows:()=>rows.map(deviceRow),categoryGroup,fmt,cents,fx,today,iso,esc,view,rateBar,paintRate,codes})
  function show(hash,refreshing=false){
    page=hash
    showWarning()
    if(page!=='#assets')devices.notice()
    if(page!=='#ledger'){ledger.close();document.querySelector('.fn-backup')?.close()}
    if(page==='#ledger'){
      if(refreshing)ledger.refresh()
      else ledger.show(inbound)
      paintRate()
      if(startNew)el('ld-new').click()
      inbound=null; startNew=false
    }
    if(page==='#assets'){
      if(refreshing)devices.refresh()
      else devices.show()
    }else devices.close()
    if(page==='#home')overview()
    if(page==='#investments')reportPage()
    if(page==='#rewards')rewardView()
  }
  let previousYear=today().slice(0,4)
  function refresh(){
    if(year===previousYear)year=today().slice(0,4)
    previousYear=today().slice(0,4)
    ;({valid:edits,warning}=read())
    merge();show(page,true);fx.sync()
  }
  bookStore.watch(e=>{
    if(!e.key||e.key===storageKey)refresh()
    if(e.key===fx.key&&fx.read())onRates(true)
  })
  const updateQuotes=()=>{if(!document.hidden)fx.sync()}
  document.addEventListener('visibilitychange',updateQuotes)
  window.addEventListener('online',()=>fx.sync(true))
  setInterval(updateQuotes,60000)
  queueMicrotask(updateQuotes)
  return {view,show,showEvidence,refresh,snapshot,fmt,yearView,settle,validateImport:items=>currentEdits(items),previewDevices:items=>devices.preview(items)}
})()
