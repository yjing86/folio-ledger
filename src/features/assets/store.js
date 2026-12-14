// Browser overrides only store changed fields. A later daily import can still append
// service charges to a device whose favourite flag, image or note was edited here.
function createAssetStore(seed,iso,storage){
  const key='folio-devices-v1'
  const original=new Map(seed.map(a=>[a.id,validateAsset(a,iso)]))
  let items,changes,error
  function materialize(patches){
    const data=new Map(original)
    const owners=new Set(),seen=new Set()
    for(const {id,patch,known} of patches){
      if(typeof id!=='string'||seen.has(id))throw Error('设备备份中有重复项。')
      seen.add(id)
      if(patch===null){data.delete(id);continue}
      const src=original.get(id)
      const item={...src,...patch,id}
      if(src&&patch.extras&&Number.isInteger(known)){
        const ids=new Set(assetLinks(item))
        item.extras=patch.extras.concat(src.extras.slice(known).filter(e=>!e.links.some(k=>ids.has(k))))
      }
      data.set(id,validateAsset(item,iso))
    }
    for(const a of data.values()){
      for(const id of assetLinks(a)){
        if(owners.has(id))throw Error('同一笔流水关联了多件设备，请先解除重复关联。')
        owners.add(id)
      }
    }
    return data
  }
  function read(){
    try{
      const list=JSON.parse(storage.getItem(key)||'[]')
      items=materialize(list)
      changes=new Map(list.map(r=>[r.id,r]))
      error=''
    }catch{
      items=new Map(original)
      error='无法读取本机修改，已保留原存储并显示导入数据。'
    }
  }
  function commit(next){
    const list=[...next.values()]
    const data=materialize(list)
    try{storage.setItem(key,JSON.stringify(list))}
    catch{throw Error('没有保存成功。请检查浏览器存储空间，或换一张更小的设备图片。')}
    items=data
    changes=next
    error=''
  }
  const version=id=>JSON.stringify(changes?.get(id)??null)
  function write(asset,id=asset?.id||'u-'+crypto.randomUUID(),expected=version(id)){
    if(error)throw Error(error)
    // storage events may arrive after the user clicks save.
    read()
    if(error)throw Error(error)
    if(expected!==version(id))throw Error('另一窗口修改了这件设备。请保留草稿，重新打开后核对。')
    const next=new Map(changes), src=original.get(id)
    if(!asset){
      if(src)next.set(id,{id,patch:null})
      else next.delete(id)
    }else{
      const patch={...asset,id}
      if(src)for(const [k,v] of Object.entries(src)){
        if(JSON.stringify(patch[k])===JSON.stringify(v))delete patch[k]
      }
      next.set(id,{id,patch,known:src?.extras.length})
    }
    commit(next)
    return id
  }
  read()
  return {write,read,key,version,all:()=>[...items.values()],get:id=>items.get(id),error:()=>error,
    snapshot:()=>[...changes.values()],preview:list=>materialize(list).size,
    restore:(list,expected)=>{
      if(storage.getItem(key)!==expected)throw Error('预览后设备记录有更新，请先重新核对。')
      materialize(list)
      commit(new Map(list.map(r=>[r.id,r])))
    }}
}
