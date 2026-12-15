const systemDark = matchMedia('(prefers-color-scheme: dark)')
const config = /*app-config*/null
/* @include lib/write-gate.js */
const bookStore={
  ...createWriteGate({locks:navigator.locks,space:config.demo?'demo':'personal',notify:message=>alert(message)}),
  getItem(k){return window['localStorage'].getItem((config.demo?'folio-demo:':'')+k)},
  setItem(k,v){
    window['localStorage'].setItem((config.demo?'folio-demo:':'')+k,v)
    if(!config.demo)window.dispatchEvent(new CustomEvent('orbit:stored',{detail:k}))
  },
  watch(handler){
    window.addEventListener('storage',event=>{
      if(!event.key)return handler({key:null})
      const prefix='folio-demo:'
      if(event.key.startsWith(prefix)!==config.demo)return
      handler({key:config.demo?event.key.slice(prefix.length):event.key})
    })
  }
}
function readAppearance(){
  try {
    const mode=bookStore.getItem('finance-mode')
    if(mode==='light'||mode==='dark')return mode
  } catch {}
  return 'auto'
}
let preference=readAppearance()
function applyMode() {
  document.documentElement.dataset.mode = preference === 'auto' ? (systemDark.matches ? 'dark' : 'light') : preference
  for (const button of document.querySelectorAll('#mode button')) {
    button.setAttribute('aria-pressed', button.dataset.mode === preference)
  }
}
systemDark.addEventListener('change',()=>{if(preference==='auto')applyMode()})
bookStore.watch(({key})=>{
  if(key!==null&&key!=='finance-mode')return
  const next=readAppearance()
  if(next===preference)return
  preference=next
  applyMode()
  if(typeof slideSelection==='function')slideSelection(document.getElementById('mode'),false)
})
applyMode()
