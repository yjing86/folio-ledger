// The local server supplies this stamp in memory. Standalone files stay offline.
;(()=>{
  if(location.protocol!=='http:' || location.hostname!=='127.0.0.1')return
  const loaded=/*orbit-contract:1*/null
  if(typeof continuityView!=='undefined')continuityView.start(loaded)
  const restart='请先保留未保存的内容，再关闭旧的 Orbit 服务，双击「启动 Orbit.command」并刷新本页。'
  const refresh='请先保留未保存的内容，再刷新本页。'
  function message(current){
    if(!current)return '暂时无法检查版本。请保留草稿，确认本机服务开启后重试。'
    if(current.app!=='folio'||current.demo!==config.demo||
       (loaded&&current.workspace&&loaded.workspace!==current.workspace)){
      return '此端口已连接其他工作台。请暂停操作、保留草稿，确认原来的 Orbit 服务后再继续。'
    }
    if(!loaded||!current.workspace||!current.runtime||current.restart)return '本机服务需要更新。'+restart
    if(!current.page)return '网页需要重新构建。请保留草稿，重新生成 Orbit 网页后再打开。'
    if(loaded.runtime!==current.runtime||loaded.page!==current.page)return '已有新版 Orbit。'+refresh
    return ''
  }
  let notice,checking=false
  function show(text){
    if(!text){notice?.remove();notice=null;return}
    if(!notice){
      notice=document.createElement('aside')
      notice.className='fl-panel'
      notice.setAttribute('role','status')
      notice.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px;margin-bottom:18px;padding:14px 18px;font-size:14px'
      const copy=document.createElement('span'),retry=document.createElement('button')
      copy.style.flex='1 1 220px'
      retry.type='button'
      retry.style.color='var(--accent)'
      retry.textContent='重新检查'
      retry.onclick=check
      notice.append(copy,retry)
      document.getElementById('appnav').after(notice)
    }
    if(notice.firstChild.textContent!==text)notice.firstChild.textContent=text
  }
  async function check(){
    if(checking||document.hidden)return
    checking=true
    let current
    try{
      const res=await fetch('/portal/status?version=1',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)})
      if(res.ok)current=await res.json()
    }catch{}finally{checking=false}
    show(message(current))
  }
  check()
  document.addEventListener('visibilitychange',check)
  setInterval(check,60000)
})()
