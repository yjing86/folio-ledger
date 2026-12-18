  // Store a disposition and timestamp only. The briefing content stays in the
  // private archive. An outcome never changes a source record or the read marker.
  const outcomeKey=(edition,index)=>'orbit-brief-result:'+edition.date+':'+edition.generatedAt+':'+index
  const dispositions=['待处理','已完成','暂缓','不适用']
  function disposition(edition,index){
    try{
      const record=JSON.parse(bookStore.getItem(outcomeKey(edition,index)))
      if(!record)return {label:dispositions[0]}
      if(dispositions.includes(record.label)&&Number.isFinite(Date.parse(record.at)))return record
    }catch{}
    return {label:'无法读取',invalid:true}
  }
  function resultButton(edition,index){
    const state=disposition(edition,index)
    const comparison=!!edition.items[index].evidence
    const label=state.label==='待处理'?(comparison?'依据与结果':'记录结果'):state.label
    return '<button type="button" class="ob-outcome" aria-haspopup="dialog" data-result="'+index+'" data-day="'+esc(edition.date)+'">'+esc(label)+'</button>'
  }
  function openEvidence(item){
    const scope=item.evidence?.view
    if(!item.href)return
    if(!scope||scope==='page'){location.hash=item.href;return}
    if(item.href==='#ledger'||item.href==='#investments')return finance.showEvidence(item.evidence)
    if(item.href==='#career')return careerView.open(scope)
    if(item.href==='#mail')return mailView.open(scope)
    if(item.href==='#checks'){
      document.getElementById('now').click()
      document.querySelector('#jump button[data-panel="'+scope+'"]')?.click()
    }
    location.hash=item.href
  }
  function resultDetail(edition,index){
    const item=edition.items[index]
    if(!item)return
    const current=disposition(edition,index),e=item.evidence
    const period=e?(e.start===e.end?e.start:e.start+' 至 '+e.end):edition.date+' · 简报日期'
    const modal=document.createElement('dialog')
    modal.className='ob-result'
    modal.setAttribute('aria-labelledby','ob-result-title')
    modal.innerHTML='<div class="ob-head"><small>简报依据 · '+esc(area[item.area])+'</small><button type="button" data-close aria-label="关闭依据">×</button></div>'+
      '<h2 id="ob-result-title">'+esc(item.title)+'</h2><p>'+esc(item.body)+'</p>'+
      '<dl>'+[['来源',item.source],['时间',period],['对照',e?.comparison],['下一步',e?.next]]
        .filter(([,v])=>v).map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+
      (item.href?'<button type="button" data-go class="ob-link">'+esc(item.action)+' ↗</button><small>打开本机最新记录，可能与简报生成时不同。</small>':'')+
      '<fieldset><legend>处理结果</legend><div class="ob-group">'+dispositions.map(label=>'<button type="button" aria-pressed="'+(current.label===label)+'">'+label+'</button>').join('')+'</div></fieldset>'+
      '<p class="ob-note" role="status"></p><small>已完成或不适用的建议会收进「近七日」，可改回待处理。只保存在当前浏览器，原始记录不变。</small>'
    const status=modal.querySelector('[role=status]')
    const display=record=>{
      status.textContent=record.invalid?'暂时无法读取原记录，已暂停覆盖。':record.at?
        record.label+' · '+localDate(record.at)+' '+time(record.at)+' '+zoneName(displayZone):'尚未记录处理结果'
    }
    display(current)
    // A fast Escape must not detach the form while the write lock is pending.
    let saving=false,closeAfterSave=false
    const go=modal.querySelector('[data-go]')
    const close=()=>{
      if(saving)closeAfterSave=true
      else modal.close()
    }
    modal.addEventListener('cancel',event=>{
      if(saving){event.preventDefault();closeAfterSave=true}
    })
    modal.querySelector('[data-close]').onclick=close
    go?.addEventListener('click',()=>{modal.close();history.close();openEvidence(item)})
    const field=modal.querySelector('fieldset')
    field.disabled=!!current.invalid
    let before=JSON.stringify(current)
    field.onclick=async event=>{
      const b=event.target.closest('button')
      if(!b||saving||field.disabled)return
      saving=field.disabled=true
      if(go)go.disabled=true
      status.textContent='正在保存…'
      const saved=await bookStore.change(()=>{
        if(JSON.stringify(disposition(edition,index))!==before){
          status.textContent='结果已在其他窗口更新，请重新打开核对。'
          return
        }
        const record={label:b.textContent,at:new Date().toISOString()}
        bookStore.setItem(outcomeKey(edition,index),JSON.stringify(record))
        before=JSON.stringify(record)
        for(const button of field.querySelectorAll('button'))button.setAttribute('aria-pressed',button===b)
        display(record)
        syncResults()
        return true
      },field,()=>{status.textContent='未能保存，请检查浏览器存储。'})
      saving=field.disabled=false
      if(go)go.disabled=false
      if(saved&&closeAfterSave)modal.close()
      closeAfterSave=false
    }
    modal.onclose=()=>modal.remove()
    document.body.append(modal)
    modal.showModal()
  }
  function syncResults(){
    // Outcome keys are local to the browser, independent of the edition cache.
    if(visible)brief(true)
    for(const b of root.querySelectorAll('[data-result]')){
      const edition=editions?.find(e=>e.date===b.dataset.day)
      if(!edition?.items?.[b.dataset.result])continue
      const index=Number(b.dataset.result),label=disposition(edition,index).label
      b.textContent=label==='待处理'?(edition.items[index].evidence?'依据与结果':'记录结果'):label
    }
  }
  root.addEventListener('click',event=>{
    const b=event.target.closest('[data-result]')
    if(!b)return
    const edition=editions?.find(e=>e.date===b.dataset.day)
    if(edition?.items)resultDetail(edition,Number(b.dataset.result))
  })
  bookStore.watch(e=>{if(!e.key||e.key.startsWith('orbit-brief-result:'))syncResults()})
