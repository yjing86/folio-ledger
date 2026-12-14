// Keep the user's queue independent of product type, search and application status.
function termStatus(checked,day,expires,localDay=day){
  const dateOk=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
  // Review stamps use the book date. A product's final valid day uses its own region.
  if(!dateOk(day)||!dateOk(checked)||checked>day)return '未核对'
  if(expires&&(!dateOk(expires)||!dateOk(localDay)||expires<localDay))return '已过期'
  return ''
}
function createPlannerCatalog(products,types,unconfirmed=()=>false){
  const compact=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/[\s·™®./-]/g,'')
  const aliases={'Chase':'大通 摩根大通','Bank of America':'BOA BofA 美国银行','Amex':'American Express 美国运通','Citi':'花旗','U.S. Bank':'USB US Bank','Wells Fargo':'富国银行','Capital One':'C1 第一资本'}
  const codes={csr:'csr',csp:'csp',cff:'cff',cfu:'cfu',bl:'boundless',cic:'cic',ciu:'ciu',cip:'cip',csrb:'csrb',bcp:'bcp',bce:'bce'}
  const index=new Map(products.map(p=>{
    const name=compact([p.issuer,p.name,p.id,p.alias,aliases[p.issuer]].join(' '))
    const text=compact([name,p.kind,types[p.kind],p.kind==='debit'?'借记卡 储蓄卡':'信用卡',p.category,p.pitch,p.earn,p.fit,p.watch,...p.benefits].join(' '))
    return [p.id,{name,text}]
  }))
  const scopes={
    mine:s=>s==='wish',
    all:()=>true,
    progress:s=>['applied','opened','later','declined'].includes(s)
  }
  const fees={
    free:p=>p.fee===0,
    low:p=>p.kind!=='debit'&&p.fee>0&&p.fee<=100,
    high:p=>p.kind!=='debit'&&p.fee>100,
    monthly:p=>p.kind==='debit'&&p.fee>0
  }
  const annual=p=>Math.round(p.fee*100)*(p.kind==='debit'?12:1)/100
  function costRange(rows){
    const perYear=rows.map(annual)
    const low=Math.min(...perYear),high=Math.max(...perYear)
    return {low,high,spread:Math.round((high-low)*100)/100}
  }
  const rank={applied:0,later:1,opened:2,declined:3}
  function query(cards,{scope='all',kind,issuer,category,cost,status,search='',order}={}){
    const terms=search.trim().split(/\s+/).map(compact).filter(Boolean)
    const counts={mine:0,all:products.length,progress:0}
    const matches=[]
    let inCatalog=0
    for(const p of products){
      const saved=cards[p.id]||{}
      if(scopes.mine(saved.status))counts.mine++
      if(scopes.progress(saved.status))counts.progress++
      if((kind&&kind!==p.kind)||(issuer&&issuer!==p.issuer)||(category&&category!==p.category)||
        (cost&&(unconfirmed(p)||!fees[cost](p)))||(status&&status!==(saved.status||'none')))continue
      const {name,text}=index.get(p.id)
      if(!terms.every(t=>Object.hasOwn(codes,t)?codes[t]===p.id:text.includes(t)||compact(saved.note).includes(t)))continue
      inCatalog++
      if(scopes[scope](saved.status))matches.push({p,saved,score:terms.filter(t=>name.includes(t)).length})
    }
    const date=item=>isMonth(item.saved.target)?item.saved.target:'z'
    matches.sort((a,b)=>{
      if(order==='fee'){
        const left=!!unconfirmed(a.p),right=!!unconfirmed(b.p)
        return Number(left)-Number(right)||(left?0:annual(a.p)-annual(b.p))
      }
      if(order==='issuer')return a.p.issuer.localeCompare(b.p.issuer,'en')||a.p.name.localeCompare(b.p.name,'en')
      if(order==='month')return date(a).localeCompare(date(b))
      if(a.score!==b.score)return b.score-a.score
      if(scope==='progress')return rank[a.saved.status]-rank[b.saved.status]
      if(scope==='mine')return Number(Boolean(b.saved.pinned))-Number(Boolean(a.saved.pinned))||date(a).localeCompare(date(b))
      return 0
    })
    return {rows:matches.map(m=>m.p),counts,inCatalog}
  }
  return {query,costRange,annual}
}
