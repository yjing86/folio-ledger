// Serialize the complete read / check / write step, not just setItem.
// All finance mutations share one lock because a migration may span many keys.
// The lock holds no user data and is released even when a tab exits.
function createWriteGate({locks,space,notify,timeout=8000}){
  const busy=new WeakSet()
  const unavailable='当前浏览器无法保护多窗口写入，未保存。请使用新版 Safari 或 Chrome 从本机启动器打开 Orbit。'
  function change(work,control,fail=notify){
    if(control&&busy.has(control))return Promise.resolve(false)
    if(!locks?.request){fail(unavailable);return Promise.resolve(false)}
    if(control){
      busy.add(control)
      control.setAttribute?.('aria-busy','true')
    }
    const abort=new AbortController()
    const timer=setTimeout(()=>abort.abort(),timeout)
    let entered=false
    return Promise.resolve().then(()=>locks.request('orbit:'+space+':edit',{mode:'exclusive',signal:abort.signal},()=>{
      clearTimeout(timer)
      if(abort.signal.aborted||control?.isConnected===false)return false
      const dialog=control?.closest?.('dialog')
      if(dialog&&!dialog.open)return false
      entered=true
      return work()
    })).catch(error=>{
      fail(entered?(error?.message||'更改未保存，请保留草稿再试。'):
        abort.signal.aborted?'另一窗口仍在保存，本次未写入。请保留草稿并稍后重试。':unavailable)
      return false
    }).finally(()=>{
      clearTimeout(timer)
      if(control){busy.delete(control);control.removeAttribute?.('aria-busy')}
    })
  }
  return {change,available:Boolean(locks?.request),unavailable}
}
