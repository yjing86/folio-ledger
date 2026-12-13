// Sort the filtered ledger once, before pagination and CSV export.
function createLedgerSort({quote,group,kind,merchant}){
  const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'})
  const statuses=new Map(['待确认','计划','已入账','忽略'].map((label,index)=>[label,index]))
  const time=['从旧到新','从新到旧']
  const text=['正序 A–Z','倒序 Z–A']
  const fields={
    date:{label:'交易日期',read:r=>r.日期,labels:time,initial:'desc'},
    amount:{label:'金额',read:(r,base)=>quote(r,base)?.value,labels:['从小到大','从大到小'],initial:'desc'},
    month:{label:'月份',read:r=>r.日期?.length>=7?r.日期.slice(0,7):null,labels:time,initial:'desc'},
    year:{label:'年份',read:r=>r.日期?.slice(0,4),labels:time,initial:'desc'},
    group:{label:'大类',read:group,labels:text},
    category:{label:'细分类',read:r=>r.分类,labels:text},
    merchant:{label:'商户 / 备注',read:merchant,labels:text},
    kind:{label:'收支类型',read:kind,labels:text},
    currency:{label:'币种',read:r=>r.币种,labels:text},
    channel:{label:'支付渠道',read:r=>r.渠道,labels:text},
    source:{label:'来源',read:r=>r.来源,labels:text},
    status:{label:'状态',read:r=>statuses.get(r.状态),labels:['待确认优先','忽略优先']}
  }
  function normalize(raw){
    const rules=[],seen=new Set()
    for(const rule of Array.isArray(raw)?raw:[]){
      const {key,dir}=rule||{}
      if(typeof key!=='string'||!Object.hasOwn(fields,key)||seen.has(key)||!['asc','desc'].includes(dir))continue
      rules.push({key,dir})
      seen.add(key)
    }
    return rules.length?rules:[{key:'date',dir:'desc'}]
  }
  function sort(rows,rules,base){
    const order=normalize(rules)
    if(!order.some(r=>r.key==='date'))order.push({key:'date',dir:'desc'})
    const keys=order.map(({key,dir})=>({read:fields[key].read,sign:dir==='asc'?1:-1,plain:['date','month','year'].includes(key)}))
    // Cache expensive lookups, particularly FX, once per row and requested field.
    const prepared=rows.map(row=>({row,values:keys.map(({read})=>{
      const value=read(row,base)
      if(typeof value==='string')return value.trim()||null
      return Number.isFinite(value)?value:null
    })}))
    prepared.sort((a,b)=>{
      for(let i=0;i<keys.length;i++){
        const x=a.values[i],y=b.values[i]
        if(x===y)continue
        if(x===null||y===null)return x===null?1:-1
        const cmp=typeof x==='number'?x-y:keys[i].plain?(x<y?-1:1):collator.compare(x,y)
        if(cmp)return cmp*keys[i].sign
      }
      return 0
    })
    return prepared.map(entry=>entry.row)
  }
  return {fields,normalize,sort}
}
