// A browser can exchange only the changes accepted by the finance importer.
// Its read/write lock never spans the network round trip.
const continuityView=(()=>{
  const endpoint='/portal/continuity',receipt='orbit-browser-copy-v1'
  let active,waiting=false,timer,running=false,again=false,applying=false
  let status={state:'disabled'}
  function display(next){
    if(JSON.stringify(next)===JSON.stringify(status))return
    status=next
    window.dispatchEvent(new CustomEvent('orbit:copy'))
  }
  function request(wait=230){
    if(!active||applying)return
    waiting=true
    clearTimeout(timer)
    timer=setTimeout(()=>sync(),wait)
  }
  const parse=raw=>raw&&JSON.parse(raw)
  const options={cache:'no-store',redirect:'error'}
  async function sync(restore=false){
    if(!active)return
    if(running){again=true;return}
    running=true
    clearTimeout(timer)
    try{
      const response=await fetch(endpoint,{...options,signal:AbortSignal.timeout(6000)})
      if(!response.ok)throw Error()
      const info=await response.json()
      if(info.state==='disabled'){display(info);return}
      const raw=bookStore.getItem(receipt),previous=parse(raw)
      if(previous&&previous.workspace!==active.workspace){display({...info,state:'conflict'});return}
      if(!waiting&&!restore&&previous?.revision===info.revision){display(info);return}
      const entries=portalTransfer.capture()
      const body=JSON.stringify({...active,entries,known:previous?.known??null,restore})
      const result=await fetch(endpoint,{...options,method:'PUT',signal:AbortSignal.timeout(14000),
        headers:{'Content-Type':'application/json'},body})
      if(!result.ok)throw Error()
      const data=await result.json()
      if(data.state!=='ok'){display({...info,state:data.state});return}
      await bookStore.change(()=>{
        if(raw!==bookStore.getItem(receipt)||JSON.stringify(entries)!==JSON.stringify(portalTransfer.capture())){
          again=true
          return
        }
        applying=true
        try{
          portalTransfer.receive(data.pull)
          bookStore.setItem(receipt,JSON.stringify({workspace:active.workspace,revision:data.revision,known:data.known}))
          waiting=false
          display({...info,state:'ready',revision:data.revision,updated:data.updated})
        }finally{applying=false}
      },null,()=>display({...info,state:'failed'}))
    }catch{display({state:'failed'})}
    finally{
      running=false
      if(again){again=false;request()}
    }
  }
  function start(stamp){
    if(!stamp||active||config.demo||!bookStore.available)return
    active=stamp
    window.addEventListener('orbit:stored',e=>{if(portalTransfer.shared(e.detail))request()})
    window.addEventListener('focus',()=>request())
    window.addEventListener('pageshow',e=>{if(e.persisted)request()})
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden)request()
      else if(waiting)sync()
    })
    setInterval(()=>{if(!document.hidden)sync()},60000)
    request(0)
  }
  return {start,status:()=>status,recheck:()=>request(0),restore:()=>sync(true)}
})()
