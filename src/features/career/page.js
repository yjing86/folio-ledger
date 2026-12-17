const careerView=(()=>{
  const root=document.getElementById('career')
  const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'
  const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>'&#'+c.charCodeAt(0)+';')
  const el=id=>root.querySelector('#cr-'+id)
  let displayZone=systemZone()
  const formatter=zone=>new Intl.DateTimeFormat('zh-CN',{timeZone:zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  let zones=formatter(displayZone)
  const deadline=r=>`${r.estimated?'约 ':''}${zones.format(new Date(r.deadline))}`
  const labels={screen:'初筛',assessment:'笔试测评',interview:'面试',offer:'Offer'}
  const progress={done:'已完成',invited:'已邀请',recorded:'有记录',accepted:'已接受',received:'已收到'}
  const size=12
  let data,visible=false,controller,serial=0,dispose,prior='',page=0,choice,filters=[],list=[],jumpTo='',updated=0
  const opts=(items,title='')=>(title?`<option value="">${title}</option>`:'')+items.map(x=>`<option>${esc(x)}</option>`).join('')
  const select=(id,name,options)=>`<select id="cr-${id}" aria-label="${name}">${options}</select>`
  const refresh=`<button class="cr-soft" id="cr-refresh"><svg class="fl-i" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-1 5M20 4v7h-7"/></svg>刷新</button>`
  root.innerHTML=`<div class="fl-head"><div><h1>求职进展</h1><small id="cr-at" role="status"></small></div>${refresh}</div>
    <div class="fl-panel" id="cr-note" role="status"></div>
    <p class="cr-notice" id="cr-notice" role="status" hidden></p>
    <div id="cr-view" hidden>
      <div id="cr-kpis" class="fl-panel"></div>
      <div class="cr-columns">
        <section class="fl-panel cr-flows">
          <div class="fl-row"><h2>投递流向</h2>${select('group','流向分组',opts(['岗位类型','求职地区']))}</div>
          <div id="cr-map"></div>
          <small>每个岗位只计入最远阶段。</small>
        </section>
        <div class="cr-side">
          <section class="fl-panel"><div class="fl-row"><h2>近期截止</h2><small id="cr-zone"></small></div><div id="cr-due"></div></section>
          <section class="fl-panel"><div class="fl-row"><h2>每周新增</h2><small>近 8 周 · 首次记录</small></div><div id="cr-bars"></div></section>
        </div>
      </div>
      <section class="fl-panel" id="cr-details" tabindex="-1">
        <div class="fl-row"><h2>岗位明细 <span id="cr-num" aria-live="polite"></span></h2><button id="cr-reset">清除筛选</button></div>
        <div id="cr-tabs"></div>
        <div class="cr-controls">
          <input id="cr-query" type="search" placeholder="搜索公司、岗位、地点或编号" aria-label="搜索公司、岗位、地点或编号" autocomplete="off">
          ${select('kind','岗位类型','')}${select('region','求职地区','')}${select('state','当前状态','')}
          ${select('sort','排序方式',opts(['最近记录','最早记录','公司名称','截止时间']))}
        </div>
        <button id="cr-chip" hidden></button>
        <div id="cr-results"></div>
        <div id="cr-pages"><button class="cr-soft" id="cr-prev">上一页</button><span></span><button class="cr-soft" id="cr-next">下一页</button></div>
      </section>
      <details class="fl-panel cr-source"><summary>数据来源与统计口径</summary>
        <p id="cr-info"></p>
        <p>求职页只读原投递表，归档只纳入已复核的投递。公司按名称及已确认的别名合并。测评与面试可重叠，邀请不代表完成。流向图只显示每个岗位走到的最远阶段。无进一步记录的岗位归为等待反馈。</p>
        <p>每周从周一开始，按原表提交证据中首次记录的日期分组。缺日期的岗位不计入周图。截止时间按页面时区换算，推算时间以邀请原文为准。</p>
        <div id="cr-sources"></div>
      </details>
    </div>`
  el('at').textContent=local?'正在读取投递表…':'离线文件'
  el('note').hidden=local
  el('refresh').hidden=!local
  if(!local)el('note').innerHTML=`投递记录保留在本机。双击「启动 Orbit.command」后，<a href="http://127.0.0.1:${config.demo?4821:4820}/#career">进入求职页 ↗</a>`
  function configure(){
    const records=data.records,applied=records.filter(r=>r.applied)
    const uncertain=applied.filter(r=>r.invalidTime).length
    const notices=[]
    if(uncertain)notices.push(uncertain+' 个岗位的截止时间无效或缺少时区，请核对原通知。')
    if(choice&&choice.scope!==groupSignature()){
      choice=null;page=0
      notices.push('记录已更新，已取消原图表选区。')
    }
    el('notice').textContent=notices.join(' ')
    el('notice').hidden=!notices.length
    filters=[
      ['已投递',applied],['待投与待核',records.filter(r=>!r.applied)],['有截止时间',applied.filter(r=>r.urgent)],
      ['过期待核',applied.filter(r=>r.expired)],['全部',records]
    ]
    el('tabs').innerHTML=filters.map(([name,items],i)=>`<button data-tab="${i}">${name} <span>${items.length}</span></button>`).join('')
    const counts=[
      ['已投岗位',data.applied,`${data.submissions} 次提交 · ${data.companies} 家企业`,applied],
      ...Object.entries(labels).map(([key,name])=>{
        const rows=applied.filter(r=>r[key])
        const done=rows.filter(r=>['done','accepted'].includes(r[key])).length
        const invited=rows.filter(r=>r[key]==='invited').length
        const text=[done&&(key==='offer'?`已接受 ${done}`:`已完成 ${done}`),
          key!=='offer'&&key!=='screen'&&invited&&`仅邀请 ${invited}`].filter(Boolean).join(' · ')
        return [name,rows.length,text,rows]
      })
    ]
    el('kpis').innerHTML=counts.map(([title,n,text],i)=>`<button data-kpi="${i}" ${n===0?'disabled':''}><span>${title}</span><strong>${n}</strong>${text?`<small>${text}</small>`:''}</button>`).join('')
    el('kpis').onclick=e=>{
      const btn=e.target.closest('[data-kpi]')
      if(!btn)return
      const [title,,,rows]=counts[btn.dataset.kpi]
      pick({title,ids:rows.map(r=>r.id)})
    }
    for(const [id,field,title] of [['kind','type','全部类型'],['region','region','全部地区'],['state','outcome','全部状态']]){
      const before=el(id).value
      const values=[...new Set(records.map(r=>r[field]))]
      el(id).innerHTML=opts(values,title)
      if(values.includes(before))el(id).value=before
    }
    el('due').innerHTML=data.upcoming.slice(0,3).map(r=>`<button data-record="${esc(r.id)}"><span><b>${esc(r.company)}</b><small>${r.needsReview?'待复核 · ':''}${esc(r.event||'截止')}${r.estimated?' · 推算':''}</small></span><time>${deadline(r)}</time></button>`).join('')
    el('due').closest('section').hidden=!data.upcoming.length&&!data.overdue
    if(!prior){
      tab=Number(viewPrefs.pick('career.tab',filters.map((_,i)=>String(i)),'0'))
      for(const id of ['region','state','sort','kind','group'])viewPrefs.restore('career.'+id,el(id))
    }
    const timedRoles=filters[2][1].length
    if(data.overdue||data.upcoming.length>3||data.upcoming.length>timedRoles)el('due').innerHTML+=`<div class="fl-row">${data.overdue?`<button data-tab="3">已过截止，${data.overdue} 项待核 ↗</button>`:''}${data.upcoming.length>3||data.upcoming.length>timedRoles?`<button data-tab="2">${timedRoles} 个岗位 · ${data.upcoming.length} 项截止</button>`:''}</div>`
    const repeats=data.submissions-data.applied,pending=records.filter(r=>r.queue==='回执待核').length
    const undated=applied.filter(r=>!r.date).length
    el('info').textContent=[repeats&&`已合并 ${repeats} 次同岗重投`,pending&&`${pending} 条自述待核，未计入已投岗位`,
      undated&&`${undated} 个岗位缺少记录日期`].filter(Boolean).join(' · ')
    el('info').hidden=!el('info').textContent
    el('sources').innerHTML=data.threads.map((id,i)=>`<a href="codex://threads/${esc(id)}">投递简历${i?` (${i+1})`:''} ↗</a>`).join('')
    bars(applied)
    flow()
    render()
  }
  function flow(){
    dispose?.()
    const key=el('group').selectedIndex?'region':'type'
    const map=el('map')
    map.dataset.firstHeading=el('group').value
    dispose=renderCareerSankey(map,data.records.filter(r=>r.applied).map(r=>({id:r.id,flow:[r[key]==='其他 / 待核'?'其他待核':r[key],r.stage,r.outcome]})),pick)
  }
  function bars(records){
    const start=new Date(today())
    start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7-49)
    const week=i=>new Date(+start+i*604800000).toISOString().slice(0,10)
    const current=today()
    const periods=Array.from({length:8},(_,i)=>({title:week(i),ids:records.filter(r=>r.date>=week(i)&&r.date<week(i+1)&&r.date<=current).map(r=>r.id)}))
    const max=Math.max(1,...periods.map(w=>w.ids.length))
    el('bars').closest('section').hidden=!periods.some(w=>w.ids.length)
    el('bars').innerHTML=periods.map(({ids,title},i)=>`<button title="${title} 当周新增 ${ids.length} 个岗位" data-week="${i}" ${ids.length?'':'disabled'}><b>${ids.length}</b><i style="height:${ids.length?Math.max(3,58*ids.length/max):0}px"></i><small>${i===7?'本周':title.slice(5).replace('-','/')}</small></button>`).join('')
    el('bars').onclick=e=>{
      const b=e.target.closest('[data-week]')
      if(b){const w=periods[b.dataset.week];pick({...w,title:w.title+' 当周'})}
    }
  }
  function go(){
    el('details').focus({preventScroll:true})
    el('details').scrollIntoView({behavior:reduced.matches?'instant':'smooth'})
  }
  let tab=0
  const filterKeys=['region','state','sort','kind']
  function rememberTable(){
    viewPrefs.save('career.tab',String(tab))
    for(const id of filterKeys)viewPrefs.save('career.'+id,el(id).value)
  }
  function reset(){
    choice=null;tab=page=0
    for(const id of ['query','kind','region','state'])el(id).value=''
    el('sort').selectedIndex=0
  }
  // Deadlines and source metadata can change without changing membership.
  // Clear a drill-down only when the chart categories or weekly buckets change.
  function groupSignature(){
    return JSON.stringify([today(),data.records.map(r=>[r.id,r.applied,r.type,r.region,r.date,r.outcome,r.stage,...Object.keys(labels).map(k=>!!r[k])])])
  }
  function pick({title,ids}){
    reset();choice={title,ids:new Set(ids),scope:groupSignature()}
    render();go()
  }
  function selectTab(index,scroll){
    reset();tab=index
    if(index===2||index===3)el('sort').value='截止时间'
    render()
    if(scroll)go()
  }
  function entry(r){
    const marks=Object.keys(labels).filter(k=>r[k]).map(k=>labels[k]+' · '+progress[r[k]])
    const events=r.deadlines??(r.deadline?[r]:[])
    const review=events.some(e=>e.needsReview)
    const headline=r.urgent?`${review?'待复核 · ':''}${esc(r.event||'截止')} ${deadline(r)}`:r.expired?'截止已过 · 待核':r.invalidTime?'时间待核对':esc(r.outcome)
    const metadata=[r.type,r.region,r.place].filter(Boolean).map(esc).join(' · ')
    const ids=r.attempts.length?r.attempts.map(item=>`#${esc(item.id)}　${esc(item.date||'日期待核')}`).join('　/　'):'#'+esc(r.id)
    return `<details class="cr-item">
      <summary><span><b>${esc(r.company)}</b><small>${esc(r.role)}</small></span><span>${esc(r.type)}<small>${esc(r.region)}</small></span>
        <span class="${r.urgent?'cr-live':''}">${headline}<small>${marks.at(-1)||esc(r.stage)}</small></span><time>${esc(r.date||'—')}</time>
        <svg class="fl-i" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></summary>
      <div><strong>${esc(r.role)}</strong><p>${metadata}</p>
        ${marks.length?`<p class="cr-tags">${marks.map(text=>`<span>${text}</span>`).join('')}</p>`:''}
        ${r.invalidTime?'<p>有邀请缺少有效时间或时区，请核对原通知。该时间未计入截止日程。</p>':''}
        ${review?'<p><strong>时间待复核</strong>　同一天记录的邀请时间不一致，请对照原通知确认。</p>':''}
        ${events.map(e=>`<p>${esc(e.event||'截止')}　<time datetime="${esc(e.deadline)}">${deadline(e)}</time>（${esc(zoneName(displayZone))}时间）${e.needsReview?' · 待复核 #'+esc(e.attemptId):''}${Date.parse(e.deadline)<=Date.now()?' · 已过截止':''}</p>`).join('')}
        ${r.summary?`<p>${esc(r.summary)}</p>`:''}<small>${r.applied?'提交记录':'来源编号'}　${ids}</small></div></details>`
  }
  function render(){
    if(!data)return
    const query=el('query').value.trim().toLowerCase(),kind=el('kind').value,region=el('region').value,state=el('state').value
    list=filters[tab][1].filter(r=>(!choice||choice.ids.has(r.id))&&(!kind||kind===r.type)&&(!region||region===r.region)&&(!state||state===r.outcome)&&
      (!query||[r.id,r.role,r.company,r.place,...r.attempts.map(a=>a.id)].join(' ').toLowerCase().includes(query)))
    const sort=el('sort').selectedIndex
    list.sort((a,b)=>{
      if(sort===2)return a.company.localeCompare(b.company,'zh-CN')
      if(sort===3)return (Date.parse(a.deadline)||Infinity)-(Date.parse(b.deadline)||Infinity)
      if(!a.date||!b.date)return +!!b.date-+!!a.date
      return a.date.localeCompare(b.date)*(sort===1?1:-1)
    })
    el('num').textContent=list.length
    for(const b of el('tabs').children)b.setAttribute('aria-pressed',Number(b.dataset.tab)===tab)
    el('chip').hidden=!choice
    el('chip').textContent=choice?choice.title+'　×':''
    el('chip').setAttribute('aria-label',choice?'取消筛选，'+choice.title:'取消筛选')
    const n=Math.ceil(list.length/size)
    page=Math.max(0,Math.min(page,n-1))
    el('results').innerHTML=list.slice(page*size,(page+1)*size).map(entry).join('')||'<p>没有符合条件的岗位。</p>'
    el('pages').hidden=n<2
    el('pages').querySelector('span').textContent=`${page+1} / ${n}`
    el('prev').disabled=page===0
    el('next').disabled=page+1>=n
  }
  root.addEventListener('click',e=>{
    const btn=e.target.closest('button')
    if(!btn)return
    if(btn.dataset.tab){
      selectTab(+btn.dataset.tab,!!btn.closest('#cr-due'))
      if(btn.closest('#cr-tabs'))rememberTable()
    }
    if(btn.dataset.record){
      pick({title:'近期截止',ids:[btn.dataset.record]})
      const detail=el('results').querySelector('details')
      if(detail)detail.open=true
    }
  })
  el('chip').onclick=()=>{choice=null;page=0;render()}
  el('reset').onclick=()=>{reset();rememberTable();render()}
  el('query').oninput=()=>{page=0;render()}
  for(const id of filterKeys)el(id).onchange=()=>{page=0;rememberTable();render()}
  el('group').onchange=()=>{viewPrefs.save('career.group',el('group').value);flow()}
  el('prev').onclick=()=>{page--;render();go()}
  el('next').onclick=()=>{page++;render();go()}
  async function sync(){
    if(!visible||!local)return
    controller?.abort()
    controller=new AbortController()
    const id=++serial,request=controller,timer=setTimeout(()=>request.abort(),12000)
    el('refresh').disabled=true
    updated=Date.now()
    try{
      const response=await fetch('/portal/career',{cache:'no-store',signal:request.signal})
      const next=await response.json()
      if(id!==serial)return
      if(!response.ok||!next.available)throw Error('Tracker unavailable')
      const nextZone=systemZone()
      if(nextZone!==displayZone){
        displayZone=nextZone
        zones=formatter(displayZone)
      }
      el('zone').textContent=zoneName(displayZone)+'时间'
      const signature=JSON.stringify({...next,updated:null})+today()+displayZone
      el('note').hidden=!next.stale
      if(next.stale)el('note').textContent=`${next.stale} 条补充信息与源表不再匹配，已暂停使用，需复核。`
      el('view').hidden=false
      el('at').textContent=`${config.demo?'演示数据':'本机投递表'} · ${zones.format(new Date(next.updated))} 更新`
      if(signature!==prior){
        data=next;configure();prior=signature
      }else if(!dispose)flow()
      if(jumpTo){
        const jump=jumpTo
        jumpTo=''
        requestAnimationFrame(()=>{
          if(!visible)return
          if(!jump.startsWith('record:'))return selectTab(jump==='due'?2:3,true)
          const id=jump.slice(7)
          const linked=data.records.find(r=>String(r.id)===id||r.attempts.some(a=>String(a.id)===id))
          if(linked){
            reset()
            tab=4
            choice={title:'关联投递',ids:new Set([linked.id]),scope:groupSignature()}
            render();go()
            const detail=el('results').querySelector('details')
            if(detail)detail.open=true
          }else{
            el('note').hidden=false
            el('note').textContent='原邮件对应的投递编号已变更，请按公司名核对。'
          }
        })
      }
    }catch(err){
      if(id!==serial)return
      el('at').textContent='读取失败'
      el('note').hidden=false
      el('note').textContent=`请检查本机服务和投递表配置，再点刷新。${data?'下方保留上次读取的结果。':''}`
    }finally{
      clearTimeout(timer)
      if(id===serial)el('refresh').disabled=false
    }
  }
  el('refresh').onclick=()=>sync()
  const tick=()=>{if(visible&&!document.hidden&&(Date.now()-updated>=60000||displayZone!==systemZone()))sync()}
  setInterval(tick,30000)
  window.addEventListener('focus',tick)
  document.addEventListener('visibilitychange',tick)
  return {
    show(){visible=true;sync()},
    hide(){visible=false;serial++;controller?.abort();dispose?.();dispose=null},
    open(target){jumpTo=target;if(visible)sync();else location.hash='career'}
  }
})()
