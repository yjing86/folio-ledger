const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {runInNewContext}=require('node:vm')

const source=['monthly','trends'].map(name=>
  readFileSync(resolve(__dirname,'../src/features/reports/'+name+'.js'),'utf8')).join('\n')
const tx=(日期,分类,value,kind='expense')=>({日期,分类,value,kind})
function history(report,missing=[],period='2032-03',metric='expense'){
  const sum=(rows,fn)=>rows.reduce((n,r)=>n+fn(r),0)
  const api=runInNewContext(source+`\n;({rollingMonths,render(rows,key){trendMetric=key;return yearTrend(rows)}})`,{
    report,missing,today:()=> '2032-03-05',firstMonth:()=> '2032-03',
    bucket:r=>r.kind,signed:r=>r.value,sum,
    flow:rows=>({expense:sum(rows,r=>r.kind==='expense'?-r.value:0),income:sum(rows,r=>r.kind==='income'?r.value:0),net:sum(rows,r=>r.value)}),
    cash:n=>'['+n+']',section:(_,tabs,body)=>tabs+body,empty:text=>text
  })
  const months=api.rollingMonths(period)
  return {months:structuredClone(months),html:api.render(months,metric)}
}

test('the trailing year crosses January and excludes future dates and annual adjustments',()=>{
  const rows=[tx('2031-03-31','餐饮',-900),tx('2031-04-01','交通',-25),
    tx('2031','历史补充',400,'income'),tx('2032','年度结算',500,'investment'),
    tx('2032-02-29','房租',-300),tx('2032-03-05','工资',700,'income'),tx('2032-03-06','交通',-200)]
  const {months,html}=history(rows)
  assert.equal(months.length,12)
  assert.deepEqual(months.filter(m=>m.valid).map(m=>[m.key,m.net]),[
    ['2031-04',-25],['2032-02',-300],['2032-03',700]])
  assert.match(html,/data-partial/)
  const previous=history(rows,[],'2032-02')
  assert.equal(previous.months[0].key,'2031-03')
  assert.equal(previous.months.at(-1).key,'2032-02')
  assert.doesNotMatch(previous.html,/data-partial/)
})

test('unpriced, blank and transfer-only periods stay distinct from a genuine zero',()=>{
  const rows=[tx('2031-12-01','餐饮',-300),tx('2032-02-01','家庭支持',300,'transfer'),
    tx('2032-03-01','购物',-85),tx('2032-03-04','购物',85)]
  const {months,html}=history(rows,[{日期:'2031-12-02'},{日期:'2032-03-22'}])
  assert.deepEqual(months.slice(-4).map(m=>[m.valid,m.incomplete]),[
    [false,true],[false,false],[false,false],[true,false]])
  assert.equal(months.at(-1).net,0)
  assert.match(html,/缺少汇率/)
  assert.equal((html.match(/aria-disabled="true"/g)||[]).length,11)
  assert.doesNotMatch(html,/NaN|Infinity/)
  assert.doesNotMatch(history([]).html,/data-month-key/)
})

test('monthly spending nets refunds, includes tuition and ignores transfers in both directions',()=>{
  const rows=[tx('2032-01-01','住房押金',-700,'transfer'),tx('2032-01-05','购物',-80),
    tx('2032-01-09','学费',-900),tx('2032-02-01','押金退回',700,'transfer'),
    tx('2032-02-03','购物',60),tx('2032-02-07','工资',350,'income'),tx('2032-03-02','交通',-200)]
  const {months,html}=history(rows)
  assert.deepEqual(months.slice(-3).map(m=>[m.expense,m.income,m.net]),[
    [980,0,-980],[-60,350,410],[200,0,-200]])
  assert.ok(html.includes('[460]')) // (980 - 60) / 2, excluding the current month.
  assert.ok(history(rows,[],'2032-03','net').html.includes('[-980]'))
  assert.ok(history(rows,[],'2032-03','income').html.includes('[350]'))
})

test('the completed-month mean rounds a negative half cent away from zero',()=>{
  const {html}=history([tx('2032-01-10','交通',-3),tx('2032-02-02','交通',-4)],[],'2032-03','net')
  assert.match(html,/完整月均值 \[-4\]/)
})

function scenario(rows,options={}){
  const {year='2032',month='',today='2032-03-04',combined=true,currency='CNY',missing=[]}=options
  const dashboard=readFileSync(resolve(__dirname,'../src/features/dashboard/dashboard.js'),'utf8')
  const budget=dashboard.slice(dashboard.indexOf('  function budgeting()'),dashboard.indexOf('  function simulate()'))
  const sum=(rows,fn)=>rows.reduce((n,r)=>n+fn(r),0)
  return runInNewContext(source+'\n'+budget+'\n;budgeting()',{
    year,month,combined,currency,report:rows,missing,today:()=>today,firstMonth:()=>today.slice(0,7),
    bucket:r=>r.kind,signed:r=>r.value,sum,categoryGroup:r=>r.分类==='外卖'?'餐饮':r.分类,
    isBankReward:r=>r.分类==='返现',esc:s=>s,cash:n=>'['+n+']',section:(_,range,content)=>range+content,
    flow:rows=>({expense:sum(rows,r=>r.kind==='expense'?-r.value:0),income:sum(rows,r=>r.kind==='income'?r.value:0)})
  })
}

test('budget uses a full year of closed months and ignores transfers, investments and the open month',()=>{
  const rows=Array.from({length:14},(_,i)=>tx(new Date(Date.UTC(2031,i+1,3)).toISOString().slice(0,10),'外卖',-(i+1)*100))
  rows.push(tx('2031-06-18','工资',120005,'income'),tx('2031-07-13','返现',1200,'income'),
    tx('2032-02-16','餐饮',50),tx('2032-02-25','工资',999999,'transfer'),tx('2032-01-01','餐饮',99999,'investment'))
  const result=scenario(rows)
  assert.match(result,/前 12 个完整月/)
  assert.match(result,/2031-03 至 2032-02/)
  assert.match(result,/value="100.00"/)
  assert.match(result,/data-spent="746" data-dining="746" data-flex="746"/)
  assert.match(result,/餐饮<\/td><td>\[746\]<\/td><td>\[1250\]/)
  assert.match(result,/银行奖励月均 \[100\]/)
  assert.match(scenario(rows,{year:'2031',month:'11'}),/2031-02 至 2031-10/)
  assert.match(scenario(rows,{year:'2031'}),/2031-02 至 2031-12/)
  assert.match(scenario(rows,{month:'12'}),/2031-03 至 2032-02/)
})

test('budget shortens its window at missing rates, unavailable history or a gap, and hides unreliable estimates',()=>{
  const rows=Array.from({length:7},(_,i)=>tx(new Date(Date.UTC(2025,i+8,1)).toISOString().slice(0,10),'娱乐',-90))
  const options={year:'2026',today:'2026-04-15'}
  assert.match(scenario(rows,{...options,currency:'USD'}),/2026-01 至 2026-03/)
  assert.match(scenario(rows,{...options,currency:'USD',combined:false}),/2025-09 至 2026-03/)
  assert.match(scenario(rows,{...options,missing:[tx('2025-11-06','餐饮',-90)]}),/前 4 个完整月/)
  assert.equal(scenario(rows.slice(0,-1),options),'')
  assert.equal(scenario(rows,{...options,missing:[tx('2026-01-06','餐饮',-90)]}),'')
  assert.equal(scenario(rows,{...options,year:'before'}),'')
})
