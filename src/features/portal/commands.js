// Keep matching local and deterministic. Only explicit navigation can open a private record.
function rankCommands(items,query){
  const normalize=value=>value.normalize('NFKC').toLowerCase().trim()
  const q=normalize(query)
  if(!q)return items
  const terms=q.split(/\s+/)
  return items.map(item=>{
    const [title,info,,,aliases='']=item
    const label=normalize(title),tags=normalize(aliases).split(/\s+/)
    const fields=[label,...tags,normalize(info)]
    const score=terms.every(t=>fields.some(value=>value.includes(t)))?
      label===q?0:tags.includes(q)?1:label.startsWith(q)?2:label.includes(q)?3:4:Infinity
    return {item,score}
  }).filter(entry=>Number.isFinite(entry.score)).sort((a,b)=>a.score-b.score).map(entry=>entry.item)
}

const folioCommands=(()=>{
  function openChecks(panel){
    document.getElementById('now').click()
    if(panel)document.querySelector('#jump button[data-panel="'+panel+'"]').click()
    if(location.hash==='#checks')window.scrollTo(0,0)
    else location.hash='checks'
  }
  function openLedger(query){
    finance.view(query)
    window.scrollTo(0,0)
  }
  const items=[
    ['记一笔','新增收入或支出',()=>finance.view({},true),'ledger','记账 记帐 新增 添加 消费 收入 支出'],
    ['记一餐','饮食与照片',()=>healthView.newMeal(),'health','拍照 吃饭 记餐 营养'],
    ['本月明细','本月的交易和计划',()=>{
      const [year,month]=today().split('-')
      openLedger({year,month})
    },'ledger','这个月 当月 流水'],
    ['待确认交易','核对尚未入账的明细',()=>openLedger({status:'待确认'}),'ledger','未入账 待确认'],
    ['邮件日程','预约、截止与在线测评',()=>mailView.open('calendar'),'mail','日历 行程 calendar 约会'],
    ['信用账户还款','当前还款周期',()=>openChecks('payments'),'checks','还款 账单 信用卡还款'],
    ['账户费用','本期年费与月费',()=>openChecks('fees'),'checks','年费 月费 管理费 免年费'],
    ...categoryTasks.map(task=>[task[2],'每月 1 日 · 返现选类',()=>{document.getElementById('pending').checked=false;openChecks('categoryChecks')},'checks','权益 选类 选择类别 cashback']),
    ['今日','每日简报与待办','#today','today','首页 主页 日报 任务'],
    ['财务总览','结余与支出结构','#home','home','收支 分析 预算 汇率'],
    ['交易明细','筛选、补录和导出','#ledger','ledger','流水 账本 账单 交易 退款 CSV'],
    ['收支统计','月报、年报、投资结算','#investments','investments','趋势 月度 年度 月报 年报 投资净收益 年结'],
    ['邮件摘要','收件箱、Gmail、Outlook',()=>mailView.open('today'),'mail','邮箱 mail'],
    ['邮件待办','跟进与回复',()=>mailView.open('pending'),'mail','回信'],
    ['搜索邮件','按发件人、主题和分类筛选',()=>mailView.open('all'),'mail','全部邮件 历史邮件'],
    ['求职进展','投递、桑基图、测评与面试','#career','career','简历 工作 offer 招聘 sankey'],
    ['健康总览','饮食、活动和睡眠','#health','health','健康 health'],
    ['饮食记录','记餐、Google Drive 同步','#health/meals','health','餐饮 吃饭 营养 蛋白质 卡路里'],
    ['检查记录','报告与日期对比','#health/records','health','化验 检验 体检'],
    ['用药记录','用药与随访事件','#health/meds','health','药物 药品'],
    ['病理记录','健康档案','#health/archive','health','病历'],
    ['Apple 健康','本机历史快照','#health/apple','health','苹果健康 运动 步数 睡眠 apple health'],
    ['设备资产','购买、转卖和保修','#assets','assets','数码 手机 电脑 家电 asset 保修'],
    ['卡包','信用卡和借记卡','#cards','cards','银行卡 信用卡 储蓄卡 debit credit'],
    ['开卡计划','待办卡片与申请进度','#plan','plan','办卡 申请 524 5/24'],
    ['航空与酒店积分','余额与到期日','#points','points','里程 积分 到期 过期'],
    ['银行奖励','返现和开户奖励','#rewards','rewards','羊毛 薅羊毛 cashback 奖励'],
    ['提醒与记录','核对费用和还款','#checks','checks','打勾 勾选 提醒'],
    ['浏览器备份与迁移','导出、恢复财务修改与勾选',()=>portalTransfer.open(),'assets','备份 导入 恢复']
  ]
  const popup=document.createElement('dialog')
  popup.id='folio-commands'
  popup.setAttribute('aria-label','查找功能')
  popup.innerHTML=`<div><input type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="ob-results" placeholder="搜索页面、操作或交易" aria-label="查找功能" autocomplete="off" maxlength="160"><button type="button" aria-label="关闭搜索">Esc</button></div><span class="ob-sr" role="status" aria-atomic="true"></span><section id="ob-results" role="listbox" aria-label="搜索结果"></section>`
  document.body.append(popup)
  const launcher=document.getElementById('folio-find')
  launcher.querySelector('kbd').textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K'
  launcher.title='查找功能 '+launcher.querySelector('kbd').textContent
  const input=popup.querySelector('input'),out=popup.querySelector('section')
  const feedback=popup.querySelector('[role=status]')
  let composing=false,current=0
  input.addEventListener('compositionstart',()=>{composing=true})
  input.addEventListener('compositionend',()=>{composing=false})
  const close=()=>{
    popup.close()
    input.value=''
    out.replaceChildren()
    feedback.textContent=''
    input.removeAttribute('aria-activedescendant')
  }
  const open=()=>{
    if(document.querySelector('dialog[open]'))return
    composing=false
    render()
    popup.showModal()
    input.focus()
    out.scrollTop=0
  }
  function select(index,scroll){
    out.children[current]?.setAttribute('aria-selected','false')
    current=(index+out.childElementCount)%out.childElementCount
    const option=out.children[current]
    option.setAttribute('aria-selected','true')
    input.setAttribute('aria-activedescendant',option.id)
    if(scroll)option.scrollIntoView({block:'nearest'})
  }
  function render(){
    out.replaceChildren()
    const q=input.value.trim()
    const matches=rankCommands(items,q)
    if(q)matches.push(['在明细中搜索',q,()=>openLedger({q}),'ledger'])
    for(const [title,info,action,icon] of matches){
      const option=document.createElement('div')
      option.id='ob-option-'+out.childElementCount
      option.setAttribute('role','option')
      option.setAttribute('aria-selected','false')
      const label=document.createElement('span'),description=document.createElement('small')
      label.textContent=title
      description.textContent=info
      option.append(document.querySelector('.pages a[href="#'+icon+'"] svg').cloneNode(true),label,description)
      option.onclick=()=>{
        close()
        if(typeof action==='function')action()
        else if(location.hash===action){
          window.scrollTo(0,0)
          focusPageContent()
        }else{
          keyboardRoute=true
          location.hash=action
        }
      }
      option.onpointermove=e=>{if(e.pointerType==='mouse')select(Array.from(out.children).indexOf(option),false)}
      out.append(option)
    }
    feedback.textContent=out.childElementCount+' 个结果'
    select(0,false)
    out.scrollTop=0
  }
  popup.querySelector('button').onclick=close
  input.oninput=render
  popup.addEventListener('keydown',e=>{
    if(composing||e.isComposing||e.keyCode===229)return
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.target!==input||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    if(e.key==='Enter'){e.preventDefault();if(!e.repeat)out.children[current]?.click();return}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault()
    select(current+(e.key==='ArrowUp'?-1:1),true)
  })
  popup.oncancel=e=>{e.preventDefault();if(!composing)close()}
  popup.onclick=e=>{if(e.target===popup)close()}
  launcher.onclick=open
  window.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229||e.altKey||e.shiftKey)return
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault()
      if(e.repeat)return
      if(popup.open)close()
      else open()
    }
  })
  return {close,open}
})()
