  // Generated editions contain data, never markup or executable actions.
  const focus=find('focus'),topic=focus.querySelector('textarea'),saveFocus=find('save')
  const feedback=find('feedback')
  let previous='',editSession=0,saving=false
  find('edit').hidden=!local
  find('edit').onclick=async()=>{
    const id=++editSession
    topic.value=''
    notePanel.hidden=true
    topic.disabled=saveFocus.disabled=true
    feedback.textContent='读取中…'
    focus.showModal()
    const pref=await load('focus',AbortSignal.timeout(8000))
    if(id!==editSession||!focus.open)return
    if(typeof pref?.text!=='string'){feedback.textContent='暂时无法读取关注事项，请检查本机服务。';return}
    feedback.textContent=''
    previous=topic.value=pref.text
    notePanel.hidden=pref.previewNotes!==true
    topic.disabled=saveFocus.disabled=false
    topic.focus()
  }
  const notePanel=find('note'),noteRead=find('note-read'),notePreview=find('note-preview'),noteAdd=find('note-add')
  const noteStatus=find('note-status')
  let noteSession=0
  function resetNote(){
    ++noteSession
    notePreview.value=noteStatus.textContent=''
    notePreview.hidden=noteAdd.hidden=true
    noteRead.disabled=false
  }
  function chooseExcerpt(){
    const {selectionStart:a,selectionEnd:b,value}=notePreview
    return (a===b?value:value.slice(a,b)).trim()
  }
  function describeExcerpt(){
    if(notePreview.hidden)return
    const length=[...chooseExcerpt()].length
    const room=500-[...topic.value.trim()].length-(topic.value.trim()?1:0)
    noteAdd.disabled=topic.disabled||!length||length>room
    noteStatus.textContent=length>room?'剩余 '+Math.max(0,room)+' 字，请在预览中选取较短的段落。':
      notePreview.selectionStart===notePreview.selectionEnd?'确认后可加入草稿，也可以只选取一段。':'已选 '+length+' 字'
  }
  notePreview.onselect=notePreview.onclick=notePreview.onkeyup=topic.oninput=describeExcerpt
  notePanel.ontoggle=()=>{if(!notePanel.open)resetNote()}
  noteRead.onclick=async()=>{
    if(topic.disabled||noteRead.disabled)return
    resetNote()
    const request=noteSession
    noteRead.disabled=true
    noteStatus.textContent='等候备忘录响应…'
    try{
      const response=await fetch('/portal/selected-note',{method:'PUT',cache:'no-store',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'preview'}),signal:AbortSignal.timeout(48000)})
      const data=response.ok?await response.json():null
      if(request!==noteSession||!focus.open||!notePanel.open)return
      if(data?.state==='preview'&&typeof data.text==='string'){
        notePreview.value=data.text
        notePreview.hidden=noteAdd.hidden=false
        notePreview.setSelectionRange(0,0)
        describeExcerpt()
        return
      }
      const messages={select:'请打开备忘录并只选中一条记录。',protected:'请选择未共享、未锁定的个人备忘录。',
        empty:'没有可用文字。',long:'文字较长，请复制需要的段落粘贴到上方。',changed:'选择发生变化，请重新预览。'}
      noteStatus.textContent=messages[data?.state]||'请检查 Mac 的自动化权限，或直接把文字粘贴到草稿。'
    }catch{if(request===noteSession)noteStatus.textContent='读取未完成，请重试或粘贴文字。'}
    finally{if(request===noteSession)noteRead.disabled=false}
  }
  noteAdd.onclick=()=>{
    describeExcerpt()
    if(noteAdd.disabled||notePreview.hidden)return
    const text=[topic.value.trim(),chooseExcerpt()].filter(Boolean).join('\n')
    if([...text].length>500)return
    topic.value=text
    resetNote()
    notePanel.open=false
    feedback.textContent='已加入草稿，保存后生效。'
    topic.focus()
  }
  function canLeave(){
    if(saving)return false
    return topic.value===previous||topic.disabled||confirm('放弃本次更改？')
  }
  focus.querySelector('[aria-label="关闭"]').onclick=()=>{if(canLeave())focus.close()}
  focus.oncancel=e=>{if(!canLeave())e.preventDefault()}
  focus.addEventListener('close',()=>{
    ++editSession
    resetNote()
    notePanel.open=false
    previous=topic.value=''
  })
  saveFocus.onclick=async()=>{
    const id=editSession
    const text=topic.value.trim()
    if([...text].length>500){feedback.textContent='最多 500 字。';return}
    saving=saveFocus.disabled=topic.disabled=true
    feedback.textContent='保存中…'
    describeExcerpt()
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
    finally{
      saving=false
      if(id===editSession){
        topic.disabled=saveFocus.disabled=false
        describeExcerpt()
      }
    }
  }
  function blocks(edition,archive=false,only){
    return (edition?.blocks||[]).map((block,index)=>{
      if(only!==undefined&&index!==only)return ''
      const {type,title,area:domain,rows=[],unit='',source,body}=block
      const scale=Math.max(...rows.map(r=>Math.abs(r.value)))||1
      const content=rows.map(({label,value},i)=>{
        const name=esc(label),amount=type==='trend'?esc(value.toLocaleString('zh-CN',{maximumFractionDigits:3})):esc(value)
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
        ${type==='checklist'&&!archive?'<small>只勾选此清单，不更改原记录。</small>':''}
        ${link(block)}</div>`
    }).join('')
  }
  // The signed-in author chooses content and grouping. Interaction and routes
  // come only from this application. Never evaluate text from a daily file.
  const grid=root.querySelector('.fl-grid')
  const live={finance:find('finance'),career:find('career'),meals:find('journal')}
  const reserve=document.createElement('div')
  reserve.hidden=true
  grid.after(reserve)
  let editionKey='',deadline=Infinity
  function addContext(key){
    const tile=live[key],e=current(),note=e?.notes?.[key]
    tile.querySelector('.fl-context')?.remove()
    if(!note||e.expires?.[key]&&Date.parse(e.expires[key])<=Date.now())return
    if(key==='meals'){
      const d=health?.diet
      if(!d||d.day!==today(displayZone)||d.day!==e.date)return
      if(note.beforeMeal&&(!Array.isArray(d.occasions)||d.occasions.includes(note.beforeMeal)))return
    }
    const line=document.createElement('span')
    line.className='fl-context'
    const headline=key==='meals'&&note.title
    line.classList.toggle('fl-guidance',!!headline)
    line.innerHTML=(headline?'<b>'+esc(headline)+'</b>':'')+esc(note.body)+'<small>'+esc(note.source)+'</small>'
    tile.append(line)
  }
  const readKey=e=>'folio-brief:'+e.date+':'+e.generatedAt
  function readMask(e){
    const raw=bookStore.getItem(readKey(e))
    if(raw===null)return 0
    if(!/^[0-7]$/.test(raw))throw Error('已读状态异常，请先检查浏览器存储。')
    return +raw
  }
  function syncReading(){
    const e=current()
    if(!e)return
    for(const button of root.querySelectorAll('[data-read]')){
      try{
        const read=!!(readMask(e)&1<<Number(button.dataset.read))
        button.setAttribute('aria-pressed',read)
        button.innerHTML=svg('M4 12l5 5L20 6')+(read?'已读':'标为已读')
      }catch{button.disabled=true;button.textContent='状态待核'}
    }
    for(const input of grid.querySelectorAll('[data-step]')){
      try{
        const state=bookStore.getItem(input.dataset.step)
        if(![null,'0','1'].includes(state))throw Error()
        input.checked=state==='1'
      }catch{input.disabled=true;input.title='无法读取原状态'}
    }
  }
  function readControl(item,index){
    return `<button type="button" data-read="${index}" aria-label="已读 · ${esc(item.title)}"></button>`
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-read]')
    if(!button)return
    const e=current(),i=Number(button.dataset.read)
    if(!e?.items[i])return
    const requested=button.getAttribute('aria-pressed')!=='true'
    bookStore.change(()=>{
      const mask=readMask(e),next=requested?mask|1<<i:mask&~(1<<i)
      bookStore.setItem(readKey(e),String(next))
      syncReading()
    },button)
  })
  grid.addEventListener('change',event=>{
    const field=event.target.closest('[data-step]')
    if(!field)return
    const value=field.checked?'1':'0',key=field.dataset.step
    bookStore.change(()=>{
      if(![null,'0','1'].includes(bookStore.getItem(key)))throw Error('原勾选状态不可用。')
      bookStore.setItem(key,value)
    },field).then(syncReading)
  })
  function tile(html){
    const fragment=document.createElement('template')
    fragment.innerHTML=html.trim()
    return fragment.content.firstElementChild
  }
  // Read current measurements only for a relevant local edition. They never
  // become part of the stored brief, its archive or the choice preference.
  let bodyView=null
  function carePlan(now=Date.now()){
    // Avoid mixing readings across calendar days while travelling.
    if(today(displayZone)!==today())return null
    const e=current()
    if(!e)return overnightCare(editions,today(),now)
    return e.notes?.wellbeing&&e.sections?.some(g=>g.cards.includes('wellbeing'))&&
      (!e.expires?.wellbeing||Date.parse(e.expires.wellbeing)>now)?e:null
  }
  async function loadMeasurements(plan,signal){
    if(!plan)return null
    try{
      const res=await fetch('/api/weight-context?zone='+encodeURIComponent(displayZone),{cache:'no-store',signal})
      if(!res.ok)return null
      const data=await res.json()
      const valid=x=>Number.isFinite(x?.value)&&x.value>0&&Number.isSafeInteger(x.samples)&&x.samples>0&&x.samples<=14
        &&/^\d{4}-\d\d-\d\d$/.test(x.date)&&x.date<=data.asOf&&Number.isFinite(Date.parse(x.date))
        &&new Date(x.date).toISOString().slice(0,10)===x.date&&Date.parse(data.asOf)-Date.parse(x.date)<14*86400000
      if(data.asOf!==today(displayZone)||!valid(data.weight))return null
      return {asOf:data.asOf,weight:data.weight,fat:valid(data.bodyFat)?data.bodyFat:null}
    }catch{return null}
  }
  function liveMeasures({asOf,weight:w,fat}){
    const jin=v=>Number((v*2).toFixed(2))+' 斤'
    const measured=x=>x.date===asOf?'今天':dateLabel(x.date)
    const change=w.averages
    const baseline=w.samples>=3&&change&&[change.previous,change.recent,change.change].every(Number.isFinite)
      ?'近两周均值 '+jin(change.recent)+'，前两周 '+jin(change.previous)
      :'近两周测了 '+w.samples+' 天，暂不判断趋势'
    return `<div class="fl-measure"><strong>${jin(w.value)}</strong><span>${measured(w)}测量</span>
        ${fat?`<span>${fat.date===w.date?'':measured(fat)+' '}体脂率 ${fat.value}%</span>`:''}</div>
      <div class="fl-baseline">${baseline}</div>`
  }
  function wellbeing(e){
    if(!e)return
    const n=e.notes.wellbeing,choices=n.options||[]
    const measured=bodyView?.asOf===today(displayZone)
    const stamp=e.date===today(displayZone)?n.source:dateLabel(e.date)+'建议 · 至 '+localStamp(e.expires.wellbeing)
    // Advice explicitly based on activity or sleep can stand on its own.
    // All older, measurement-dependent editions still require a current reading.
    const topic=n.basis==='activity'?'活动安排':n.basis==='sleep'?'睡眠安排':''
    if(!measured&&!topic)return
    const glyph=measured?'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm.2 5.2a7 7 0 0 1 9.6 0M12 12l2-3':
      n.basis==='sleep'?'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z':'M2 12h5l3-8 4 16 3-8h5'
    const node=tile(`<article class="fl-panel fl-module fl-health fl-wellbeing${n.title?' fl-guided':''}">
      <div class="fl-row fl-body-title"><span class="fl-chip">${svg(glyph)}</span>${measured?'体重管理':topic}<span>${esc(stamp)}</span></div>
      ${n.title?'<h3>'+esc(n.title)+'</h3><p>'+esc(n.body)+'</p>':''}
      ${measured?liveMeasures(bodyView):''}
      ${n.title?'':'<p>'+esc(n.body)+'</p>'}
      ${choices.length===2?`<div class="fl-pick" role="group" aria-label="按今天的安排查看建议">
        ${choices.map(o=>`<button type="button" aria-pressed="false">${esc(o.label)}</button>`).join('')}
      </div><p class="fl-plan" aria-live="polite"></p>`:''}
    </article>`)
    if(choices.length===2){
      const key='today.plan',period=e.date+':'+(e.updatedAt||e.generatedAt)
      const buttons=[...node.querySelectorAll('.fl-pick button')]
      function choose(value){
        buttons.forEach((btn,i)=>btn.setAttribute('aria-pressed',String(String(i)===value)))
        node.querySelector('.fl-plan').textContent=choices[Number(value)].body
      }
      buttons.forEach((btn,i)=>btn.onclick=()=>{
        choose(String(i));viewPrefs.save(key,String(i),period)
      })
      choose(viewPrefs.pick(key,['0','1'],'0',period))
    }
    return node
  }
  function story(e,index){
    const item=e.items[index]
    const node=tile(`<article class="fl-panel fl-module fl-decision fl-${item.area}">
      <div class="fl-byline"><small>${area[item.area]} · ${esc(item.source)}</small>${readControl(item,index)}</div>
      <h3>${esc(item.title)}</h3><p>${esc(item.body)}</p>
      <div class="fl-decision-links">${link(item)}${resultButton(e,index)}</div>
    </article>`)
    const destination=node.querySelector('a')
    if(item.evidence&&destination)destination.onclick=event=>{event.preventDefault();openEvidence(item)}
    return node
  }
  function archiveEntry(e){
    if(e.unreadable)return `<h3>${dateLabel(e.date)} · 读取失败</h3>`
    const updated=e.updatedAt||e.generatedAt
    const date=`${dateLabel(e.date)} · ${wallTime(new Date(updated),config.book)}`
    const zone=displayZone===config.book?'':' '+esc(zoneName(config.book))+'时间'
    const recorded=(key,source)=>{
      const end=e.expires?.[key]
      return esc(source)+(end?' · 有效至 '+esc(localStamp(end))+' '+esc(zoneName(displayZone))+'时间':'')
    }
    const topics={wellbeing:'生活安排',meals:'饮食',finance:'财务',career:'求职'}
    const times=(e.moments||[]).map(m=>`<p><time datetime="${esc(m.at)}">${esc(localStamp(m.at))}</time>　${esc(m.label)}</p>`).join('')
    const parts=[
      e.summary?`<div><small>${recorded('summary',e.summary.source)}</small><b>${esc(e.summary.title)}</b><p>${esc(e.summary.body)}</p>${link(e.summary)}</div>`:'',
      times?`<div><small>当日安排 · ${esc(zoneName(displayZone))}时间</small>${times}</div>`:'',
      ...e.items.map((item,i)=>`<div><small>${area[item.area]||''} · ${recorded('item:'+i,item.source)}</small><b>${esc(item.title)}</b><p>${esc(item.body)}</p>${resultButton(e,i)}${link(item)}</div>`),
      ...Object.entries(e.notes||{}).map(([key,n])=>`<div><small>${topics[key]} · ${recorded(key,n.source+(n.beforeMeal?' · '+n.beforeMeal+'前':''))}</small>${n.title?'<b>'+esc(n.title)+'</b>':''}<p>${esc(n.body)}</p>${(n.options||[]).map(o=>`<p><strong>${esc(o.label)}</strong>　${esc(o.body)}</p>`).join('')}</div>`),
      blocks(e,true)
    ].join('')
    return `<h3>${date}${zone}</h3>`+(parts||'<p>当日没有重要新事项。</p>')
  }
  function compose(e,lead,active,care,topics){
    const fragment=document.createDocumentFragment(),placed=new Set()
    const plan=e?.sections?.length?e.sections.slice():[]
    const add=(cards,title)=>{if(cards.length)plan.push({cards,title})}
    if(!plan.length&&e){
      add(e.items.map((_,i)=>'item:'+i).filter(k=>k!==lead),'接下来')
      const featured=(e.blocks||[]).map((_,i)=>'block:'+i)
      while(featured.length)add(featured.splice(0,2),'')
    }
    if(!e&&care){
      add(['wellbeing','meals'],'健康与饮食')
      add(['finance','career'],'我的近况')
    }else if(!e?.sections?.length)add(['meals','finance','career'],'我的近况')
    else if(!plan.some(group=>group.cards.includes('meals')))add(['meals'],'今日饮食')
    let first=''
    for(const {title,cards,wide} of plan){
      const row=document.createElement('div')
      row.className='fl-cards'
      for(const id of cards){
        if(id===lead||placed.has(id)||!active(id)&&!Object.hasOwn(live,id))continue
        const [kind,n]=id.split(':')
        let card
        if(kind==='item'&&e?.items[+n])card=story(e,+n)
        else if(kind==='block'&&e?.blocks?.[+n])card=tile(blocks(e,false,+n))
        else if(kind==='wellbeing')card=care
        else if(Object.hasOwn(live,id))card=live[id]
        if(!card)continue
        if(Object.hasOwn(live,id)){
          addContext(id)
          // Retain deliberate sections and advice even when a module is quiet.
          if(!topics[id]&&!card.querySelector('.fl-context')&&!e?.sections?.some(s=>s.cards.includes(id)))continue
        }
        placed.add(id)
        card.dataset.panel=id
        row.append(card)
        if(wide===id)row.dataset.wide=row.children.length
      }
      if(!row.childElementCount)continue
      row.dataset.size=row.children.length
      if(!fragment.childElementCount)first=title||'今天值得留意'
      else if(title){
        const heading=document.createElement('h2')
        heading.textContent=title
        fragment.append(heading)
      }
      fragment.append(row)
    }
    for(const [key,card] of Object.entries(live))if(!placed.has(key))reserve.append(card)
    grid.replaceChildren(fragment)
    find('group-title').textContent=first
    find('group-title').hidden=!first
  }
  function brief(force=false){
    const edition=current(),now=Date.now()
    const carry=local&&!edition?overnightLead(editions,today(),now,(e,i)=>disposition(e,i).label==='待处理'):null
    const plan=local?carePlan(now):null
    const topics={
      meals:!!(health?.meals||health?.diet?.count||health?.diet?.previousHigh),
      finance:!!(ledger.count||ledger.unpriced),
      career:!!(jobs?.upcoming?.length||jobs?.recent||jobs?.progressing)
    }
    const mealContext=edition?.notes?.meals&&health?.diet?[health.diet.day,health.diet.occasions]:null
    const key=JSON.stringify([edition,carry,topics,mealContext,displayZone,editions?.length,unreadable(),bodyView,
      plan&&plan!==edition?[plan.date,plan.updatedAt,plan.expires.wellbeing,plan.notes.wellbeing]:null])
    if(local&&!force&&key===editionKey&&now<deadline)return
    editionKey=key
    deadline=Infinity
    const pending=stamp=>{
      if(!stamp)return true
      const t=Date.parse(stamp)
      if(!(t>now))return false
      deadline=Math.min(deadline,t)
      return true
    }
    // Preserve the original indices for read marks, history and undo.
    // A deferred or unreadable outcome should remain accessible today.
    const active=id=>{
      if(!pending(edition?.expires?.[id]))return false
      if(!id.startsWith('item:'))return true
      const result=disposition(edition,Number(id.slice(5))).label
      return result!=='已完成'&&result!=='不适用'
    }
    const hasSummary=!!edition?.summary&&active('summary')
    const i=hasSummary?-1:(edition?.items.findIndex((_,n)=>active('item:'+n))??-1)
    const item=hasSummary?edition.summary:edition?.items[i]||carry?.item
    if(carry)pending(carry.until)
    if(plan)pending(plan.expires?.wellbeing)
    const times=(edition?.moments||[]).filter(x=>pending(x.at))
    const quiet=local&&!item&&!times.length
    root.querySelector('.fl-brief').hidden=quiet
    find('past').hidden=!quiet||!editions?.some(e=>e.summary||e.items?.length||e.blocks?.length||e.moments?.length||Object.keys(e.notes||{}).length)
    find('archive').hidden=!local
    const published=edition?.updatedAt||edition?.generatedAt
    find('stamp').textContent=carry?dateLabel(carry.date)+' 简报 · 至 '+localStamp(carry.until):
      published?localStamp(published)+' 更新':''
    const story=find('story')
    story.replaceChildren()
    if(item){
      const result=carry?.index>=0?resultButton(editions.find(e=>e.date===carry.date),carry.index):
        i<0?'':resultButton(edition,i)
      story.innerHTML=`<h2>${esc(item.title)}</h2><p>${esc(item.body)}</p>
        <div>${link(item)}${result}<span>${esc(item.source)}</span></div>`
      const destination=story.querySelector('a')
      if(item.evidence&&destination)destination.onclick=event=>{event.preventDefault();openEvidence(item)}
    }else if(!local){
      const title=ledger.count?'本月结余 '+finance.fmt(ledger.net):'本月还没有已入账明细'
      const body=ledger.count?`本月收入 ${finance.fmt(ledger.income)}，净支出 ${finance.fmt(ledger.expense)}。${ledger.unpriced?ledger.unpriced+' 笔缺少汇率，未计入。':''}`:'可以先记一笔收支，或查看过去的月报。'
      story.innerHTML=`<h2>${esc(title)}</h2><p>${esc(body)}</p><div><a href="#investments">查看月报 ${arrow}</a></div>`
    }else if(times.length)story.innerHTML='<h2>接下来的安排</h2>'
    find('marks').innerHTML=i<0?'':readControl(item,i)
    const rail=find('moments')
    rail.hidden=!times.length
    rail.innerHTML=times.map(({at,label})=>`<li><time datetime="${esc(at)}">${esc(localStamp(at))}</time>${esc(label)}</li>`).join('')
    if(local){
      compose(edition,i<0?'summary':'item:'+i,active,wellbeing(plan),topics)
      syncReading()
    }
  }
