// Timed reminders follow the system clock. A floating calendar day stays the same when travelling.
function groupAppleTasks(items,day,localDate,localTime,now){
  return items.map(r=>{
    const timed=r.due.length>10
    const date=timed?localDate(r.due):r.due
    const clock=timed?localTime(r.due):''
    const expired=timed?Date.parse(r.due)<now:!!date&&date<day
    const group=!date?'anytime':date===day?'today':date<day?'late':'next'
    return {...r,date,clock,expired,group}
  }).sort((a,b)=>{
    const order={today:0,late:1,next:2,anytime:3}
    return order[a.group]-order[b.group]||
      (a.group==='late'?b.date.localeCompare(a.date):a.date.localeCompare(b.date))||
      (a.clock||'24:00').localeCompare(b.clock||'24:00')||
      (a.priority||10)-(b.priority||10)||a.title.localeCompare(b.title,'zh-CN')
  })
}
const appleTasks=(()=>{
  const el=id=>document.getElementById('apple'+id)
  const panel=el('Tasks'),dialog=el('Edit'),form=dialog.querySelector('form')
  const when=el('When'),list=el('List'),query=el('Query')
  const enabled=location.hostname==='127.0.0.1'&&location.protocol==='http:'&&!config.demo
  const endpoint='/portal/reminders'
  let state,reading,pending,subject,limit=12,version=0
  let restoreList=true
  viewPrefs.restore('apple.when',when)
  panel.open=viewPrefs.flag('apple.expanded')
  function items(){
    const zone=systemZone()
    return groupAppleTasks(state?.items||[],today(zone),s=>today(zone,new Date(s)),s=>wallTime(new Date(s),zone),Date.now())
  }
  function summary(){
    const rows=items()
    const a=rows.filter(r=>r.group==='today').length,b=rows.filter(r=>r.group==='late').length
    const label=[a&&('今天 '+a+' 项'),b&&('此前到期 '+b+' 项')].filter(Boolean).join(' · ')
    return {count:a+b,label:label?'提醒事项 · '+label:'苹果提醒事项',total:rows.length}
  }
  function render(){
    const box=el('Rows'),more=el('More')
    box.replaceChildren()
    more.hidden=true
    if(state?.status!=='ok')return
    const term=query.value.trim().toLocaleLowerCase()
    const filtered=items().filter(r=>{
      const scope=when.value
      return (scope==='all'||scope===r.group||scope==='open'&&['today','late'].includes(r.group))&&
        (!list.value||list.value===r.list)&&(!term||r.title.toLocaleLowerCase().includes(term))
    })
    if(!filtered.length){
      const empty=document.createElement('p')
      empty.textContent=query.value||list.value?'没有匹配的提醒':'这一组没有待办'
      box.append(empty)
    }
    let prev=''
    for(const r of filtered.slice(0,limit)){
      if(prev!==r.group){
        const h=document.createElement('h3')
        h.textContent=({today:'今天',late:'此前到期',next:'以后',anytime:'无日期'})[r.group]
        box.append(h)
        prev=r.group
      }
      const row=document.createElement('div')
      const title=document.createElement('b'),sub=document.createElement('small'),date=document.createElement('span')
      const content=document.createElement('div'),button=document.createElement('button')
      title.textContent=r.title||'未命名'
      sub.textContent=[r.list,r.recurring&&'重复',r.priority&&r.priority<=4&&'高优先级',!r.writable&&'只读'].filter(Boolean).join(' · ')
      date.textContent=[r.group!=='today'&&r.date,r.clock||r.date&&'全天'].filter(Boolean).join(' ')
      date.classList.toggle('ob-overdue',r.expired)
      button.type='button'
      button.setAttribute('aria-label','标记完成 '+title.textContent)
      button.disabled=!r.writable
      button.onclick=()=>edit(r)
      content.append(title,sub)
      row.append(button,content,date)
      box.append(row)
    }
    more.hidden=filtered.length<=limit
    more.textContent='继续查看剩余 '+Math.max(0,filtered.length-limit)+' 项'
  }
  function update(data){
    state=data
    panel.hidden=data?.status==='disabled'||!data
    if(panel.hidden)return
    el('Feedback').textContent=data.status==='denied'?'在系统设置的「隐私与安全性」中允许访问提醒事项。':
      data.status==='ok'?'':'暂时无法读取苹果提醒事项，请稍后刷新。'
    const stats=summary(),old=list.value
    el('Totals').textContent=data.status!=='ok'?'等待连接':(stats.count?stats.label.split(' · ').slice(1).join(' · ')+' · ':'')+'共 '+stats.total+' 项'
    list.replaceChildren(new Option('所有清单',''))
    for(const name of [...new Set((data.items||[]).map(r=>r.list))].sort())list.append(new Option(name,name))
    if(restoreList&&data.status==='ok'){
      viewPrefs.restore('apple.list',list)
      restoreList=false
    }else list.value=old
    if(!list.value)list.value=''
    el('Add').disabled=data.status!=='ok'
    if(panel.open)render()
  }
  async function refresh(force=false){
    if(!enabled||pending)return
    if(reading)return reading
    const start=++version
    el('Refresh').disabled=true
    reading=(async()=>{
      try{
        const r=await fetch(endpoint+(force?'?refresh=1':''),{cache:'no-store',signal:AbortSignal.timeout(29000)})
        const d=r.ok?await r.json():null
        if(version===start)update(d||{status:'unavailable'})
      }catch{if(version===start)update({status:'unavailable'})}
      finally{reading=null;el('Refresh').disabled=false}
    })()
    return reading
  }
  function edit(row){
    if(pending)return
    subject=row
    form.reset()
    el('Action').textContent=row?'标记为已完成？':'新建苹果提醒'
    for(const field of ['Title','Date','Time']){
      el(field).disabled=!!row
      el(field).parentElement.hidden=!!row
    }
    el('Explain').textContent=row?[row.title,row.list,row.date,row.clock,row.recurring&&'只完成本次'].filter(Boolean).join(' · '):
      '保存到苹果默认清单。时间按 '+zoneName(systemZone())+' 计算。仅选日期则为全天。'
    el('Response').textContent=''
    el('Submit').disabled=false
    el('Submit').textContent=row?'在苹果提醒事项中完成':'保存到提醒事项'
    dialog.showModal()
    if(row)el('Cancel').focus()
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(pending)return
    const date=el('Date').value,time=el('Time').value,title=el('Title').value.trim()
    const response=el('Response')
    let due=date
    if(!subject&&(!title||time&&!date)){
      response.textContent=title?'请先选择日期。':'请填写提醒内容。'
      return
    }
    if(!subject&&time){
      const instant=new Date(date+'T'+time+':00')
      if(!Number.isFinite(+instant)||instant<=new Date()||wallTime(instant,systemZone())!==time){
        response.textContent='请选择可用的未来时间。'
        return
      }
      due=instant.toISOString().replace('.000Z','Z')
    }
    const body=subject?{action:'complete',id:subject.id,version:subject.version}:{action:'create',title,due}
    version++
    pending=true
    el('Submit').disabled=true
    el('Cancel').disabled=true
    response.textContent='正在核对苹果提醒事项…'
    try{
      const r=await fetch(endpoint,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(32000)})
      const result=await r.json()
      if(result.status!=='ok'){
        response.textContent=({conflict:'这条提醒有更新，关闭后请刷新。',duplicate:'默认清单中已有同名、同时间的待办。',failed:'未能保存，请先检查提醒事项权限。',denied:'需要在系统设置中授权。'})[result.status]||
          '未能确认结果，请在苹果提醒事项中检查后再试。'
        el('Submit').disabled=result.status!=='duplicate'
        return
      }
      dialog.close()
      update(result)
      el('Feedback').textContent=subject?'本次提醒已完成。':'已保存到苹果提醒事项。'
    }catch{response.textContent='未能确认结果，请在苹果提醒事项中检查后再试。'}
    finally{pending=false;el('Cancel').disabled=false}
  }
  dialog.oncancel=e=>{if(pending)e.preventDefault()}
  el('Cancel').onclick=()=>dialog.close()
  el('Refresh').onclick=()=>refresh(true)
  el('Add').onclick=()=>edit(null)
  el('More').onclick=()=>{limit+=24;render()}
  panel.ontoggle=()=>{
    viewPrefs.save('apple.expanded',panel.open)
    if(panel.open)render()
  }
  when.onchange=()=>viewPrefs.save('apple.when',when.value)
  list.onchange=()=>viewPrefs.save('apple.list',list.value)
  for(const control of [list,when,query])control.oninput=()=>{limit=12;render()}
  function open(){
    restoreList=false
    when.value='open';query.value='';list.value='';limit=12
    panel.open=true
    render()
    location.hash='checks'
    requestAnimationFrame(()=>panel.querySelector('summary').focus({preventScroll:true}))
  }
  return {refresh,summary,open,close(){if(dialog.open&&!pending)dialog.close()}}
})()
