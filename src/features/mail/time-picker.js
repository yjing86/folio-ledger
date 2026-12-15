// Only incomplete civil dates require a decision. Never rewrite the mail digest
// or persist a personal clock alongside the browser's export fingerprints.
const chosenTimes=new Map()
const picker=document.createElement('dialog')
picker.id='ml-time-picker'
picker.setAttribute('aria-labelledby','ml-picker-title')
root.append(picker)

function chooseTimes(keys,action){
  const slots=new Map()
  for(const item of data.items){
    for(const kind of ['event','deadline']){
      const id=item.calendar?.[kind]
      const at=kind==='event'?item.eventAt:item.deadline
      if(!id||at?.length!==10||(kind==='event'&&item.eventEndAt))continue
      slots.set(id,{id,at,kind,item,hint:item[kind+'Time'],until:kind==='event'&&item.eventEndTime,
        assumed:item[kind+'Zone']})
    }
  }
  const missing=keys.map(key=>slots.get(key)).filter(Boolean)
  if(!missing.length)return {}
  const device=Intl.DateTimeFormat().resolvedOptions().timeZone
  const common=[...new Set([zone,device,'Asia/Shanghai',config.us,'Asia/Hong_Kong','America/Los_Angeles',
    'America/New_York','Asia/Tokyo','Europe/London','UTC'].filter(Boolean))]
  const zones=Intl.supportedValuesOf?.('timeZone')||[]
  const label=z=>zoneName(z)+(z===device?' · 本机':'')+(z.includes('/')?'  ('+z+')':'')
  const more=zones.filter(z=>!common.includes(z))
  const heading=missing.length===keys.length?'确认日历时间':'补全 '+missing.length+' 项时间'
  const intro=missing.some(s=>s.hint)?
    '邮件中的时刻已保留。无法确定时区的项目，请按活动所在地选择。':
    '按活动所在地的时间填写。没有具体时刻的事项可以留空，按全天导入。'
  const total=keys.length>1?' · '+keys.length+' 项':''
  picker.innerHTML=`<header><small>Apple 日历</small><h2 id="ml-picker-title">${heading}</h2>
    <p>${intro}</p></header>
    <div class="ml-time-rows"></div>
    <footer><button type="button" class="ml-btn" data-cancel>取消</button>
      <button type="button" class="ml-btn" data-accept>${action==='open'?'确认并继续':'下载 .ics'}${total}</button></footer>`
  const accept=picker.querySelector('[data-accept]')
  const body=picker.querySelector('.ml-time-rows')
  const values=new Map()
  function refresh(){accept.disabled=values.size!==missing.length}
  for(const s of missing){
    const {id,at,kind,item,hint,until}=s
    const saved=chosenTimes.get(id)
    const row=document.createElement('fieldset')
    const title=item.category==='健康'?'健康事项':item.title
    const isEvent=kind==='event'
    const input=(which,name,initial,required)=>`<label>${name}
      <input type="time" step="60" data-clock="${which}" value="${esc(initial||'')}" ${required?'required':''}>
      <select hidden aria-label="${name}重复时段" data-fold="${which}"></select></label>`
    row.innerHTML=`<legend>${esc(title)}</legend>
      <small>${item.estimated?'预计 · ':''}${esc(at.replaceAll('-',' / '))} · ${isEvent?'日程':'截止'}${hint?' · 时区待确认':''}</small>
      <div class="ml-time-fields">
        ${input('start',isEvent?'开始时间':'截止时间',saved?.start.slice(0,5)||hint,!!hint)}
        ${isEvent?input('end',until?'结束时间':'结束时间（可选）',saved?.end?.slice(0,5)||until,!!until):''}
      </div>
      <label>活动时区<select data-zone></select></label>
      <output aria-live="polite"></output>`
    body.append(row)
    const select=row.querySelector('[data-zone]')
    const preferred=saved?.zone||s.assumed||(hint?'':zone)
    if(hint)select.add(new Option('请选择活动时区',''))
    for(const z of new Set([...common,preferred].filter(Boolean)))select.add(new Option(label(z),z))
    select.value=preferred
    // Lazy population keeps a large batch light while retaining global zones.
    function expandZones(){
      if(select.dataset.full)return
      select.dataset.full='1'
      const group=document.createElement('optgroup')
      group.label='其他时区'
      for(const z of more)if(z!==preferred)group.append(new Option(z,z))
      select.append(group)
    }
    select.onpointerdown=select.onfocus=expandZones
    const output=row.querySelector('output')
    function read(which){
      const field=row.querySelector('[data-clock="'+which+'"]')
      if(!field)return null
      const fold=row.querySelector('[data-fold="'+which+'"]')
      const time=field.value
      fold.hidden=true
      if(!time){
        if(field.required||field.validity.badInput)throw Error('请补全'+(which==='end'?'结束':isEvent?'开始':'截止')+'时间。')
        return null
      }
      if(!select.value)throw Error('无法推断活动时区，请选择后继续。')
      const options=calendarChoices(at,time,select.value)
      if(!options.length)throw Error('该时区没有这个时刻，请核对夏令时切换。')
      if(options.length>1){
        const key=select.value+time
        if(fold.dataset.key!==key){
          fold.dataset.key=key
          fold.replaceChildren(new Option('请选择重复时段',''))
          options.forEach((o,n)=>fold.add(new Option('第 '+(n+1)+' 次 · UTC'+o.offset,o.offset)))
          if(saved?.zone===select.value&&saved[which]?.startsWith(time))fold.value=saved[which].slice(5)
        }
        fold.hidden=false
        if(!fold.value)throw Error('夏令时切换，这一时刻出现两次，请选择对应时段。')
      }
      const option=options.length===1?options[0]:options.find(o=>o.offset===fold.value)
      return {clock:time+option.offset,stamp:option.instant}
    }
    function update(){
      values.delete(id)
      output.classList.remove('ml-late')
      try{
        const start=read('start'),end=read('end')
        if(!start){
          if(end)throw Error('请先填写开始时间。')
          output.textContent='未填写时刻，将按全天导入。'
          values.set(id,null)
        }else{
          if(end&&end.stamp<=start.stamp)throw Error('结束时间应晚于开始时间。')
          values.set(id,{zone:select.value,start:start.clock,...(end?{end:end.clock}:{})})
          const display=o=>stamp(new Date(o.stamp).toISOString())
          output.textContent='本机'+localLabel+' · '+display(start)+(end?' – '+display(end):'')
        }
      }catch(err){
        output.classList.add('ml-late')
        output.textContent=err instanceof RangeError?'请核对时间和时区。':err.message
      }
      refresh()
    }
    row.oninput=row.onchange=update
    update()
  }
  return new Promise(resolve=>{
    let answer=null
    picker.onclose=()=>{
      picker.replaceChildren()
      picker.onclose=null
      resolve(answer)
    }
    picker.querySelector('[data-cancel]').onclick=()=>picker.close()
    accept.onclick=()=>{
      if(values.size!==missing.length)return
      answer=Object.fromEntries([...values].filter(([,v])=>v))
      picker.close()
    }
    picker.showModal()
    body.scrollTop=0
  })
}
