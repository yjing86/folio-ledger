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
  // A restored directory can have a new identity. Reconnect only when every
  // shared key and serialized value matches the server, without sending data.
  async function matchCopy(info,raw){
    if(!/^[a-f0-9]{64}$/.test(info.revision)||!globalThis.crypto?.subtle)return false
    const entries=portalTransfer.capture(),keys=Object.keys(entries).sort()
    if(!keys.length)return false
    const bytes=new TextEncoder()
    async function hash(value){
      const result=await crypto.subtle.digest('SHA-256',bytes.encode(value))
      return Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,'0')).join('')
    }
    const packed=JSON.stringify(keys.map(key=>[key,entries[key]]))
    if(await hash(packed)!==info.revision)return false
    const known=Object.fromEntries(await Promise.all(keys.map(async k=>[k,await hash(entries[k])])))
    let matched=false
    await bookStore.change(()=>{
      if(raw!==bookStore.getItem(receipt)||JSON.stringify(entries)!==JSON.stringify(portalTransfer.capture()))return
      bookStore.setItem(receipt,JSON.stringify({workspace:active.workspace,revision:info.revision,known}))
      waiting=false
      matched=true
    },null,()=>{})
    return matched
  }
  // Inspect the current server revision with an empty submission. Nothing
  // from browser storage leaves the browser until the user accepts the plan.
  async function exchange(change){
    const result=await fetch(endpoint,{...options,method:'PUT',signal:AbortSignal.timeout(14000),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({...active,...change})})
    if(!result.ok)throw Error()
    return result.json()
  }
  function describe(key,value){
    if(key.startsWith('finance-v1:'))return [value.done?'已勾选':'未勾选',value.date,value.note].filter(Boolean).join(' · ')
    return JSON.stringify(value,null,2)
  }
  async function review(){
    if(running||!['workspace','conflict'].includes(status.state))return
    running=true
    try{
      const raw=bookStore.getItem(receipt),prior=parse(raw),entries=portalTransfer.capture()
      const remote=await exchange({known:{},entries:{}})
      if(remote.state!=='ok'||!remote.revision)throw Error()
      const other=remote.pull
      portalTransfer.validateCopy(other)
      const conflicts=[],next={...entries},pull={}
      let added=0,quotes=false
      for(const key of new Set([...Object.keys(entries),...Object.keys(other)])){
        const local=entries[key],saved=other[key]
        if(local===saved)continue
        if(local===undefined){pull[key]=saved;continue}
        if(saved===undefined){added++;continue}
        if(key==='finance-quotes-v1'){quotes=true;continue}
        const base=prior?.known?.[key]
        if(base&&base===remote.known[key]){added++;continue}
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(local))
        const ours=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
        if(base===ours){pull[key]=saved;continue}
        conflicts.push({key,local:describe(key,parse(local)),saved:describe(key,parse(saved))})
      }
      const count=Object.keys(pull).length
      const choices=await choose(conflicts,added,count,quotes)
      if(!choices)return
      for(const {key} of conflicts)if(choices.get(key)==='saved')pull[key]=other[key]
      Object.assign(next,pull)
      const unchanged=()=>raw===bookStore.getItem(receipt)&&JSON.stringify(entries)===JSON.stringify(portalTransfer.capture())
      if(!unchanged())throw Error()
      // Keep the original browser values private and out of the sync allowlist.
      if(count||conflicts.length){
        const saved=JSON.stringify({raw,entries,at:new Date().toISOString()})
        const key='orbit-before-reconnect-v1'
        bookStore.setItem(key,saved)
        if(bookStore.getItem(key)!==saved)throw Error()
      }
      const data=await exchange({entries:next,known:remote.known,restore:true,restoreRevision:remote.revision})
      if(data.state!=='ok')throw Error()
      let complete=false
      await bookStore.change(()=>{
        if(!unchanged())return
        applying=true
        try{
          portalTransfer.receive({...pull,...data.pull})
          bookStore.setItem(receipt,JSON.stringify({workspace:active.workspace,revision:data.revision,known:data.known}))
          waiting=false
          complete=true
          display({...status,state:'ready',revision:data.revision,updated:data.updated})
        }finally{applying=false}
      },null,()=>{})
      if(!complete)throw Error()
    }catch{
      alert('记录已变化或无法安全合并。请保留浏览器数据，重新核对。')
    }finally{
      running=false
      if(again){again=false;request(230,false)}
    }
  }
  function choose(conflicts,added,count,quotes){
    const modal=document.createElement('dialog')
    modal.className='fl-copy-review'
    function add(parent,tag,text){
      const el=document.createElement(tag)
      el.textContent=text
      parent.append(el)
      return el
    }
    add(modal,'h3','核对浏览器与本机记录')
    modal.setAttribute('aria-label','核对浏览器与本机记录')
    add(modal,'p','将同步到当前 Orbit 工作台。浏览器提供 '+added+' 项，本机补入 '+count+' 项。'+(quotes?'汇率按日保留较新报价。':'')+'相同记录只保留一份。')
    const choices=new Map()
    if(conflicts.length)add(modal,'p','以下记录两边不同，请逐项选择要保留的版本。')
    const submit=document.createElement('button')
    for(const [i,row] of conflicts.entries()){
      const field=add(modal,'fieldset','')
      add(field,'legend',portalTransfer.label(row.key))
      for(const [side,name] of [['local','浏览器'],['saved','本机']]){
        const label=add(field,'label',''),radio=add(label,'input','')
        radio.type='radio'
        radio.name='choice-'+i
        radio.onchange=()=>{choices.set(row.key,side);submit.disabled=choices.size!==conflicts.length}
        add(label,'b',name)
        add(label,'pre',row[side])
      }
    }
    const actions=add(modal,'footer','')
    add(actions,'button','取消').onclick=()=>modal.close()
    submit.textContent='合并并恢复同步'
    submit.disabled=!!conflicts.length
    submit.onclick=()=>modal.close('apply')
    actions.append(submit)
    document.body.append(modal)
    return new Promise(resolve=>{
      modal.onclose=()=>{modal.remove();resolve(modal.returnValue==='apply'?choices:null)}
      modal.showModal()
    })
  }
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
      const moved=previous&&previous.workspace!==active.workspace
      if(moved){
        if(await matchCopy(info,raw))display(info)
        else display({...info,state:'workspace'})
        return
      }
      const restore=!!restoreRevision&&restoreRevision===info.revision
      restoreRevision=null
      if(!waiting&&!restore){
        if(previous&&previous.revision===info.revision){display(info);return}
        if(!raw&&checked&&checked.revision===info.revision){display({...info,state:checked.state});return}
      }
      const started=edits
      const entries=portalTransfer.capture()
      const data=await exchange({entries,known:previous?.known??null,restore,
        restoreRevision:restore?info.revision:undefined})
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
  return {start,review,status:()=>status,recheck:()=>request(0),restore}
})()
