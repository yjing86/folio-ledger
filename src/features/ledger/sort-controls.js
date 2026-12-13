// Keep changes in a draft until Apply. The preference contains field names and directions only.
function ledgerSortControls({root,get,node,icon,sorter,apply,base}){
  const {fields,normalize}=sorter
  const storage='finance-ledger-sort-v1'
  const quick=get('sort'),panel=get('sort-panel'),list=get('sort-rules'),open=get('sort-open')
  const presets={
    new:[{key:'date',dir:'desc'}],old:[{key:'date',dir:'asc'}],
    high:[{key:'amount',dir:'desc'}],low:[{key:'amount',dir:'asc'}],
    monthly:[{key:'month',dir:'desc'},{key:'amount',dir:'desc'}],
    grouped:[{key:'group',dir:'asc'},{key:'amount',dir:'desc'}],
    review:[{key:'status',dir:'asc'},{key:'date',dir:'desc'}]
  }
  const columns=[...root.querySelectorAll('[data-sort-key]')]
  const initial=key=>({key,dir:fields[key].initial||'asc'})
  const reverse=dir=>dir==='asc'?'desc':'asc'
  function read(){
    try{return normalize(JSON.parse(bookStore.getItem(storage)))}
    catch{return normalize(null)}
  }
  let rules=read(),draft=[]
  function describe(){
    const summary=rules.map(({key,dir})=>fields[key].label+(dir==='asc'?' ↑':' ↓')).join('  ›  ')
    const match=Object.keys(presets).find(k=>JSON.stringify(presets[k])===JSON.stringify(rules))
    const custom=quick.querySelector('[value="custom"]')
    custom.hidden=!!match
    custom.textContent=!match&&rules.length===1?summary:'自定义组合'
    quick.value=match||'custom'
    quick.title=summary
    open.title='设置排序优先级 · '+summary
    get('sort-count').hidden=rules.length===1
    get('sort-count').textContent=rules.length
    const sequence=get('sort-sequence')
    sequence.hidden=rules.length===1
    sequence.replaceChildren()
    if(!sequence.hidden){
      rules.forEach(({key,dir},index)=>{
        const b=node('button','sort-chip')
        b.append(node('span','sort-rank',index+1),fields[key].label,dir==='asc'?' ↑':' ↓')
        b.title='切换'+fields[key].label+'的排序方向'
        b.onclick=()=>{
          const next=normalize(rules)
          next[index].dir=reverse(dir)
          commit(next)
          sequence.children[index].focus({preventScroll:true})
        }
        sequence.append(b)
      })
      if(rules.some(r=>r.key==='amount'))sequence.append(node('span','sort-unit','金额折合 '+base()))
    }
    for(const button of columns){
      const key=button.dataset.sortKey,index=rules.findIndex(r=>r.key===key)
      const current=rules[index]
      button.classList.toggle('ld-sorted',!!current)
      button.lastElementChild.textContent=current?((rules.length>1?index+1+' ':'')+(current.dir==='asc'?'↑':'↓')):'↕'
      const name=fields[key].label
      button.title='按'+name+'排序，按住 Shift 点击可追加条件'
      button.setAttribute('aria-label',name+(current?'，第 '+(index+1)+' 优先，'+fields[key].labels[Number(current.dir==='desc')]:'')+'，点击排序')
    }
  }
  function commit(next){
    rules=normalize(next)
    try{bookStore.setItem(storage,JSON.stringify(rules))}catch{}
    apply()
  }
  quick.onchange=()=>{if(presets[quick.value])commit(presets[quick.value])}
  for(const button of columns)button.onclick=event=>{
    const key=button.dataset.sortKey
    const next=normalize(rules)
    const current=next.find(r=>r.key===key)
    if(current)current.dir=reverse(current.dir)
    if(!event.shiftKey)return commit([current||initial(key)])
    if(!current)next.push(initial(key))
    commit(next)
  }
  function draw(index,focus='field'){
    list.replaceChildren()
    const used=new Set(draft.map(r=>r.key))
    for(const [i,rule] of draft.entries()){
      const field=fields[rule.key]
      const row=node('div','sort-rule')
      row.append(node('span','sort-rank',i+1))
      function select(role,label,items,value,change){
        const control=node('select','sort-'+role)
        control.setAttribute('aria-label','第 '+(i+1)+' 条'+label)
        for(const [id,name] of items)control.add(new Option(name,id,false,id===value))
        control.onchange=()=>change(control.value)
        row.append(control)
      }
      select('field','排序字段',Object.entries(fields).filter(([k])=>k===rule.key||!used.has(k)).map(([k,v])=>[k,v.label]),rule.key,key=>{
        draft[i]=initial(key)
        draw(i)
      })
      select('direction','排序方向',[['asc',field.labels[0]],['desc',field.labels[1]]],rule.dir,dir=>{rule.dir=dir})
      function action(name,label,disabled,handler){
        const b=node('button','sort-'+name)
        b.type='button'
        b.title=label
        b.setAttribute('aria-label',label+'第 '+(i+1)+' 条条件')
        b.innerHTML=icon(name)
        b.disabled=disabled
        b.onclick=handler
        row.append(b)
      }
      function move(step){
        const j=i+step
        draft.splice(j,0,...draft.splice(i,1))
        draw(j,j+step>=0&&j+step<draft.length?(step<0?'up':'down'):'field')
      }
      action('up','上移',!i,()=>move(-1))
      action('down','下移',i===draft.length-1,()=>move(1))
      action('x','删除',draft.length===1,()=>{
        draft.splice(i,1)
        draw(Math.min(i,draft.length-1))
      })
      list.append(row)
    }
    get('sort-add').disabled=used.size===Object.keys(fields).length
    get('sort-note').textContent=(used.has('amount')?'金额按折合 '+base()+' 的绝对值比较。':'')+
      (used.has('status')?'状态正序为待确认、计划、已入账、忽略。':'')+'缺失值在同组内排到最后。'
    if(index!=null)list.children[index].querySelector('.ld-sort-'+focus).focus()
  }
  open.onclick=()=>{
    draft=normalize(rules)
    draw()
    panel.showModal()
    panel.scrollTop=0
  }
  get('sort-add').onclick=()=>{
    const key=Object.keys(fields).find(k=>!draft.some(rule=>rule.key===k))
    if(key){draft.push(initial(key));draw(draft.length-1)}
  }
  get('sort-reset').onclick=()=>{draft=normalize(null);draw(0)}
  get('sort-cancel').onclick=get('sort-close').onclick=()=>panel.close()
  get('sort-apply').onclick=()=>{panel.close();commit(draft)}
  return {ordered:rows=>sorter.sort(rows,rules,base()),describe,close:()=>panel.close()}
}
