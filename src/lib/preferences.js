const systemDark = matchMedia('(prefers-color-scheme: dark)')
const config = /*app-config*/null
/* @include lib/write-gate.js */
const bookStore={
  ...createWriteGate({locks:navigator.locks,space:config.demo?'demo':'personal',notify:message=>alert(message)}),
  getItem(k){return window['localStorage'].getItem((config.demo?'folio-demo:':'')+k)},
  setItem(k,v){window['localStorage'].setItem((config.demo?'folio-demo:':'')+k,v)},
  watch(handler){
    window.addEventListener('storage',event=>{
      if(!event.key)return handler({key:null})
      const prefix='folio-demo:'
      if(event.key.startsWith(prefix)!==config.demo)return
      handler({key:config.demo?event.key.slice(prefix.length):event.key})
    })
  }
}
let preference = 'auto'
try { preference = bookStore.getItem('finance-mode') || 'auto' } catch {}
function applyMode() {
  document.documentElement.dataset.mode = preference === 'auto' ? (systemDark.matches ? 'dark' : 'light') : preference
  for (const button of document.querySelectorAll('#mode button')) {
    button.setAttribute('aria-pressed', button.dataset.mode === preference)
  }
}
systemDark.addEventListener('change',applyMode)
applyMode()
