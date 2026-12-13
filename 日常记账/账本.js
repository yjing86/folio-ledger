const finance = (() => {
  'use strict'
  /*ledger-ui*/
  /*rate-service*/
  /*insights-ui*/
  const pack = JSON.parse(document.getElementById('finance-source').textContent)
  document.getElementById('finance-source').remove()
  const fixed=new Map(pack.rows.map(row=>[row[0],Object.fromEntries(pack.fields.map((key,i)=>[key,row[i]]))]))
  pack.rows=null
  const storageKey='finance-ledger-v2'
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
    r.来源=src?.来源||'手动'
    r.定位=src?.定位||''
    r.原分类=src?.原分类||src?.分类||''
    r.到期入账=src?.到期入账||''
    r.奖励说明=src?.奖励说明&&r.币种===src.币种&&cents(r)===cents(src)?src.奖励说明:''
    return r
  }
  const currentEdits=items=>items.filter(r=>!pack.retired.includes(r.id)).map(checked)
  function read(){
    try{return new Map(currentEdits(JSON.parse(bookStore.getItem(storageKey)||'[]')).map(r=>[r.id,r]))}
    catch{ return null }
  }
  let edits=read(), rows=[], active=[], report=[], missing=[], combined=true, currency='CNY', year=today().slice(0,4),month='', page='', inbound=null, startNew=false
  function merge(){
    const all=new Map(fixed)
    if(edits) for(const [id,r] of edits)all.set(id,r)
    // Browser-only manual additions may precede a later screenshot of the same bill.
    const fingerprint=r=>[r.日期,r.币种,r.类型,cents(r)].join('|')
    const manual=new Set([...all.values()].filter(r=>r.来源==='手动'&&r.状态==='已入账').map(fingerprint))
    rows=Array.from(all.values(),r=>{
      const day=today(r.时区||config.book)
      if(r.来源==='截图'&&r.状态==='已入账'&&!edits?.has(r.id)&&manual.has(fingerprint(r)))return {...r,状态:'待确认'}
      if(r.状态==='预记'||r.状态==='已入账'&&r.日期>day)return {...r,状态:r.日期>day?'计划':'待确认'}
      return r
    })
    for(const item of pack.adjustments)rows.push({...item,提示:pack.audit.find(a=>a.年份===item.年度)?.提示||''})
    active=rows.filter(r=>r.状态==='已入账')
    project()
  }
  function project(){
    missing=[]
    if(!combined){report=active.filter(r=>r.币种===currency);return}
    report=[]
    for(const row of active){
      if(row.币种===currency){report.push(row);continue}
      if(currency==='USD'&&row.日期<'2026-01-01')continue
      const q=fx.quote(row,currency)
      if(!q){missing.push(row);continue}
      report.push({...row,金额:(q.value/100).toFixed(2),币种:currency})
    }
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
      project()
      if(page==='#ledger')ledger.reprice()
      else if(page==='#rewards')rewardView()
      else if((page==='#home'||page==='#investments')&&combined&&
          (prev.length!==report.length||prev.some((r,i)=>r.id!==report[i].id||r.金额!==report[i].金额))){
        const opened=[...document.querySelectorAll(page+' details')].map(el=>el.open)
        show(page,true)
        document.querySelectorAll(page+' details').forEach((el,i)=>{el.open=!!opened[i]})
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
    if(btn)btn.onclick=()=>view({status:'已入账',missing:currency,from:btn.dataset.period||'',yearPrefix:btn.dataset.period,base:currency})
  }
  function commit(changes){
    try{
      const data=read()
      if(!data)throw Error('无法读取本机更改，请先检查浏览器存储权限。')
      changes.forEach(r=>data.set(r.id,checked(r)))
      bookStore.setItem(storageKey,JSON.stringify([...data.values()]))
      edits=data
      merge()
      return true
    } catch(e){alert('保存失败。'+e.message);return false}
  }
  function save(row){
    const r={...row}
    if(!r.id)r.id='manual-'+crypto.randomUUID()
    const auto=r.到期入账==='是'&&r.类型==='收入'
    if(r.状态==='计划'||r.状态==='已入账'&&r.日期>today(r.时区||config.book))r.状态=auto?'已入账':'预记'
    if(r.状态==='已入账'&&active.some(x=>x.id!==r.id&&x.日期===r.日期&&x.类型===r.类型&&x.币种===r.币种&&cents(x)===cents(r))){
      if(!confirm('同一天已有同币种、同方向、同金额的记录。确定是另一笔交易吗？'))return false
    }
    return commit([r])
  }
  function openBackup(){
    const d=document.createElement('dialog')
    d.className='fn-backup'
    d.innerHTML='<h2>备份与恢复</h2><p>网页上的新增和修改保存在当前浏览器。备份包含这 '+(edits?.size??0)+' 笔本机更改和本机汇率缓存，换浏览器或清除数据前请先下载。原始导入和截图流水由 Mac 文件保留。</p><div class="fn-tools"><button class="fn-main">下载更改</button><button>恢复备份</button><button>关闭</button></div><input hidden type="file" accept=".json">'
    const [out,load,exit]=d.querySelectorAll('button'),file=d.querySelector('input')
    out.onclick=()=>{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([JSON.stringify({version:2,demo:config.demo,changes:[...edits.values()],quotes:fx.snapshot()},null,2)],{type:'application/json'}))
      a.download='本机账本更改-'+today()+'.json'
      d.append(a);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    }
    out.disabled=!edits
    load.onclick=()=>file.click()
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return
      try{
        if(f.size>12*1024*1024)throw Error('文件过大')
        const data=JSON.parse(await f.text())
        if(!!data.demo!==config.demo)throw Error('正式账本和演示账本不能互相恢复。')
        if(data.version!==2||!Array.isArray(data.changes))throw Error('请选择本页下载的更改备份')
        const changes=currentEdits(data.changes)
        if(confirm('合并 '+changes.length+' 笔本机更改？相同编号会以备份为准。')&&commit(changes)){if(fx.ingest(data.quotes)){fx.persist();project()}d.close();ledger.refresh();paintRate()}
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
  function bucket(r){
    if(r.类型==='退款')return 'expense'
    if(r.类型==='收入冲减')return 'income'
    if(pack.investment.includes(r.分类))return 'investment'
    return r.类型==='收入'?'income':'expense'
  }
  function spending(r){return bucket(r)==='expense'&&r.类型==='支出'&&r.来源!=='历史补充'}
  function flow(list){
    const f={income:0,expense:0,investment:0,net:0}
    for(const r of list){
      const key=bucket(r),n=signed(r)
      f[key]+=key==='expense'?-n:n
      f.net+=n
    }
    return f
  }
  merge()
  const ledger=createLedgerUI({yearOf,bucket,signed,zone:()=>config.book,rows:()=>rows,save,today,fmt,cents,openBackup,fx,rateBar,paintRate})
  function view(f={},create=false){
    inbound={base:combined?currency:'CNY',...f};startNew=create
    if(location.hash==='#ledger')show('#ledger')
    else location.hash='ledger'
  }
  const sum=(list,fn=cents)=>list.reduce((n,r)=>n+fn(r),0)
  const group=(list,field,amount=cents)=>{
    const items=new Map()
    for(const r of list)items.set(r[field],(items.get(r[field])||0)+amount(r))
    return [...items.entries()].sort((a,b)=>b[1]-a[1])
  }
  const yearsList=()=>[...new Set([today().slice(0,4),...active.map(yearOf)])].sort().reverse()
  function yearFilters(y){
    return {year:y,currency:detailCurrency(),status:'已入账',mode:combined?'priced':''}
  }
  function yearView(y,flow=''){view({...yearFilters(y),flow})}
  const codes=()=>[...new Set(['CNY','USD',...rows.map(r=>r.币种).filter(x=>/^[A-Z]{3}$/.test(x))])]
  const opt=(v,l,w)=>'<option value="'+esc(v)+'" '+(v===w?'selected':'')+'>'+esc(l)+'</option>'
  function unit(){
    const selected=combined?'ALL-'+currency:currency
    const usd=page!=='#home'||year>='2026'
    return '<select class="fn-unit" aria-label="报表币种">'+opt('ALL-CNY','折合人民币',selected)+
      (usd?opt('ALL-USD','折合美元',selected):'')+codes().map(c=>opt(c,'仅 '+c,selected)).join('')+'</select>'
  }
  const cash=v=>fmt(v,currency)
  function yearReport(){
    const listed=[]
    let invest=0,total=0
    for(const y of yearsList().reverse()){
      if(combined&&currency==='USD'&&y<'2026')continue
      const period=report.filter(r=>yearOf(r)===y)
      if(!period.length)continue
      const {income,expense,investment:gain,net}=flow(period)
      const baseline=currency==='CNY'?historicYears.find(r=>r.年度===y||y===early&&r.年度.includes('以前')):null
      const parts=Object.fromEntries(group(period.filter(r=>bucket(r)==='investment'),'分类',signed).map(([k,v])=>[k,v/100]))
      const details=baseline?.投资&&Math.round(baseline.投资年度*100)===gain?baseline.投资:parts
      invest+=gain; total+=net
      listed.push({年度:baseline?.年度||y,年份:y,币种:currency,收入年度:income/100,支出年度:-expense/100,年度结余:net/100,
        投资年度:gain/100,投资总计:invest/100,资产总计:total/100,投资:details})
    }
    el('annual-switch').innerHTML=unit()+'<button>查看明细 ↗</button>'
    el('annual-switch').querySelector('select').onchange=e=>{switchUnit(e.target.value);yearReport()}
    el('annual-switch').querySelector('button').onclick=()=>yearView(listed.at(-1)?.年份||'')
    el('annual-note').textContent=listed.length?'结余 = 普通收入 − 净支出 + 投资净收益。点击表格中的年份或金额可查看明细。累计结余仅反映记录的收支。':'暂无该币种的已入账明细。'
    el('annual-fx').innerHTML=combined?rateBar()+pendingNote():''
    if(combined&&currency==='USD')el('annual-note').textContent+=' 美元折算及累计从 2026 年开始。'
    bindRates(el('annual-fx'))
    el('year-rows').closest('.scroll').hidden=!listed.length
    el('year-rows').closest('.scroll').previousElementSibling.hidden=!listed.length
    printAnnual(listed)
    reconciliation(listed)
  }
  function rewardView(){
    const root=el('reward-body')
    const paid=active.filter(r=>r.类型==='收入'&&(r.分类==='银行奖励'||(r.分类==='返现奖励'&&pack.rewards[r.id])))
      .sort((a,b)=>b.日期.localeCompare(a.日期))
    const usd=paid.filter(r=>r.币种==='USD'),other=paid.filter(r=>r.币种!=='USD')
    const quoted=new Map(paid.map(r=>[r.id,fx.quote(r,'CNY')]))
    const missingRate=paid.filter(r=>!quoted.get(r.id))
    const converted=list=>sum(list,r=>quoted.get(r.id)?.value||0)
    const open=list=>view({ids:new Set(list.map(r=>r.id)),base:'CNY'})
    const estimated=usd.filter(r=>r.奖励说明?.includes('估算')).length
    const taxed=usd.filter(r=>pack.rewards[r.id]?.扣税百分比>0)
    const withheld=r=>{
      const receipt=pack.rewards[r.id]
      const grossCents=Math.round(receipt.税前*100)
      return Math.round(grossCents*receipt.扣税百分比/100)
    }
    const stat=(title,value,caption)=>'<button class="box"><small>'+title+'</small><b>'+value+'</b><small>'+caption+'</small></button>'
    root.innerHTML='<div class="stats">'+
      stat('美元到账',fmt(sum(usd),'USD'),usd.length+' 笔'+(estimated?' · 含 '+estimated+' 笔估算':''))+
      stat('全部奖励折合人民币',paid.length>0&&paid.length===missingRate.length?'待折算':fmt(converted(paid)),
        missingRate.length?missingRate.length+' 笔缺汇率，暂未计入':'含全部币种 · '+paid.length+' 笔')+
      stat('已知预扣税',taxed.length?fmt(sum(taxed,withheld),'USD'):'—',taxed.length?'按原凭证 · 已扣除':'暂无预扣税记录')+'</div>'
    root.querySelectorAll('.stats button').forEach((b,i)=>{
      const list=[usd,paid,taxed][i]
      b.disabled=!list.length
      b.onclick=()=>open(list)
    })
    if(!paid.length){root.insertAdjacentHTML('beforeend',empty('暂无已到账奖励'));return}
    function addList(list,title){
      const box=document.createElement('section')
      box.className='box reward-list'
      const missing=list.some(r=>!quoted.get(r.id))
      box.innerHTML='<header><h2>'+title+'</h2><small>'+(missing?'部分待折算':'折合 '+fmt(converted(list)))+'</small></header>'
      for(const r of list){
        const q=quoted.get(r.id),receipt=pack.rewards[r.id]
        const b=document.createElement('button')
        b.className='bonusRow'
        b.dataset.bank=receipt?.银行||r.商户||r.备注||r.分类
        b.dataset.amount=r.金额
        const note=[r.日期]
        if(r.币种!=='CNY')note.push(q?'1 '+r.币种+' ≈ ¥'+q.rate+(q.date!==r.日期?'（'+q.date+'）':q.source==='手填'?'（手填）':''):'待折算')
        const detail=[]
        if(taxed.includes(r)){
          detail.push('税前 '+fmt(Math.round(receipt.税前*100),'USD')+' · 预扣 '+receipt.扣税百分比+'%（'+fmt(withheld(r),'USD')+'）')
          if(receipt.预扣税状态)detail.push(receipt.预扣税状态)
          if(cents(r)!==Math.round(receipt.确认到账*100))detail.push('到账额已修改，税款沿用原凭证')
        }
        if(r.奖励说明)detail.push(r.奖励说明)
        b.innerHTML='<span><strong>'+esc(r.商户||r.备注||r.分类)+'</strong><small>'+esc(note.join(' · '))+'</small>'+
          (detail.length?'<small>'+esc(detail.join(' · '))+'</small>':'')+'</span>'+
          '<span><b class="gain">'+(r.奖励说明?.includes('估算')?'≈ ':'')+fmt(cents(r),r.币种)+'</b><small>'+
          (r.币种!=='CNY'&&q?fmt(q.value)+' · ':'')+'已到账 ↗</small></span>'
        b.onclick=()=>open([r])
        box.append(b)
      }
      root.append(box)
      return [...box.querySelectorAll('.bonusRow')]
    }
    if(usd.length)buildRewardDial(addList(usd,'美元奖励与返现'))
    if(other.length)addList(other,other.every(r=>r.币种==='CNY')?'人民币奖励':'其他币种奖励')
  }
  const colors=['#4976f4','#21bca8','#a384fa','#ffac5c','#fc7f91','#86afd2','#8190aa']
  const pad=i=>String(i).padStart(2,'0')
  const textNum=n=>n.toLocaleString('en-US')
  const section=(title,action,body,cls='')=>'<section class="box fn-box '+cls+'"><header><h2>'+title+'</h2>'+action+'</header>'+body+'</section>'
  const link=(to,label)=>'<button class="fn-link" data-go="'+to+'">'+label+' ↗</button>'
  const empty=title=>'<div class="fn-empty">'+title+'</div>'
  const firstMonth=()=>today().slice(0,7)
  function periodData(list){
    const periods=[]
    const prefix=month?year+'-'+month:year
    const end=month?new Date(Date.UTC(+year,+month,0)).getUTCDate():12
    let total=0
    for(let i=1;i<=end;i++){
      const part=prefix+'-'+pad(i)
      if(part>today()&&!list.some(r=>r.日期.startsWith(part)))break
      const inside=list.filter(r=>r.日期.startsWith(part))
      const f=flow(inside)
      total+=f.net
      periods.push({...f,part,total,n:inside.length,label:month?i+'日':i+'月'})
    }
    return periods
  }
  function curve(series){
    const values=series.map(o=>o.total)
    const lo=Math.min(...values,0),hi=Math.max(...values,0)
    const pts=values.map((n,i)=>[20+616*(i/Math.max(1,values.length-1)),15+93*(hi-n)/(hi-lo||1)])
    if(!pts.length)return ''
    const d=pts.map(([x,y],i)=>i?'L'+x+','+y:'M'+x+','+y).join(' ')
    const step=month?Math.ceil(pts.length/8):1
    return '<svg class="fn-curve" viewBox="0 0 656 149" role="group" aria-label="累计结余走势，选择节点查看该期流水">'+
      '<defs><linearGradient id="fnfill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8ff6ff" stop-opacity=".37"/><stop offset="1" stop-color="#8ff6ff" stop-opacity="0"/></linearGradient></defs>'+
      [15,46,77,108].map(y=>'<path d="M20 '+y+'H636" stroke="#ffffff30" stroke-dasharray="4 6"/>').join('')+
      '<path fill="url(#fnfill)" d="'+d+' L'+pts.at(-1)[0]+' 126H20Z"/><path d="'+d+'" fill="none" stroke="#9efbff" stroke-width="3" stroke-linejoin="round" class="fn-stroke" pathLength="1"/>'+
      pts.map(([x,y],i)=>{
        const o=series[i],w=Math.min(40,616/(pts.length-1||1))
        return '<g tabindex="0" role="button" data-pt="'+i+'" aria-label="'+o.label+'累计结余 '+cash(o.total)+'"><rect x="'+(x-w/2)+'" y="0" width="'+w+'" height="145" rx="7" fill="transparent"/><circle cx="'+x+'" cy="'+y+'" r="'+(i===pts.length-1?5:3.4)+'" stroke="#bbffff" stroke-width="2" fill="#3469cc"/>'+
        (i%step===0?'<text x="'+x+'" y="143" text-anchor="middle" fill="#e1ebff">'+o.label+'</text>':'')+'</g>'
      }).join('')+'</svg>'
  }
  function hero(list,series){
    const f=flow(list)
    return '<section class="box fn-hero">'+
      '<header><span>'+(month?+month+' 月结余':'年度结余')+' · '+currency+'</span>'+link('detail',textNum(list.length)+' 项明细')+'</header>'+
      '<div class="fn-value">'+(list.length?cash(f.net):'—')+'</div>'+
      '<div class="fn-duo">'+[['普通收入',f.income,'income','↙'],['净支出',f.expense,'expense','↗'],['投资净收益',f.investment,'investment','∿']].map(([name,v,k,arrow])=>'<button data-flow="'+k+'"><span><i>'+arrow+'</i>'+name+'</span><b>'+(list.length?cash(v):'—')+'</b></button>').join('')+'</div>'+
      (list.length?'<div id="fn-readout" aria-live="polite"></div>'+curve(series):empty('这段时间暂无 '+currency+' 已入账流水'))+'</section>'
  }
  function ring(list){
    const spend=list.filter(spending),groups=group(spend,'分类'),total=sum(spend)
    if(!total)return section('支出结构',link('out','查看支出'),empty('暂无支出'))
    const n=groups.length>6?5:6,pieces=groups.slice(0,n)
    if(groups.length>n)pieces.push(['其余 '+(groups.length-n)+' 类',sum(groups.slice(n),x=>x[1])])
    let a=0
    const arcs=pieces.map(([k,v],i)=>{
      const p=v/total*100
      const arc='<circle r="80" cx="104" cy="104" pathLength="100" transform="rotate(-90 104 104)" stroke="'+colors[i]+'" stroke-dasharray="'+Math.max(.04,p-(p===100?0:Math.min(.65,p/3)))+' 100" stroke-dashoffset="'+(-a)+'" data-cat="'+i+'"/>'
      a+=p;return arc
    })
    return section('支出结构','<button id="fn-expand" class="fn-link">全部 '+groups.length+' 类 ↓</button>',
      '<div class="fn-composition"><div class="fn-ring"><svg viewBox="0 0 208 208" stroke-width="29" fill="none" aria-hidden="true">'+arcs.join('')+'</svg><div id="fn-center"></div></div><div class="fn-legend">'+pieces.map(([k,v],i)=>'<button data-cat="'+i+'" style="--cat:'+colors[i]+'"><i></i><span>'+esc(k)+'</span><b>'+cash(v)+'</b></button>').join('')+'</div></div>'+
      '<div class="fn-caption">按实际支出原额统计，不含投资、退款和年度补充。</div><div id="fn-all" hidden>'+groups.map(([k,v])=>'<button data-filter="'+esc(k)+'"><span>'+esc(k)+'</span><b>'+cash(v)+'　'+(v/total*100).toFixed(1)+'%</b></button>').join('')+'</div>','fn-compo')
  }
  function chart(series){
    const high=Math.max(1,...series.map(o=>Math.max(o.income,Math.abs(o.expense))))
    return section(month?'每日收支':'逐月收支','<span class="fn-key">收入　<i></i> 净支出</span>',
      '<div id="fn-dual-read"></div><div class="fn-bars">'+series.map((o,i)=>'<button data-pt="'+i+'" aria-label="'+o.label+' 收入 '+cash(o.income)+' 净支出 '+cash(o.expense)+'"><span>'+
        [o.income,o.expense].map(n=>'<i style="height:'+Math.abs(n)/high*100+'%;'+(n<0?'background:var(--green)':'')+'"></i>').join('')+
        '</span><small>'+(month?(i%Math.ceil(series.length/9)===0?i+1:''):o.label)+'</small></button>').join('')+'</div>','fn-months')
  }
  function lists(list){
    const income=list.filter(r=>bucket(r)==='income'),t=sum(income,signed)
    const inc=group(income,'分类',signed)
    const byIncome=inc.map(([k,v])=>'<button data-revenue="'+esc(k)+'"><span>'+esc(k)+'</span><i><i style="width:'+(Math.min(100,Math.max(0,v/Math.max(1,t)*100)))+'%"></i></i><b>'+cash(v)+'</b></button>').join('')
    const top=list.filter(spending).sort((a,b)=>cents(b)-cents(a)).slice(0,5)
    const major=top.map(r=>'<button data-day="'+r.日期+'" data-which="'+esc(r.分类)+'"><small>'+r.日期.slice(5)+'</small><span>'+esc(r.备注||r.商户||r.分类)+'</span><em>'+esc(r.分类)+'</em><b>'+cash(cents(r))+'</b></button>').join('')
    return section('收入来源',link('income','查看收入'),'<div class="fn-incomes">'+(byIncome||empty('暂无收入'))+'</div>')+
      section('大额支出 · 前五笔',link('out','全部支出'),'<div class="fn-events">'+(major||empty('暂无支出'))+'</div>')
  }
  function breakdown(){
    const thisYear=report.filter(r=>r.日期.startsWith(year+'-'))
    if(!thisYear.length)return ''
    const columns=['月份','普通收入','净支出','投资净收益','学费及住房押金','扣除两项后结余','实际结余']
    const table=Array.from({length:12},(_,i)=>pad(i+1)).map(m=>{
      const start=year+'-'+m
      const items=thisYear.filter(r=>r.日期.startsWith(start))
      if(!items.length)return ''
      const f=flow(items)
      const special=-sum(items.filter(r=>['学费','住房押金'].includes(r.分类)&&r.类型!=='收入'),signed)
      return '<tr><td><button class="fn-link" data-month="'+m+'">'+m+' 月'+(start===firstMonth()?' · 至今':'')+' ↗</button></td>'+
        [f.income,f.expense,f.investment,special,f.net+special,f.net].map((x,i)=>'<td class="'+(i<3?'':x<0?'loss':'gain')+'">'+cash(x)+'</td>').join('')+'</tr>'
    }).join('')
    return '<details class="fn-analysis"><summary>'+year+' 年逐月对账 · '+currency+'</summary><p>扣除两项后结余 = 实际结余 + 当月学费和住房押金净支出。此表只计有具体日期的记录，年度补充项不分摊到月份。</p><div class="scroll"><table><thead><tr>'+
      columns.map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody>'+table+'</tbody></table></div></details>'
  }
  function budgeting(){
    const end=month&&year+'-'+month<firstMonth()?year+'-'+month:year<today().slice(0,4)?(+year+1)+'-01':firstMonth()
    const [y,m]=end.split('-').map(Number)
    const prior=[3,2,1].map(n=>new Date(Date.UTC(y,m-1-n,1)).toISOString().slice(0,7))
    if(missing.some(r=>prior.includes(r.日期.slice(0,7)))||combined&&currency==='USD'&&prior[0]<'2026-01')
      return section('收支试算','',empty('前三个完整月的汇率不全，暂不测算。'),'fn-budget')
    const months=prior.map(p=>report.filter(r=>r.日期.startsWith(p)))
    if(months.some(list=>!list.length))return section('收支试算','',empty('上三个完整月的明细不足，暂不测算。'),'fn-budget')
    const history=months.flat().filter(r=>bucket(r)!=='investment')
    const oneTime=['学费','住房押金']
    const variable=['餐饮','娱乐','服饰','美容','数字订阅']
    const avg=fn=>Math.round(sum(history.filter(fn))/3)
    const out=r=>r.类型==='支出'
    const spent=avg(r=>out(r)&&!oneTime.includes(r.分类))-avg(r=>r.类型==='退款'&&!oneTime.includes(r.分类))
    const adjustable=avg(r=>out(r)&&variable.includes(r.分类))
    const dining=avg(r=>out(r)&&r.分类==='餐饮')
    const earned=avg(r=>r.类型==='收入'&&r.分类==='工资')
    const total=avg(r=>r.类型==='收入')
    const sub=group(history.filter(r=>out(r)&&variable.includes(r.分类)),'分类')
    const bonus=avg(r=>r.类型==='收入'&&r.分类==='银行奖励')
    const pct=total?Math.round(earned/total*100):0
    const range=prior[0]+' 至 '+prior[2]
    const tips=variable.map(k=>{
      const v=months.map(list=>sum(list.filter(r=>out(r)&&r.分类===k)))
      return [k,Math.round((v[0]+v[1]+v[2])/3),...v]
    }).filter(pair=>pair[1]).sort((a,b)=>b[1]-a[1])
    const detail='<details class="fn-tip"><summary>分项支出与每月目标</summary><div class="scroll"><table><thead><tr><th>类别</th>'+
      prior.map(p=>'<th>'+Number(p.slice(-2))+' 月</th>').join('')+'<th>试算上限</th></tr></thead><tbody>'+
      tips.map(([k,v,...values])=>'<tr><td>'+esc(k)+'</td>'+values.map(n=>'<td>'+cash(n)+'</td>').join('')+'<td data-avg="'+v+'"></td></tr>').join('')+'</tbody></table></div></details>'
    return section('收支试算','<small>'+range+' · '+currency+'</small>',
      '<div class="fn-metrics"><div><small>月均普通收入</small><b>'+cash(total)+'</b></div><div><small>月均支出¹</small><b>'+cash(spent)+'</b></div><div><small>弹性消费月均</small><b>'+cash(adjustable)+'</b></div></div>'+
      '<p>¹ 支出剔除学费和住房押金。工资占比 '+(total?pct+'%':'—')+'，银行奖励月均 '+cash(bonus)+'。</p>'+
      '<div class="fn-sim"><label>预计每月固定收入 <input id="fn-earning" type="number" step="0.01" min="0" max="999999999" placeholder="填写预计收入" value="'+(earned?(earned/100).toFixed(2):'')+'"></label><label>弹性消费减少 <b id="fn-rate">10%</b><input type="range" aria-label="弹性消费减少比例" id="fn-limit" value="10" min="0" max="50" step="5"></label></div>'+
      '<div id="fn-impact" data-spent="'+spent+'" data-dining="'+dining+'" data-flex="'+adjustable+'"></div>'+
      '<small>弹性消费按餐饮、娱乐、服饰、美容和数字订阅估算。'+(sub.length?'最大项为'+esc(sub[0][0])+'，月均 '+cash(Math.round(sub[0][1]/3))+'。':'')+'调整仅用于试算。</small>'+detail,'fn-budget')
  }
  function simulate(){
    const out=el('fn-impact')
    if(!out)return
    const pct=+el('fn-limit').value,revenue=el('fn-earning')
    el('fn-rate').textContent=pct+'%'
    for(const cell of document.querySelectorAll('#home [data-avg]'))cell.textContent=cash(Math.round(+cell.dataset.avg*(1-pct/100)))
    if(!revenue.checkValidity()){out.textContent='请填入非负月收入。';return}
    const saving=Math.round(+out.dataset.flex*pct/100),target=Number(out.dataset.spent)-saving
    const gap=target-Math.round(+revenue.value*100)
    out.innerHTML='每月可省 <b>'+cash(saving)+'</b>　'+(!revenue.value?'收支平衡需月收入 ':gap>0?'每月还需增收 ':'预计每月结余 ')+'<b>'+cash(Math.abs(gap))+'</b>'+
      (+out.dataset.dining?'<br>按同一比例，餐饮可控制在每月 '+cash(Math.round(+out.dataset.dining*(1-pct/100)))+' 左右。':'')
  }
  function overview(){
    const root=el('home')
    if(!yearsList().includes(year))year=today().slice(0,4)
    if(year<'2026'&&combined&&currency==='USD')switchUnit('ALL-CNY')
    const current=report.filter(r=>yearOf(r)===year&&(!month||r.日期.slice(5,7)===month))
    const seq=periodData(current)
    const filters={...yearFilters(year),month}
    const needs=rows.filter(r=>r.状态==='待确认').length
    const scope=month?year+' 年 '+Number(month)+' 月':year===early?'2018 年以前':year+' 年'
    const adj=current.filter(r=>r.来源==='历史补充')
    const status=needs?'<button class="fn-link" data-go="review">'+needs+' 笔待确认 ↗</button>':''
    const caption=(combined?'交易日折算':'仅原币')+' · '+currency+'　'+zoneName(config.book)+' '+today().replaceAll('-','.')
    const notes=adj.length?'<button class="adj-callout" data-go="adjustments">含 '+adj.length+' 项年度补充，结余影响 '+cash(sum(adj,signed))+' · 月度图不含补充 ↗</button>':''
    root.innerHTML='<div class="fn-title"><div><h1>财务总览</h1><div class="fn-top-note"><small>'+caption+'</small>'+status+'</div></div><div class="fn-tools">'+
      '<select aria-label="总览年份" id="fn-year">'+yearsList().map(y=>opt(y,y===early?'2018 年以前':y+' 年',year)).join('')+'</select>'+
      '<select aria-label="总览月份" id="fn-month">'+opt('','全年',month)+Array.from({length:12},(_,i)=>opt(pad(i+1),(i+1)+' 月',month)).join('')+'</select>'+unit()+'<button class="fn-main" data-go="new">＋ 记一笔</button></div></div>'+
      (combined?rateBar()+pendingNote(month?year+'-'+month:year):'')+
      (!edits?'<p class="loss">浏览器存储不可用，当前仅显示文件数据。</p>':'')+
      notes+'<div class="fn-layout">'+hero(current,seq)+ring(current)+'</div>'+metrics(current)+
      '<div class="fn-layout fn-bottom">'+chart(seq)+insights()+lists(current)+'</div>'+
      (month?'':breakdown())+'<details class="fn-analysis fn-try"><summary>收支试算 · 近三个月</summary>'+budgeting()+'</details>'
    bindRates(root)
    root.querySelectorAll('[data-insight]').forEach(btn=>btn.onclick=()=>view({...pack.advice.items[+btn.dataset.insight].filter,base:'CNY'}))
    const choose=(selector,cb)=>{root.querySelector(selector).onchange=e=>{cb(e.target.value);overview()}}
    choose('#fn-year',y=>year=y);choose('#fn-month',m=>month=m);choose('.fn-unit',switchUnit)
    if(el('fn-impact')){
      const key='finance-scenario-v1:'+(combined?'ALL-':'')+currency
      try{
        const saved=JSON.parse(bookStore.getItem(key)||(combined?bookStore.getItem('finance-scenario-v1:'+currency):null))
        if(saved){el('fn-earning').value=saved.income;el('fn-limit').value=saved.rate}
      }catch{}
      el('fn-earning').oninput=el('fn-limit').oninput=()=>{
        simulate()
        try{bookStore.setItem(key,JSON.stringify({income:el('fn-earning').value,rate:el('fn-limit').value}))}catch{}
      }
      simulate()
    }
    for(const b of root.querySelectorAll('[data-month]'))b.onclick=()=>view({...filters,month:b.dataset.month})
    function read(i){
      const row=seq[i];if(!row)return
      if(el('fn-readout'))el('fn-readout').textContent=scope+' · '+row.label+(today().startsWith(row.part)?'至今':'')+'累计 '+cash(row.total)
      el('fn-dual-read').textContent=row.label+'　收入 '+cash(row.income)+'　净支出 '+cash(row.expense)
      for(const b of root.querySelectorAll('[data-pt]'))b.classList.toggle('fn-lit',+b.dataset.pt===i)
    }
    read(seq.length-1)
    for(const b of root.querySelectorAll('[data-pt]')){
      const i=+b.dataset.pt
      b.onfocus=b.onpointerenter=()=>read(i)
      b.onclick=()=>view({...filters,month:month||pad(i+1),q:month?seq[i].part:''})
      if(b.tagName==='g')b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();b.onclick()}}
    }
    const costs=current.filter(spending),parts=group(costs,'分类'),total=sum(costs)
    if(total){
      function focus(i){
        const other=parts.length>6&&i===5
        const n=other?sum(parts.slice(5),p=>p[1]):parts[i][1]
        el('fn-center').innerHTML='<b>'+(n/total*100).toFixed(1)+'%</b><span>'+esc(other?'其他支出':parts[i][0])+'</span>'
        for(const b of root.querySelectorAll('[data-cat]'))b.classList.toggle('fn-lit',+b.dataset.cat===i)
      }
      focus(0)
      for(const b of root.querySelectorAll('[data-cat]')){
        const i=+b.dataset.cat
        b.onpointerenter=b.onfocus=()=>focus(i)
        b.onclick=()=>{if(i===5&&parts.length>6)el('fn-expand').click();else view({...filters,type:'支出',category:parts[i][0],flow:'expense'})}
      }
      el('fn-expand').onclick=()=>{
        const all=el('fn-all')
        all.hidden=!all.hidden
        el('fn-expand').textContent=all.hidden?'全部 '+parts.length+' 类 ↓':'收起 ↑'
        root.querySelector('.fn-composition').hidden=!all.hidden
      }
    }
    for(const b of root.querySelectorAll('[data-go],[data-flow],[data-revenue],[data-filter],[data-day]')){
      const d=b.dataset
      b.onclick=()=>{
        if(d.go==='#checks'){el('now').click();location.hash='checks';return}
        if(d.go==='new')return view({currency:detailCurrency()},true)
        if(d.day)return view({...filters,q:d.day,category:d.which,type:'支出',flow:'expense'})
        if(d.go==='adjustments')return view({...filters,source:'历史补充'})
        if(d.revenue||d.filter)return view({...filters,flow:d.revenue?'income':'expense',type:d.revenue?'':'支出',category:d.revenue||d.filter})
        if(d.flow)return view({...filters,flow:d.flow})
        view(({changes:{changed:true},review:{status:'待确认'},income:{...filters,flow:'income'},out:{...filters,type:'支出',flow:'expense'}})[d.go]||filters)
      }
    }
  }
  function show(hash,refreshing=false){
    page=hash
    if(page!=='#ledger'){ledger.close();document.querySelector('.fn-backup')?.close()}
    if(page==='#ledger'){
      if(refreshing)ledger.refresh()
      else ledger.show(inbound||{})
      paintRate()
      if(startNew)el('ld-new').click()
      inbound=null; startNew=false
    }
    if(page==='#home')overview()
    if(page==='#investments')yearReport()
    if(page==='#rewards')rewardView()
  }
  let previousYear=today().slice(0,4)
  function refresh(){
    if(year===previousYear)year=today().slice(0,4)
    previousYear=today().slice(0,4)
    edits=read();merge();show(page,true);fx.sync()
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
  return {view,show,refresh,yearView}
})()
