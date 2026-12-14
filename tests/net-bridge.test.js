const {test}=require('node:test')
const assert=require('node:assert/strict')
const source=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src/features/reports',name+'.js'),'utf8')
const {netBridge,fullMonthReference,monthAverage}=require('node:vm').runInNewContext(source('net-bridge')+'\n'+source('month-data')+'\n;({netBridge,fullMonthReference,monthAverage})')
const tx=(date,value,cat='expense',name='')=>({日期:date,value,cat,name})
const options={bucket:r=>r.cat,signed:r=>r.value,categoryGroup:r=>r.name,flow:rows=>rows.reduce((f,r)=>{
 f[r.cat]+=r.value*(r.cat==='expense'?-1:1);if(r.cat!=='transfer')f.net+=r.value;return f
},{net:0,income:0,expense:0,investment:0,transfer:0})}
function setup(rows,missing=[],count=2){
 const data=monthAverage({...options,rows,missing,count,today:'2030-05-10',period:'2030-05'})
 return {data,bridge:netBridge(data,options),history:fullMonthReference({data,rows,missing,...options})}
}
const base=[tx('2030-03-03',300,'income'),tx('2030-04-06',100,'income'),tx('2030-04-30',-40)]
test('reconciliation separates reimbursement and refund, excludes transfer and year adjustment',()=>{
 const {bridge:b,data,history}=setup([...base,tx('2030-05-01',220,'income'),tx('2030-05-02',-50),
   tx('2030-05-01',12),tx('2030-05-01',15,'expense','报销抵扣'),tx('2030-05-01',30,'transfer'),
   tx('2030',1200,'investment'),tx('2030-05-10',13,'investment')])
 assert.equal(data.current.net,210)
 assert.equal(data.prior.net,200)
 assert.equal(history.mean,180)
 assert.equal(b.delta,10)
 assert.equal(b.driver.key,'purchase')
 assert.deepEqual(Array.from(b.parts,p=>p.impact),[20,-50,12,15,13,null])
 assert.equal(b.rounding,0)
})
test('unpriced items and omitted months block the affected basis without inventing zero',()=>{
 const rows=[...base,tx('2030-05-01',-44)]
 const late=setup(rows,[{日期:'2030-03-30'}])
 assert.equal(late.bridge.delta,-244)
 assert.equal(late.history.mean,null)
 assert.equal(late.history.usable.length,1)
 assert.equal(setup(rows,[],12).bridge.delta,null)
 assert.equal(setup(rows,[{日期:'2030-05-01'}]).bridge.delta,null)
 assert.equal(setup(rows,[{日期:'2030-03-08'}]).bridge.delta,null)
})
test('half cents are symmetric and every visible component adds back to the displayed difference',()=>{
 const {bridge:b}=setup([tx('2030-03-01',-11),tx('2030-04-01',-10),tx('2030-04-10',3),tx('2030-05-02',11)])
 assert.equal(b.parts.find(p=>p.key==='purchase').before,-11)
 assert.equal(b.delta,b.parts.reduce((s,p)=>s+(p.impact||0),0)+b.rounding)
})
