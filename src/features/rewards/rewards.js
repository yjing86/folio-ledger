  // Use the working ledger for amounts, currencies and status. Receipts supply bank and tax details.
  const bankAliases=[
    [/^(?:bank of america|bofa|boa\b|美国银行|美银)/i,'Bank of America'],
    [/^(?:(?:jp\s*morgan\s*)?chase\b|大通银行)/i,'Chase'],
    [/^(?:u\.?\s*s\.?\s*bank\b|美国合众银行)/i,'U.S. Bank'],
    [/^(?:hsbc\b|汇丰|滙豐)/i,'汇丰 HSBC'],
    [/^(?:american express|amex\b|美国运通)/i,'American Express'],
    [/^(?:citi(?:bank)?\b|花旗银行)/i,'Citi'],
    [/^(?:capital one\b)/i,'Capital One'],
    [/^(?:wells fargo\b|富国银行)/i,'Wells Fargo'],
    [/^(?:招商银行|招行|cmb\b)/i,'招商银行'],
    [/^(?:中国银行|中行|boc\b)/i,'中国银行'],
    [/^(?:za bank\b|众安银行)/i,'ZA Bank']
  ]
  function bankOf(r){
    const named=pack.rewards[r.id]?.银行
    const merchant=r.商户?.trim()||''
    const listed=(named||merchant).trim()
    const match=bankAliases.find(([re])=>re.test(listed))
    if(match)return match[1]
    if(named)return named
    const first=merchant.split(/\s*[·｜|／]\s*/)[0]
    const bank=first.match(/^(.{1,18}?(?:银行|銀行)|.{1,40}?\bbank\b)/i)
    if(bank)return bank[1]
    if(r.分类==='银行奖励'&&first&&!/^(开户|办卡|开卡|银行|信用卡|现金)?(奖励|返现)$/.test(first))return first
    return '未标明银行'
  }
  function isBankReward(r){
    return r.类型==='收入'&&(r.分类==='银行奖励'||
      (r.分类==='返现奖励'&&(!!pack.rewards[r.id]||bankOf(r)!=='未标明银行')))
  }
  function rewardSummary(list,base){
    const byBank=new Map(),native=new Map(),taxes=[],missing=[]
    let total=0,estimated=0
    for(const row of list){
      const receipt=pack.rewards[row.id],bank=bankOf(row)
      const q=fx.quote(row,base)
      if(!byBank.has(bank))byBank.set(bank,{bank,total:0,items:[],missing:0})
      const group=byBank.get(bank)
      if(q){total+=q.value;group.total+=q.value}
      else{missing.push(row);group.missing++}
      if(!native.has(row.币种))native.set(row.币种,[])
      native.get(row.币种).push(row)
      if(row.奖励说明?.includes('估算'))estimated++
      let tax=null
      if(receipt?.扣税百分比>0&&receipt.税前>0){
        const code=receipt.币种,gross=Math.round(receipt.税前*100)
        const amount=Math.round(gross*receipt.扣税百分比/100)
        // Keep the original withholding separate from net income, even after the payment is edited.
        const taxRow={日期:row.日期,币种:code,金额:(amount/100).toFixed(2),汇率:code===row.币种?row.汇率:''}
        tax={row,code,gross,amount,quote:fx.quote(taxRow,base)}
        taxes.push(tax)
      }
      group.items.push({row,q,receipt,tax})
    }
    const groups=[...byBank.values()].sort((a,b)=>b.total-a.total||a.bank.localeCompare(b.bank,'zh-CN'))
    return {groups,native,taxes,total,estimated,missing}
  }

  let rewardYear='',rewardBank=''
  function saveRewardView(){
    viewPrefs.save('rewards.year',rewardYear,firstMonth())
    viewPrefs.save('rewards.bank',rewardBank,firstMonth())
  }
  function rewardView(){
    const root=el('reward-body'),tools=el('reward-tools')
    const eligible=active.filter(isBankReward).sort((a,b)=>b.日期.localeCompare(a.日期))
    const years=[...new Set(eligible.map(yearOf))]
    if(!years.includes(rewardYear))rewardYear=''
    const scope=eligible.filter(r=>(!rewardYear||yearOf(r)===rewardYear)&&(combined||r.币种===currency))
    const paid=scope.filter(r=>!combined||currency==='CNY'||yearOf(r)>='2026')
    const excluded=scope.length-paid.length
    const base=currency
    const {groups,native,taxes,total,estimated,missing}=rewardSummary(paid,base)
    const compare=groups.length>1
    const showDial=groups.filter(g=>g.total>0).length>1
    if(!compare||!groups.some(g=>g.bank===rewardBank))rewardBank=''
    const open=rows=>view({ids:new Set(rows.map(r=>r.id)),base})
    const display=(n,size,absent)=>absent&&size===absent?'待折算':fmt(n,base)
    const missingTax=taxes.filter(t=>!t.quote).length
    const taxAmount=sum(taxes,t=>t.quote?.value??0)
    const receiptAmounts=new Map()
    for(const t of taxes)receiptAmounts.set(t.code,(receiptAmounts.get(t.code)||0)+t.amount)
    const taxOriginal=[...receiptAmounts].map(([code,value])=>fmt(value,code)).join(' · ')
    const previousFocus=tools.contains(document.activeElement)?document.activeElement.getAttribute('aria-label'):null
    const wasOpen=root.querySelector('.fx-info')?.open
    tools.innerHTML='<select aria-label="奖励年份">'+opt('','全部年份',rewardYear)+years.map(y=>opt(y,y+' 年',rewardYear)).join('')+
      '</select>'+unit()+'<button class="fn-main">查看明细 ↗</button>'
    tools.querySelector('select').onchange=e=>{rewardYear=e.target.value;rewardBank='';saveRewardView();rewardView()}
    tools.querySelector('.fn-unit').onchange=e=>{selectUnit(e.target.value);rewardView();saveRewardView()}
    tools.querySelector('button').disabled=!paid.length
    if(previousFocus)tools.querySelector('[aria-label="'+previousFocus+'"]')?.focus({preventScroll:true})
    if(!paid.length){
      tools.querySelector('button').onclick=null
      root.innerHTML='<section class="box">'+empty(excluded?'非人民币折算从 2026 年开始，请选择原币或人民币。':eligible.length?'当前筛选没有到账奖励':'暂无已到账奖励')+'</section>'
      if(eligible.length){
        const reset=document.createElement('button')
        reset.className='fn-link';reset.textContent='查看全部年份和币种'
        reset.onclick=()=>{rewardYear='';rewardBank='';saveRewardView();selectUnit('ALL-CNY');rewardView()}
        root.querySelector('.fn-empty').append(reset)
      }
      return
    }
    const stats=[paid.length+' 笔到账',groups.length+(groups.some(g=>g.bank==='未标明银行')?' 个分组':' 家银行')]
    if(estimated)stats.push('含 '+estimated+' 笔估算')
    const originals=[...native].sort((a,b)=>b[1].length-a[1].length)
    const showNative=originals.length>1||originals[0]?.[0]!==base||missing.length>0
    const nativeRows=originals.map(([code,rows])=>'<button class="rw-native"><span>'+esc(code)+' <small>'+rows.length+' 笔</small></span><b>'+esc(fmt(sum(rows),code))+'</b></button>').join('')
    const taxesHelp=missingTax?missingTax+' 笔税款待折算':
      (taxes.some(t=>t.code!==base)?'原币 '+taxOriginal+' · ':'')+'按凭证，已扣除'
    const comparison=compare?'<section class="box rw-banks"><header><h2>银行分布</h2>'+
      (showDial?'<small>按净到账占比</small>':'')+'</header><div class="rw-body">'+
      (showDial?'<div class="wheelPanel"></div>':'')+'<div class="rw-legend"></div></div></section>':''
    root.innerHTML='<section class="rw-summary box" aria-label="奖励汇总">'+
      '<button class="rw-net"><span>'+(missing.length?'已折算净到账':'净到账合计')+' · '+base+'</span>'+
      '<b>'+display(total,paid.length,missing.length)+'</b><small>'+stats.join(' · ')+'</small></button>'+
      (showNative?'<div class="rw-raw"><span>原币到账</span>'+nativeRows+'</div>':'')+
      (taxes.length?'<button class="rw-tax"><span>已预扣税 · '+base+'</span><b>'+
        display(taxAmount,taxes.length,missingTax)+'</b><small>'+esc(taxesHelp)+'</small></button>':'')+'</section>'+
      (excluded?'<p>非人民币折算从 2026 年开始，另有 '+excluded+' 笔早期奖励可切换到人民币或原币查看。</p>':'')+
      (missing.length?'<button class="rw-missing">'+missing.length+' 笔缺少 '+base+' 汇率，未计入折算合计和占比。查看明细 ↗</button>':'')+
      '<div class="rewardLayout">'+comparison+
      '<section class="box rw-list"><header><h2>到账明细</h2><button class="fn-link" id="rw-reset"></button></header>'+
      '<div id="rw-groups"></div></section></div>'+(combined?rateBar():'')
    root.querySelector('.rw-net').onclick=()=>open(paid)
    root.querySelectorAll('.rw-native').forEach((b,i)=>b.onclick=()=>open(originals[i][1]))
    if(taxes.length)root.querySelector('.rw-tax').onclick=()=>open(taxes.map(t=>t.row))
    if(missing.length)root.querySelector('.rw-missing').onclick=()=>open(missing)
    if(combined){
      if(wasOpen)root.querySelector('.fx-info').open=true
      paintRate()
    }
    const colors=['var(--fn-blue)','var(--fn-teal)','var(--violet)','var(--amber)','var(--red)','#418dba','#b97396']
    const legend=root.querySelector('.rw-legend'),sections=el('rw-groups'),reset=el('rw-reset')
    const groupAmount=g=>display(g.total,g.items.length,g.missing)
    const share=g=>total&&g.missing<g.items.length?(g.total/total*100).toFixed(1)+'%':'—'
    const rowsOf=g=>g.items.map(item=>item.row)
    function line({row,q,receipt,tax},bank){
      const b=document.createElement('button')
      b.className='bonusRow'
      const notes=[row.日期]
      if(row.币种!==base&&q){
        const rate=Number(q.rate).toLocaleString('en-US',{maximumSignificantDigits:7})
        notes.push('1 '+row.币种+' ≈ '+rate+' '+base)
        if(q.source.startsWith('手填'))notes.push('手填')
        if(q.date!==row.日期)notes.push('牌价 '+q.date)
      }
      const details=[]
      if(tax){
        details.push('税前 '+fmt(tax.gross,tax.code)+' · 预扣 '+receipt.扣税百分比+'%（'+fmt(tax.amount,tax.code)+'）')
        if(receipt.预扣税状态)details.push(receipt.预扣税状态)
        if(row.币种!==tax.code||cents(row)!==Math.round(receipt.确认到账*100))details.push('到账已修改，税款沿用原凭证')
      }
      if(row.奖励说明)details.push(row.奖励说明)
      const merchant=(row.商户||'').trim()
      const title=merchant.includes('·')?merchant.split('·').slice(1).join('·').trim():
        merchant&&merchant!==bank?merchant:receipt?.项目||row.分类
      const amount=fmt(cents(row),row.币种)
      b.innerHTML='<span><strong>'+esc(title||row.分类)+'</strong><small>'+esc(notes.join(' · '))+'</small>'+
        (details.length?'<small>'+esc(details.join(' · '))+'</small>':'')+'</span><span>'+
        '<b class="gain">'+(row.奖励说明?.includes('估算')?'≈ ':'')+esc(amount)+'</b><small>'+
        (row.币种===base?'原币到账':q?'≈ '+fmt(q.value,base):'待折算')+'</small></span>'+
        '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="m6 3 5 5-5 5"/></svg>'
      b.onclick=()=>open([row])
      return b
    }
    groups.forEach((g,i)=>{
      const color=colors[i%colors.length]
      if(legend){
        const b=document.createElement('button')
        b.className='rw-bank';b.style.setProperty('--bank-color',color)
        const detail=showDial?' · '+share(g):g.missing?' · 待折算':''
        b.innerHTML='<i></i><span>'+esc(g.bank)+'<small>'+g.items.length+' 笔'+detail+'</small></span><b>'+groupAmount(g)+'</b>'
        b.onclick=()=>pick(i)
        legend.append(b)
      }
      const section=document.createElement('section'),head=document.createElement('button')
      section.style.setProperty('--bank-color',color)
      head.className='rw-bank-head'
      head.innerHTML='<i></i><strong>'+esc(g.bank)+'</strong><small>'+g.items.length+' 笔'+(g.missing?' · '+g.missing+' 笔待折算':'')+'</small><b>'+groupAmount(g)+' ↗</b>'
      head.onclick=()=>open(rowsOf(g))
      section.append(head,...g.items.map(item=>line(item,g.bank)))
      sections.append(section)
    })
    const chart=showDial?buildRewardDial(root.querySelector('.wheelPanel'),groups,legend.children,base,fmt,pick):null
    function selectBank(){
      const selected=groups.findIndex(g=>g.bank===rewardBank)
      groups.forEach((g,i)=>{
        legend?.children[i].setAttribute('aria-pressed',String(i===selected))
        sections.children[i].hidden=selected>=0&&selected!==i
      })
      const jump=tools.querySelector('button')
      jump.textContent=selected>=0?'本行明细 ↗':'查看明细 ↗'
      jump.onclick=()=>open(selected>=0?rowsOf(groups[selected]):paid)
      reset.hidden=selected<0
      reset.textContent='显示全部银行'
      reset.disabled=selected<0
      chart?.(selected)
    }
    function pick(i){
      rewardBank=groups[i]?.bank===rewardBank?'':groups[i]?.bank||''
      saveRewardView()
      selectBank()
      motion(sections,[{opacity:.45,translate:'0 4px'},{opacity:1,translate:'0 0'}],180)
    }
    reset.onclick=()=>pick(-1)
    selectBank()
  }
