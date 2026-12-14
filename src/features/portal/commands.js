const folioCommands=(()=>{
  const items=[
    ['记一笔','新建收支明细',()=>finance.view({},true)],
    ['记一餐','饮食与照片',()=>healthView.newMeal()],
    ['今日','每日简报与待办','#today'],
    ['财务总览','月度结余与财务建议','#home'],
    ['交易明细','筛选、补录和导出','#ledger'],
    ['收支统计','月报、年报、投资结算','#investments'],
    ['邮件摘要','收件箱、Gmail、Outlook',()=>mailView.open('today')],
    ['邮件待办','跟进与回复',()=>mailView.open('pending')],
    ['邮件日程','预约、截止与在线测评',()=>mailView.open('calendar')],
    ['搜索邮件','按发件人、主题和分类筛选历史摘要',()=>mailView.open('all')],
    ['求职进展','投递、桑基图、测评与面试','#career'],
    ['健康总览','趋势和指标','#health'],
    ['饮食记录','记餐、Google Drive 同步','#health/meals'],
    ['检查记录','报告与日期对比','#health/records'],
    ['用药时间线','健康档案','#health/meds'],
    ['病理记录','健康档案','#health/archive'],
    ['Apple 健康','查看本机历史快照','#health/apple'],
    ['设备资产','购入、转卖和保修','#assets'],
    ['卡包','信用卡和借记卡','#cards'],
    ['开卡计划','准备办与申请进度','#plan'],
    ['航空与酒店积分','余额与到期日','#points'],
    ['银行奖励','返现和开户奖励','#rewards'],
    ['提醒与记录','还款与账户费用','#checks'],
    ['浏览器备份与迁移','导出、恢复本机财务修改与勾选',()=>portalTransfer.open()]
  ]
  const popup=document.createElement('dialog')
  popup.id='folio-commands'
  popup.setAttribute('aria-label','查找功能')
  popup.innerHTML=`<div><input type="search" placeholder="想要做什么？" aria-label="查找功能" autocomplete="off"><button type="button" aria-label="关闭搜索" title="关闭搜索">Esc</button></div><span class="ob-sr" role="status" aria-atomic="true"></span><section aria-label="搜索结果"></section>`
  document.body.append(popup)
  const input=popup.querySelector('input'),out=popup.querySelector('section')
  const feedback=popup.querySelector('[role=status]')
  let composing=false
  input.addEventListener('compositionstart',()=>{composing=true})
  input.addEventListener('compositionend',()=>{composing=false})
  const close=()=>popup.close()
  const open=()=>{
    if(document.querySelector('dialog[open]'))return
    composing=false
    input.value=''
    render()
    popup.showModal()
    input.focus()
    out.scrollTop=0
  }
  function render(){
    out.replaceChildren()
    const q=input.value.trim().toLowerCase()
    for(const [title,info,action] of items){
      if(![title,info].join(' ').toLowerCase().includes(q))continue
      const btn=document.createElement('button')
      btn.innerHTML=`<span>${title}</span><small>${info}</small>`
      btn.onclick=()=>{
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
      out.append(btn)
    }
    feedback.textContent=out.childElementCount?out.childElementCount+' 个匹配功能':'没有找到相关功能'
    if(!out.childElementCount)out.textContent=feedback.textContent
    out.scrollTop=0
  }
  popup.querySelector('button').onclick=close
  input.oninput=render
  popup.addEventListener('keydown',e=>{
    if(composing||e.isComposing||e.keyCode===229)return
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='Enter'&&e.target===input){e.preventDefault();if(!e.repeat)out.firstElementChild?.click();return}
    if(!['ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    e.preventDefault()
    const order=[input,...out.children]
    const from=Math.max(0,order.indexOf(e.target))
    const step=e.key==='ArrowUp'?-1:1
    order[(from+step+order.length)%order.length].focus()
  })
  popup.onclick=e=>{if(e.target===popup)close()}
  document.getElementById('folio-find').onclick=open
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
