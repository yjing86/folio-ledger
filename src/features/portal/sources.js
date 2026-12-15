  const inspect=find('inspect')
  let observed=0,renderedSources=''
  const sourceDate=t=>{
    if(!t||!Number.isFinite(new Date(t).getTime()))return ''
    const d=localDate(t)
    return (d===today(displayZone)?'今天':d)+' '+time(t)
  }
  // A successful local read says nothing about a remote mailbox or an iPhone run.
  function sources(){
    const rows=[]
    function add(label,href,state,summary,detail){ rows.push({label,href,state,summary,detail}) }
    const mirror=typeof continuityView!=='undefined'&&continuityView.status()
    if(mirror&&mirror.state!=='disabled'){
      const issue={available:'本机有未补入的记录',conflict:'有两份不同的记录，已暂停覆盖',failed:'未能核实本机副本，请重新读取'}[mirror.state]
      if(issue||mirror.updated)add('浏览器记录','#checks',issue?'attention':'ok',issue?'待核对':'本机已保存',
        issue||'最近变更 '+sourceDate(mirror.updated))
      if(mirror.published){
        const pending=Date.parse(mirror.updated)>Date.parse(mirror.asOf)
        add('手机查询','#today',mirror.incomplete?'attention':pending?'wait':'ok',
          mirror.incomplete?'有缺项':pending?'有新改动待同步':'已回读','数据截至 '+sourceDate(mirror.asOf))
      }
    }
    add('本月账本','#ledger',ledger.warning||ledger.unpriced?'attention':'ok',
      ledger.warning?'暂停写入':ledger.unpriced?'缺少汇率':'已读取',
      ledger.warning||(ledger.unpriced?`${ledger.unpriced} 笔暂未计入人民币合计`:'已合并本机账本和浏览器修改'))
    if(!local)return rows
    const unavailable=(label,href)=>add(label,href,'attention','读取失败','请检查本机服务后重新读取')
    if(unreadable())add('每日简报','#today','attention','读取失败','今日文件不可读，其他日期可在「近七日」查看')
    else if(!editions)unavailable('每日简报','#today')
    else if(current())add('每日简报','#today','ok','已生成',sourceDate(current().updatedAt||current().generatedAt))
    else add('每日简报','#today','wait','等待生成','可在「近七日」查看历史简报')
    for(const [id,label] of [['gmail','Gmail'],['outlook','Outlook']]){
      if(!mail){unavailable(label,'#mail');continue}
      const status=mail.sources?.[id]
      const stamp=sourceDate(mail.checkedAt)
      if(mail.status==='stale')add(label,'#mail','wait','今日待检查',stamp?'上次整理 '+stamp:'可查看已保存的邮件')
      else if(mail.status==='waiting')add(label,'#mail','wait','等待晨检','初次导入不计入每日检查')
      else if(status==='ok')add(label,'#mail','ok','已检查',stamp)
      else add(label,'#mail','attention',status==='error'?'检查失败':'未检查','本机仍保留以往待办')
    }
    if(!jobs)unavailable('求职记录','#career')
    else add('求职记录','#career',jobs.stale?'attention':'ok',jobs.stale?'待复核':'已读取',
      jobs.stale?`${jobs.stale} 条补充信息与原表不匹配`:'只读连接原投递表')
    if(!health)unavailable('健康档案','#health')
    else{
      if(health.records==null)unavailable('健康档案','#health')
      const stamp=sourceDate(health.apple)
      const recent=stamp&&localDate(health.apple)===today(displayZone)
      add('Apple 健康','#health/apple',recent?'ok':'wait',recent?'今日有更新':stamp?'今日待更新':'未读到时间',
        stamp?'本机快照 '+stamp+'，分组进度见详情':'查看手机传输与 Mac 接收进度')
      if(health.conflicts==null)unavailable('饮食记录','#health/meals')
      else if(health.conflicts)add('饮食记录','#health/meals','attention','有冲突','打开餐食记录核对同步差异')
      else if(!health.drive)add('饮食记录','#health/meals','info','仅本机','私人表格未连接')
      else {
        const checked=sourceDate(health.checked)
        const active=checked&&localDate(health.checked)===today(displayZone)
        add('饮食记录','#health/meals',active?'ok':'wait',active?'已检查':'等待检查',checked?'上次检查 '+checked:'私人表格尚未同步')
      }
    }
    return rows
  }
  function sourceStatus(busy,finished=false){
    const button=find('sources')
    if(finished)observed=Date.now()
    const stamp=observed?sourceDate(observed)+' 读取':'正在读取本机记录'
    find('status').textContent=local?'本机工作台 · '+stamp:'离线文件 · 浏览器记录独立保存'
    const rows=busy&&!observed?[]:sources(),alerts=rows.filter(row=>row.state==='attention').length
    const waiting=rows.some(row=>row.state==='wait')
    button.dataset.level=busy&&!observed?'info':alerts?'attention':waiting?'wait':'ok'
    button.querySelector('span').textContent=alerts&&(!busy||observed)?`${alerts} 项需核对`:'数据状态'
    button.setAttribute('aria-label',alerts?'数据状态，'+alerts+' 项需核对':'数据状态')
    if(!inspect.open)return
    find('observed').textContent=busy?'正在重新读取…':local?stamp+' · '+zoneName(displayZone)+'时间':'离线文件仅显示本机账本'
    find('recheck').disabled=busy
    find('copy').hidden=continuityView.status().state!=='available'
    const list=find('sources-list'),active=list.contains(document.activeElement)?document.activeElement.dataset.source:null
    const html=rows.map(({label,href,state,summary,detail})=>`<a href="${href}" data-level="${state}" data-source="${label}">
      <span><b>${label}</b><small>${esc(detail)}</small></span><strong>${summary}</strong>${next}</a>`).join('')
    if(html!==renderedSources){
      list.innerHTML=html
      renderedSources=html
      if(active)Array.from(list.children).find(a=>a.dataset.source===active)?.focus({preventScroll:true})
    }
  }
  find('sources').onclick=()=>{inspect.showModal();sourceStatus(find('refresh').hasAttribute('aria-busy'));inspect.scrollTop=0}
  find('dismiss').onclick=()=>inspect.close()
  inspect.onclick=e=>{if(e.target===inspect||e.target.closest('a'))inspect.close()}
  find('backup').onclick=()=>{inspect.close();portalTransfer.open()}
  find('copy').onclick=()=>continuityView.restore()
  find('recheck').onclick=()=>{continuityView.recheck();find('refresh').click()}
  window.addEventListener('orbit:copy',()=>{if(visible)sourceStatus(find('refresh').hasAttribute('aria-busy'))})
