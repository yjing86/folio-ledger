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
    const syncState=typeof readiness==='undefined'?undefined:readiness
    const warnings={
      handoff:['未接管','独立邮件助手已暂停，每日任务仍在等它。下次晨报可能缺少邮件和手机更新。'],
      paused:['未运行','每日任务未启用。请在 Codex 中核对原任务，避免另建一份。'],
      overlap:['可能重复','每日任务和独立助手都配置了邮件处理。请核对任务归属。'],
      separate:['待整合','邮件仍由独立助手负责，手机请求未接入现有晨间任务。'],
      review:['待核实','未能确认当前任务与接管计划一致。请核对原任务的状态、时间和归属。']
    }
    if(syncState===null)add('同步检查',null,'attention','读取失败','请重新读取本机状态')
    if(syncState&&Object.hasOwn(warnings,syncState.schedule)){
      const [summary,detail]=warnings[syncState.schedule]
      add('晨间任务',null,'attention',summary,detail)
    }else if(syncState?.schedule==='ready'&&syncState.receipt){
      const {day,state}=syncState.receipt
      const labels={
        waiting:['wait','等候回执','任务可能仍在处理，稍后重新读取。'],
        missing:['attention','未见回执','确认任务未在运行后，可发送「补跑今天的晨间任务」。'],
        partial:['attention','部分完成','请核对未完成的来源，补跑时只处理缺项。'],
        recorded:['ok','已有回执',''],
        review:['attention','回执待核','未能核实当日回执，请先检查执行记录。']
      }
      const [level,caption,hint]=Object.hasOwn(labels,state)?labels[state]:labels.review
      add('晨间任务',null,level,caption,[day+' 北京时间 07:00 启动，目标 08:00 前完成',hint].filter(Boolean).join(' · '))
    }
    const snapshot=syncState?.snapshot
    if(snapshot){
      const edition=current()
      const newer=[
        ['财务记录',mirror?.updated],['求职',jobs?.updated],['邮件',mail?.checkedAt,mail?.updatedAt],
        ['每日简报',edition?.updatedAt||edition?.generatedAt],['餐食核对',health?.checked],
        ['健康接收',health?.daily?.updated||health?.apple]
      ].filter(([, ...times])=>times.some(stamp=>Date.parse(stamp)>Date.parse(snapshot.asOf))).map(([label])=>label)
      const states={
        stale:['attention','超过一天','请核对最近的同步结果'],
        pending:['wait','新版本待核对','新一版尚未完成回读'],
        delayed:['attention','同步待核','新一版已超过 1 小时未完成回读，请核对同步记录'],
        blocked:['attention','来源异常','本轮有资料未读到，新一版尚未发布'],
        incomplete:['attention','部分缺失','请核对缺少的来源'],
        review:['attention','待核对','无法核实最新的回读结果']
      }
      const checked=sourceDate(snapshot.verifiedAt)
      const [level,caption,detail]=Object.hasOwn(states,snapshot.state)?states[snapshot.state]:
        newer.length?['wait','本机更新较晚',newer.join('、')+' · 待下次同步']:
          ['ok','已回读',checked?'回读于 '+checked:'']
      const prior=['pending','delayed','blocked'].includes(snapshot.state)
      const cutoff=snapshot.asOf?(prior?'上版截至 ':'截至 ')+sourceDate(snapshot.asOf):''
      add('手机查询',null,level,caption,[cutoff,detail].filter(Boolean).join(' · '))
    }
    if(mirror&&mirror.state!=='disabled'){
      const issue={available:'本机有未补入的记录',workspace:'工作台已更换。点「核对并合并」查看差异，确认后恢复同步。',conflict:'两边有不同的修改。点「核对并合并」逐项选择保留的版本。',failed:'未能核实本机副本，请重新读取'}[mirror.state]
      if(issue||mirror.updated)add('浏览器记录',issue?null:'#checks',issue?'attention':'ok',issue?'待核对':'本机已保存',
        issue||'最近变更 '+sourceDate(mirror.updated))
      if(mirror.published&&!snapshot&&syncState===undefined){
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
      const stamp=sourceDate(mail.sourceTimes?.[id]||mail.checkedAt)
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
      const daily=health.daily
      if(daily?.error){
        add('Apple 健康','#health/apple','attention','日汇总待核','手机日汇总无法读取，请查看本机归档状态')
      }else if(daily?.through){
        const day=today(displayZone)
        // Shift calendar dates rather than elapsed local hours across DST.
        const yesterday=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10)
        const recent=daily.through===yesterday||daily.through===day
        const stamp=sourceDate(daily.updated)
        add('Apple 健康','#health/apple',recent?'ok':'wait','截至 '+daily.through,
          '手机日汇总'+(stamp?' · 本机更新于 '+stamp:'')+(recent?'':' · 核对日期与时区'))
      }else{
        const stamp=sourceDate(health.apple)
        const recent=stamp&&localDate(health.apple)===today(displayZone)
        add('Apple 健康','#health/apple',recent?'ok':'wait',recent?'本机已更新':stamp?'今日待更新':'未读到时间',
          stamp?'本机快照 '+stamp+'，分组进度见详情':'查看手机传输与 Mac 接收进度')
      }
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
    const late=alerts&&readiness?.schedule==='ready'&&readiness.receipt?.state==='missing'
    button.querySelector('span').textContent=late?'晨检待核':alerts?`${alerts} 项需核对`:'数据状态'
    button.setAttribute('aria-label','数据状态'+(late?'，晨检待核':'')+(alerts?'，'+alerts+' 项需核对':''))
    if(!inspect.open)return
    find('observed').textContent=busy?'正在重新读取…':local?stamp+' · '+zoneName(displayZone)+'时间':'离线文件仅显示本机账本'
    find('recheck').disabled=busy
    const mode=continuityView.status().state
    find('copy').hidden=!['available','workspace','conflict'].includes(mode)
    find('copy').textContent=mode==='available'?'从本机补入记录':'核对并合并'
    const list=find('sources-list'),active=list.contains(document.activeElement)?document.activeElement.dataset.source:null
    const handoff=find('handoff')
    handoff.hidden=readiness?.schedule!=='handoff'
    const priority={attention:0,wait:1,ok:2,info:2}
    const html=rows.sort((a,b)=>priority[a.state]-priority[b.state]).map(({label,href,state,summary,detail})=>{
      const meta=`data-level="${state}" data-source="${esc(label)}"`
      const content=`<b>${esc(label)}</b><strong>${esc(summary)}</strong>${detail?'<small>'+esc(detail)+'</small>':''}`
      return href&&href!=='#today'?`<a href="${esc(href)}" ${meta}>${content}${next}</a>`:`<div ${meta}>${content}</div>`
    }).join('')
    if(html!==renderedSources){
      list.innerHTML=html
      renderedSources=html
      if(active)Array.from(list.children).find(a=>a.dataset.source===active)?.focus({preventScroll:true})
    }
  }
  find('handoff-copy').onclick=async()=>{
    const message=find('handoff-text'),result=find('handoff-status')
    try {
      await navigator.clipboard.writeText(message.textContent)
      result.textContent='已复制。请在此项目的普通模式中发送。'
    }catch{
      const selection=window.getSelection()
      if(selection){selection.removeAllRanges();selection.selectAllChildren(message)}
      result.textContent='请手动复制上方文字。'
    }
  }
  inspect.addEventListener?.('close',()=>{find('handoff').open=false;find('handoff-status').textContent=''})
  find('sources').onclick=()=>{inspect.showModal();sourceStatus(find('refresh').hasAttribute('aria-busy'));inspect.scrollTop=0}
  find('dismiss').onclick=()=>inspect.close()
  inspect.onclick=e=>{if(e.target===inspect||e.target.closest('a'))inspect.close()}
  find('backup').onclick=()=>{inspect.close();portalTransfer.open()}
  find('copy').onclick=()=>continuityView.status().state==='available'?continuityView.restore():continuityView.review()
  find('recheck').onclick=()=>{continuityView.recheck();find('refresh').click()}
  window.addEventListener('orbit:copy',()=>{if(visible)sourceStatus(find('refresh').hasAttribute('aria-busy'))})
