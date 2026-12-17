// A browser can exchange only the changes accepted by the finance importer.
// Its read/write lock never spans the network round trip.
const continuityView=(()=>{
  const endpoint='/portal/continuity',receipt='orbit-browser-copy-v1'
  let active,waiting=false,timer,running=false,again=false,applying=false
  let edits=0,checked,restoreRevision
  let status={state:'disabled'}
  function display(next){
    if(JSON.stringify(next)===JSON.stringify(status))return
    status=next
    window.dispatchEvent(new CustomEvent('orbit:copy'))
  }
  function request(wait=230,changed=true){
    if(!active||applying)return
    if(changed){waiting=true;edits++;checked=null}
    clearTimeout(timer)
    timer=setTimeout(()=>sync(),wait)
  }
  const parse=raw=>raw&&JSON.parse(raw)
  const options={cache:'no-store',redirect:'error'}
  async function sync(){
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
      const restore=!!restoreRevision&&restoreRevision===info.revision
      restoreRevision=null
      if(!waiting&&!restore){
        if(previous&&previous.revision===info.revision){display(info);return}
        if(!raw&&checked&&checked.revision===info.revision){display({...info,state:checked.state});return}
      }
      const started=edits
      const entries=portalTransfer.capture()
      const body=JSON.stringify({...active,entries,known:previous?.known??null,restore,restoreRevision:restore?info.revision:undefined})
      const result=await fetch(endpoint,{...options,method:'PUT',signal:AbortSignal.timeout(14000),
        headers:{'Content-Type':'application/json'},body})
      if(!result.ok)throw Error()
      const data=await result.json()
      if(data.state!=='ok'){
        if(!raw&&edits===started&&['empty','available'].includes(data.state)){
          checked={state:data.state,revision:info.revision}
          waiting=false
        }
        display({...info,state:data.state})
        return
      }
      await bookStore.change(()=>{
        if(raw!==bookStore.getItem(receipt)||JSON.stringify(entries)!==JSON.stringify(portalTransfer.capture())){
          waiting=again=true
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
      if(again){again=false;request(230,false)}
    }
  }
  function start(stamp){
    if(!stamp||active||config.demo||!bookStore.available)return
    active=stamp
    window.addEventListener('orbit:stored',e=>{if(portalTransfer.shared(e.detail))request()})
    bookStore.watch(({key})=>{if(key===null||portalTransfer.shared(key))request()})
    // Returning to the tab checks the server revision. Only capture a full
    // copy on an edit, changed revision, explicit refresh or initial load.
    const resume=()=>request(230,false)
    window.addEventListener('focus',resume)
    window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden)resume()
      else if(waiting)sync()
    })
    setInterval(()=>{if(!document.hidden)sync()},60000)
    request(0)
  }
  function restore(){
    if(status.state!=='available'||!status.revision)return
    restoreRevision=status.revision
    return sync()
  }
  return {start,status:()=>status,recheck:()=>request(0),restore}
})()
