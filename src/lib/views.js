// View state is local to this browser and never part of a financial record.
// Only call this for explicit display choices, never for free text or form data.
const viewPrefs=(()=>{
  const prefix='orbit-view-v1:'
  function read(name,valid,fallback,period=''){
    try{
      const saved=JSON.parse(bookStore.getItem(prefix+name))
      if(saved?.period===period&&valid(saved.value))return saved.value
    }catch{}
    return fallback
  }
  function save(name,value,period=''){
    if(typeof value!=='boolean'&&(typeof value!=='string'||value.length>200))return false
    try{
      bookStore.setItem(prefix+name,JSON.stringify({period,value}))
      return true
    }catch{return false}
  }
  function pick(name,values,fallback,period){
    return read(name,v=>values.includes(v),fallback,period)
  }
  function flag(name,fallback=false){return pick(name,[true,false],fallback)}
  function restore(name,select,period){
    const values=Array.from(select.options||[],o=>o.value)
    const value=pick(name,values,select.value,period)
    if(select.value!==value)select.value=value
    return value
  }
  return {read,save,pick,flag,restore}
})()
