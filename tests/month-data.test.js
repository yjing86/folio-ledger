const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')

const source=readFileSync(resolve(__dirname,'../src/features/reports/month-data.js'),'utf8')
const {monthData,monthAverage}=runInNewContext(source+'\n;({monthData,monthAverage})')
const tx=(date,category,value,kind='expense')=>Object.freeze({日期:date,分类:category,value,kind})
function report(calculate,period,today,rows=[],missing=[],count){
  const flow=list=>list.reduce((sum,r)=>{
    sum[r.kind]+=r.kind==='expense'?-r.value:r.value
    if(r.kind!=='transfer')sum.net+=r.value
    return sum
  },{income:0,expense:0,transfer:0,investment:0,net:0})
  return structuredClone(calculate({period,today,rows:Object.freeze(rows),missing,count,
    bucket:r=>r.kind,signed:r=>r.value,categoryGroup:r=>r.分类==='酒店'?'旅行':r.分类,flow}))
}
const month=(...args)=>report(monthData,...args)
const average=(...args)=>report(monthAverage,...args)

test('partial January compares only the elapsed calendar days of the previous December',()=>{
  const m=month('2030-01','2030-01-03',[
    tx('2029-12-03','酒店',-250),
    tx('2029-12-04','酒店',-820),
    tx('2029','年度结算',2000,'investment'),
    tx('2030','历史补充',100,'income'),
    tx('2030-01-03','酒店',-35),
    tx('2030-01-01','餐饮',-25),
    tx('2030-01-04','餐饮',-95)
  ],[{日期:'2029-12-04'},{日期:'2030'}])
  assert.equal(m.previous,'2029-12')
  assert.equal(m.partial,true)
  assert.equal(m.days,3)
  assert.equal(m.priorDays,3)
  assert.equal(m.canCompare,true)
  assert.equal(m.current.rows.length,2)
  assert.equal(m.prior.rows.length,1)
  assert.deepEqual(m.series,{current:[25,25,60],prior:[0,0,250]})
  assert.deepEqual(m.changes,[
    {name:'旅行',value:35,before:250,delta:-215},
    {name:'餐饮',value:25,before:0,delta:25}
  ])
})

test('completed months compare entire periods and in-progress months cap the prior cut-off',()=>{
  const feb=month('2028-02','2028-03-31',[tx('2028-02-29','交通',-10),tx('2028-01-31','餐饮',-5)])
  assert.equal(feb.partial,false)
  assert.equal(feb.days,29)
  assert.equal(feb.priorDays,31)
  assert.equal(feb.series.current.at(-1),10)
  assert.equal(feb.series.prior.at(-1),5)
  assert.deepEqual(feb.changes.at(-1),{name:'餐饮',value:0,before:5,delta:-5})
  for(const [year,length] of [[2028,29],[2029,28]]){
    const march=month(year+'-03',year+'-03-30')
    assert.equal(march.days,30)
    assert.equal(march.priorDays,length)
    assert.equal(march.series.prior.length,length)
  }
})

test('tuition counts as spending, refunds reduce it and transfers stay separate',()=>{
  const m=month('2032-04','2032-04-04',[
    tx('2032-04-01','餐饮',350),tx('2032-04-01','餐饮',-50),
    tx('2032-04-02','学费',-11000),tx('2032-04-03','学费',1000),
    tx('2032-04-04','工资',100,'income'),tx('2032-04-04','投资收益',50,'investment'),
    tx('2032-04-03','家庭支持',450,'transfer'),tx('2032-04-02','公积金提取',200,'transfer'),
    tx('2032-04-03','住房押金',-500,'transfer')
  ])
  assert.equal(m.current.rows.length,9)
  assert.equal(m.current.transfer,150)
  assert.equal(m.current.income,100)
  assert.equal(m.current.net,-9550)
  assert.equal(m.current.expense,9700)
  assert.deepEqual(m.series.current,[-300,10700,9700,9700])
  assert.deepEqual(m.changes,[
    {name:'学费',value:10000,before:null,delta:null},
    {name:'餐饮',value:-300,before:null,delta:null}
  ])
})

test('a missing quote on either side prevents comparison without hiding priced transactions',()=>{
  const rows=[tx('2030-04-06','餐饮',-20),tx('2030-03-01','交通',-75)]
  for(const date of ['2030-04-04','2030-03-02']){
    const m=month('2030-04','2030-04-09',rows,[{日期:date}])
    assert.equal(m.current.missing+m.prior.missing,1)
    assert.equal(m.canCompare,false)
    assert.deepEqual(m.changes,[{name:'餐饮',value:20,before:null,delta:null}])
  }
})

test('empty, transfer-only, and future periods do not create comparisons against zero',()=>{
  for(const period of ['2030-03','2030-04']){
    const entry=tx(period+'-01','餐饮',-30)
    const other=period==='2030-03'?'2030-04':'2030-03'
    for(const rows of [[entry],[entry,tx(other+'-01','家庭支持',50,'transfer')]]){
      assert.equal(month('2030-04','2030-04-09',rows).canCompare,false)
    }
  }
  const future=month('2030-05','2030-04-09')
  assert.equal(future.canCompare,false)
  assert.deepEqual(future.series,{current:[],prior:[]})
  assert.deepEqual(future.changes,[])
})

