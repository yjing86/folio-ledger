  // Generated editions contain data, never markup or executable actions.
  const focus=find('focus'),topic=focus.querySelector('textarea'),saveFocus=find('save')
  const feedback=find('feedback')
  let previous='',editSession=0
  find('edit').hidden=!local
  find('edit').onclick=async()=>{
    const id=++editSession
    topic.value=''
    topic.disabled=saveFocus.disabled=true
    feedback.textContent='读取中…'
    focus.showModal()
    const pref=await load('focus',AbortSignal.timeout(8000))
    if(id!==editSession||!focus.open)return
    if(typeof pref?.text!=='string'){feedback.textContent='暂时无法读取关注事项，请检查本机服务。';return}
    feedback.textContent=''
    previous=topic.value=pref.text
    topic.disabled=saveFocus.disabled=false
    topic.focus()
  }
  focus.querySelector('[aria-label="关闭"]').onclick=()=>focus.close()
  focus.oncancel=e=>{if(topic.value!==previous&&!topic.disabled&&!confirm('放弃本次更改？'))e.preventDefault()}
  saveFocus.onclick=async()=>{
    const id=editSession
    const text=topic.value.trim()
    if([...text].length>500){feedback.textContent='最多 500 字。';return}
    saveFocus.disabled=topic.disabled=true
    try{
      const res=await fetch('/portal/focus',{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text,previous}),signal:AbortSignal.timeout(8000)})
      if(id!==editSession)return
      if(res.status===409){feedback.textContent='另一窗口修改了内容。请先复制草稿，再关闭重开。';return}
      if(!res.ok||(await res.json()).text!==text)throw Error()
      if(id!==editSession)return
      previous=topic.value=text
      feedback.textContent=config.demo?'仅保留在本次演示中。':text?'已保存在本机，下次简报会参考。':'已清空关注事项。'
    }catch{if(id===editSession)feedback.textContent='保存失败，请保留草稿后重试。'}
    finally{if(id===editSession)topic.disabled=saveFocus.disabled=false}
  }
  function blocks(edition,archive=false){
    return (edition?.blocks||[]).map((block,index)=>{
      const {type,title,area:domain,rows=[],unit='',source,body}=block
      const scale=Math.max(...rows.map(r=>Math.abs(r.value)))||1
      const content=rows.map(({label,value},i)=>{
        const name=esc(label),amount=esc(value)
        if(type==='checklist'){
          const key=`folio-step:${edition.date}:${edition.generatedAt}:${index}:${i}`
          let checked=false
          try{checked=bookStore.getItem(key)==='1'}catch{}
          return `<label><input type="checkbox" ${checked?'checked':''} ${archive?'disabled':''} data-step="${esc(key)}"><span><b>${name}</b>${amount}</span></label>`
        }
        if(type==='trend'){
          const width=100*Math.abs(value)/scale
          return `<div><b>${name}</b><span class="fl-line"><i style="width:${width}%;${value<0?'background:var(--red)':''}"></i></span><span>${amount}${esc(unit)}</span></div>`
        }
        return `<div><b>${name}</b><span>${amount}</span></div>`
      }).join('')
      return `<div class="fl-panel fl-module fl-${domain}">
        <small>${area[domain]} · ${esc(source)}</small><h3>${esc(title)}</h3><p>${esc(body)}</p>
        ${content?`<div class="fl-data fl-${type}">${content}</div>`:''}
        ${type==='checklist'?'<small>勾选只保存在此浏览器，不改变原记录。</small>':''}
        ${link(block)}</div>`
    }).join('')
  }
  const extra=find('modules')
  extra.onchange=event=>{
    const box=event.target
    if(!box.dataset.step)return
    try{bookStore.setItem(box.dataset.step,box.checked?'1':'0')}
    catch{box.checked=!box.checked;alert('浏览器未能保存这次勾选。')}
  }
  let layout=''
  function compose(edition){
    const id=edition?.generatedAt||'none'
    if(id===layout)return
    layout=id
    const grid=root.querySelector('.fl-grid')
    const cards={finance:find('finance'),health:find('journal'),assets:find('gear')}
    const order=edition?.order||Object.keys(cards)
    if(edition?.items[0]?.area==='career')grid.append(find('career'),...order.map(name=>cards[name]))
    else grid.append(cards[order[0]],find('career'),...order.slice(1).map(name=>cards[name]))
    extra.innerHTML=blocks(edition)
    extra.hidden=!extra.childElementCount
    find('more').hidden=extra.hidden
  }
  find('more').onclick=()=>{
    extra.focus({preventScroll:true})
    extra.scrollIntoView({behavior:reduced.matches?'instant':'smooth',block:'start'})
  }
