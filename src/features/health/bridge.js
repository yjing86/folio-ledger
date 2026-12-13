const healthView=(()=>{
  const root=document.getElementById('health')
  const sections=new Set(['overview','meals','apple','records','meds','archive'])
  const section=name=>sections.has(name)?name:'overview'
  const route=name=>name==='overview'?'#health':'#health/'+name
  const app='http://127.0.0.1:'+(config.demo?'4821':'4820')
  const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'
  const selected=()=>document.documentElement.dataset.mode
  let active=false,requested='overview',frame,entry,observer,deadline,expanded=false

  function size(){
    if(!active||!frame||expanded)return
    const offset=Math.max(0,root.getBoundingClientRect().top+window.scrollY)
    root.style.setProperty('--health-offset',Math.ceil(offset)+'px')
  }
  const topBar=document.getElementById('appnav')
  if(topBar)new ResizeObserver(size).observe(topBar)
  window.addEventListener('resize',size)
  function appearance(){
    const html=frame?.contentDocument?.documentElement
    if(html)html.dataset.mode=selected()
  }
  new MutationObserver(appearance).observe(document.documentElement,{attributes:true,attributeFilter:['data-mode']})

  // Keep the journal's own controls and dialogs in its document. No data is
  // serialized into the finance page, browser storage or the address bar.
  function expand(value){
    expanded=value
    root.classList.toggle('health-expanded',expanded)
    const button=frame?.contentDocument?.getElementById('folio-expand')
    if(button){
      button.title=value?'退出全屏':'全屏查看'
      button.setAttribute('aria-label',button.title)
      button.setAttribute('aria-pressed',String(value))
      button.querySelector('path').setAttribute('d',value?'M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6':'M9 3H3v6M15 3h6v6M9 21H3v-6m12 6h6v-6')
    }
    if(!value&&document.fullscreenElement===root)document.exitFullscreen().catch(()=>{})
    size()
  }
  document.addEventListener('fullscreenchange',()=>{if(expanded&&document.fullscreenElement!==root)expand(false)})
  function escape(e){
    if(e.key==='Escape'&&expanded&&!frame.contentDocument?.querySelector('dialog[open]'))expand(false)
  }
  window.addEventListener('keydown',escape)

  let adding=false
  function newMeal(){
    adding=true
    if(location.hash==='#health/meals')navigate()
    else location.hash='health/meals'
  }
  function navigate(){
    const journal=frame?.contentWindow
    if(!journal||!entry?.ready)return
    if(journal.location.hash!=='#'+requested)journal.location.replace('/health/?embedded=1#'+requested)
    frame.contentDocument.getElementById('folio-detach').href='/health/#'+requested
    if(adding&&requested==='meals'){
      adding=false
      requestAnimationFrame(()=>{
        const doc=frame?.contentDocument
        if(!active||requested!=='meals'||!doc||doc.querySelector('dialog[open]'))return
        const date=doc.getElementById('mealDate')
        if(date){
          date.value=today(Intl.DateTimeFormat().resolvedOptions().timeZone)
          date.dispatchEvent(new Event('change',{bubbles:true}))
        }
        doc.getElementById('newMeal')?.click()
      })
    }
    size()
  }
  function integrate(doc){
    const actions=doc.querySelector('header .user')
    const journal=doc.defaultView
    const open=doc.createElement('a')
    open.id='folio-detach'
    open.target='_blank'
    open.rel='noopener noreferrer'
    open.className='plain'
    open.title='单独打开健康看板'
    open.setAttribute('aria-label',open.title)
    open.innerHTML='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3h7v7M21 3 11 13M9 5H4a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>'
    const zoom=doc.createElement('button')
    zoom.id='folio-expand'
    zoom.className='plain'
    zoom.innerHTML='<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path/></svg>'
    zoom.onclick=()=>{
      expand(!expanded)
      if(expanded&&root.requestFullscreen)root.requestFullscreen().catch(()=>{/* CSS keeps a full-window view. */})
    }
    actions.prepend(open,zoom)
    expand(false)
    appearance()
    doc.documentElement.dataset.folio='embedded'
    // Use top-level history for normal clicks. Native journal hash changes,
    // e.g. after saving a meal, already create one history entry.
    doc.addEventListener('click',event=>{
      const link=event.target.closest('a[href^="#"]')
      if(!link||event.defaultPrevented||event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
      const key=link.hash.slice(1)
      if(!sections.has(key))return
      event.preventDefault()
      location.hash=route(key)
      journal.scrollTo(0,0)
    })
    // The original section IDs double as hash anchors. Browsers can apply
    // their anchor scroll after the journal's own navigation handler.
    function resetScroll(){
      journal.requestAnimationFrame(()=>journal.scrollTo(0,0))
    }
    resetScroll()
    journal.addEventListener('hashchange',()=>{
      resetScroll()
      const key=section(journal.location.hash.slice(1))
      if(!active||requested===key)return
      requested=key
      open.href='/health/#'+key
      const oldURL=location.href
      history.replaceState(history.state,'',route(key))
      window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL,newURL:location.href}))
    })
    journal.addEventListener('keydown',escape)
    journal.addEventListener('keydown',e=>{
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!journal.querySelector('dialog[open]')){
        e.preventDefault()
        folioCommands.open()
      }
    })
    navigate()
  }
  function disconnect(){
    observer?.disconnect()
    clearTimeout(deadline)
    entry?.controller.abort()
    entry=null
    frame?.remove()
    frame=null
  }
  function offline(){
    disconnect()
    const help=config.demo?'请运行本机演示服务，预览独立的示例健康档案。':
      '在 Finance 文件夹双击「启动 Folio.command」，再打开本机助手。原健康看板也可以独立启动。'
    root.innerHTML=`<div class="health-offline">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 21 4 13a5.5 5.5 0 0 1 8-8 5.5 5.5 0 0 1 8 8zM2 12h5l2-4 4 8 2-4h7"/></svg>
      <h1>健康档案</h1><p>${local?'健康服务暂不可用。':''}${help}</p>
      <div>${local?'<button type="button">重新连接</button>':'<a data-home>打开本机助手</a>'}
      ${config.demo?'':'<a data-original target="_blank" rel="noopener noreferrer">独立看板 ↗</a>'}</div></div>`
    const retry=root.querySelector('button')
    if(retry)retry.onclick=connect
    const link=root.querySelector('[data-home]')
    if(link)link.href=app+'/'+route(requested)
    const original=root.querySelector('[data-original]')
    if(original)original.href='http://127.0.0.1:4817/#'+requested
  }
  async function connect(){
    if(!local)return offline()
    disconnect()
    const task=entry={controller:new AbortController(),ready:false}
    root.innerHTML='<div class="health-loading" role="status">正在连接本机健康档案…</div>'
    deadline=setTimeout(offline,12000)
    try{
      const response=await fetch('/portal/status',{cache:'no-store',signal:task.controller.signal})
      const status=response.ok&&await response.json()
      if(entry!==task)return
      if(status.app!=='folio'||status.demo!==config.demo||!status.health)return offline()
      frame=document.createElement('iframe')
      frame.title='健康档案'
      frame.referrerPolicy='no-referrer'
      frame.src='/health/?embedded=1#'+requested
      frame.onload=()=>{
        if(entry!==task)return
        const doc=frame.contentDocument
        if(!doc?.querySelector('header .user')||!doc.querySelector('#pageTitle'))return offline()
        function ready(){
          if(!doc.querySelector('#pageTitle'))return offline()
          if(!doc.body.dataset.page)return
          observer?.disconnect()
          clearTimeout(deadline)
          task.ready=true
          integrate(doc)
          root.querySelector('.health-loading')?.remove()
          frame.classList.add('health-ready')
          size()
        }
        observer=new MutationObserver(ready)
        observer.observe(doc.body,{attributes:true,attributeFilter:['data-page'],childList:true,subtree:true})
        ready()
      }
      root.append(frame)
      size()
    }catch{
      if(entry===task)offline()
    }
  }
  function show(name){
    requested=section(name)
    active=true
    if(!entry)connect()
    else navigate()
    requestAnimationFrame(size)
  }
  function hide(){
    if(!active)return
    active=false
    adding=false
    if(expanded)expand(false)
    // End a temporary phone pairing when leaving the page. Keep unsaved
    // meal edits intact when the user visits another module.
    frame?.contentDocument?.querySelector('.pairCode')?.closest('dialog')?.close()
    if(!entry?.ready)disconnect()
  }
  return {show,hide,newMeal}
})()