test('the three-month average compares three adjacent periods using only days elapsed in the selected month',()=>{
  const m=average('2032-02','2032-02-03',[
    tx('2031-10-01','餐饮',-800),tx('2031-11-01','酒店',-80),
    tx('2031-11-02','餐饮',-40),tx('2031-11-04','餐饮',-1000),
    tx('2031-12-02','学费',-95),tx('2031-12-01','工资',900,'income'),
    tx('2032-01-01','餐饮',-45),tx('2032-01-03','餐饮',5),
    tx('2032-01-02','家庭支持',180,'transfer'),tx('2032-01-02','投资收益',6,'investment'),
    tx('2032-02-02','餐饮',-100),tx('2032-02-03','购物',-30)
  ],[{日期:'2032-01-04'}],3)
  assert.equal(m.count,3)
  assert.equal(m.previous,'2032-01')
  assert.deepEqual(m.periods,['2031-11','2031-12','2032-01'])
  assert.equal(m.canCompare,true)
  assert.deepEqual(m.incomplete,[])
  assert.equal(m.prior.rows.length,8)
  assert.equal(m.prior.missing,0)
  assert.equal(m.prior.income,300)
  assert.equal(m.prior.expense,85)
  assert.equal(m.prior.investment,2)
  assert.equal(m.prior.transfer,60)
  assert.equal(m.prior.net,217)
  assert.deepEqual(m.series.prior,[42,87,85])
  assert.deepEqual(m.changes,[
    {name:'餐饮',value:100,before:27,delta:73},
    {name:'学费',value:0,before:32,delta:-32},
    {name:'购物',value:30,before:0,delta:30},
    {name:'旅行',value:0,before:27,delta:-27}
  ])
})

test('shorter months keep their month-end total through the last comparison day',()=>{
  const rows=[
    tx('2028-01-31','交通',-30),tx('2028-02-29','交通',-60),
    tx('2028-03-30','交通',-90),tx('2028-03-31','交通',-45),
    tx('2028-04-05','交通',-5)
  ]
  const full=average('2028-04','2028-05-01',rows,[],3)
  assert.equal(full.days,30)
  assert.equal(full.priorDays,31)
  assert.deepEqual(full.series.prior.slice(-4),[0,20,50,75])
  assert.equal(full.series.prior.at(-1),full.prior.expense)
  const partial=average('2028-04','2028-04-30',rows,[],3)
  assert.equal(partial.priorDays,30)
  assert.deepEqual(partial.series.prior.slice(-3),[0,20,50])
  assert.equal(partial.prior.expense,50)
})

test('a missing, transfer-only or unpriced month disables the entire comparison without skipping periods',()=>{
  const rows=[
    tx('2030-01-01','交通',-200),tx('2030-02-01','住房押金',-500,'transfer'),
    tx('2030-04-02','餐饮',-10),tx('2030-05-02','购物',-50),tx('2030-05-03','交通',-75)
  ]
  const m=average('2030-05','2030-05-07',rows,[{日期:'2030-04-06'},{日期:'2030-04-07'}],3)
  assert.equal(m.canCompare,false)
  assert.deepEqual(m.incomplete,['2030-02','2030-03','2030-04'])
  assert.equal(m.prior.missing,2)
  assert.equal(m.prior.rows.length,2)
  assert.deepEqual(m.changes,[
    {name:'交通',value:75,before:null,delta:null},
    {name:'购物',value:50,before:null,delta:null}
  ])
  const now=average('2030-05','2030-05-07',rows,[{日期:'2030-05-01'}],1)
  assert.equal(now.canCompare,false)
  assert.deepEqual(now.incomplete,[])
})

test('one month preserves the original report and longer windows round both signs once at the end',()=>{
  const rows=Array.from({length:12},(_,i)=>tx('2031-'+String(i+1).padStart(2,'0')+'-01','餐饮',-1))
  rows.push(tx('2031-12-01','购物',-3),tx('2032-01-01','交通',-20))
  const {periods,incomplete,count,...single}=average('2032-01','2032-01-07',rows,[],1)
  assert.deepEqual(single,month('2032-01','2032-01-07',rows))
  const half=average('2032-01','2032-01-07',rows,[],6)
  assert.equal(half.prior.expense,2)
  assert.equal(half.prior.net,-2)
  assert.equal(half.changes.find(c=>c.name==='购物').before,1)
  const full=average('2032-01','2032-01-07',rows,[],12)
  assert.deepEqual(average('2032-01','2032-01-07',rows),full)
  assert.equal(full.periods[0],'2031-01')
  assert.equal(full.prior.expense,1)
  assert.equal(full.prior.net,-1)
  assert.equal(full.prior.rows.length,13)
})
