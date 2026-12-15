import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readiness} from '../scripts/readiness.mjs'

const hash=s=>createHash('sha256').update(s).digest('hex')
function fixture(t){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'orbit-preflight-')))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const write=(path,value)=>writeFileSync(join(dir,path),typeof value==='string'?value:JSON.stringify(value))
  for(const name of ['morning','mobile','daily','mail'])mkdirSync(join(dir,name))
  const watch={v:1,daily:'daily',mail:'mail',time:hash('time'),owner:hash('owner'),legacy:hash('old')}
  function task(name,state,prompt='old',time='time',owner='owner'){
    const props={id:name,status:state,prompt,rrule:time,target_thread_id:owner}
    write(name+'/automation.toml',Object.entries(props).map(([k,v])=>k+' = '+JSON.stringify(v)).join('\n'))
  }
  const stamp='2031-03-01T00:40:00Z',now=Date.parse(stamp)+60000
  const run=(at=now)=>readiness(dir,dir,at)
  return {dir,write,watch,task,run,stamp,now}
}
test('no configured jobs or snapshots imply no access and no warning',t=>{
  const {dir,write,run}=fixture(t)
  symlinkSync(join(dir,'missing'),join(dir,'daily','automation.toml'))
  assert.deepEqual(run(),{schedule:null,snapshot:null})
  write('morning/watch.json',{v:1,daily:'../daily',mail:'mail'})
  assert.equal(run().schedule,'review')
  write('morning/watch.json',{v:1,daily:'daily',mail:'mail'})
  assert.equal(run().schedule,'review')
})
test('separates a missing handoff, overlap and review from actual execution',t=>{
  const {write,watch,task,run}=fixture(t)
  write('morning/watch.json',watch)
  write('morning/prompt.txt','new plan\n')
  task('mail','PAUSED')
  task('daily','ACTIVE')
  assert.equal(run().schedule,'handoff')
  task('mail','ACTIVE')
  assert.equal(run().schedule,'separate')
  task('daily','ACTIVE','new plan')
  assert.equal(run().schedule,'overlap')
  task('mail','PAUSED')
  assert.deepEqual(run(),{schedule:'ready',snapshot:null})
  task('daily','ACTIVE','new plan','changed')
  assert.equal(run().schedule,'review')
  task('daily','ACTIVE','confidential')
  assert.deepEqual(run(),{schedule:'review',snapshot:null})
  task('daily','PAUSED')
  assert.equal(run().schedule,'paused')
})
test('time and integrity checks use only the last published generation and never leak details',t=>{
  const {stamp,now,write,run}=fixture(t)
  const latest={asOf:stamp,completed:stamp,verified:1,sources:[],count:45,index:'sensitive'}
  write('mobile/latest.json',latest)
  assert.equal(run().snapshot.state,'review')
  const audit={asOf:stamp,ok:true,mismatch:0,formulas:0,compared:45}
  write('mobile/registry.json',{asOf:stamp,pages:{a:'private'}})
  write('mobile/audit-after.json',audit)
  assert.equal(run().snapshot.state,'verified')
  assert.doesNotMatch(JSON.stringify(run()),/private|sensitive|index/)
  assert.equal(run(now+86400000).snapshot.state,'stale')
  write('mobile/latest.json',{...latest,sources:['private source']})
  assert.equal(run().snapshot.state,'incomplete')
  write('mobile/stage.json',{asOf:stamp})
  assert.equal(run().snapshot.state,'pending')
  write('mobile/stage.json',{})
  write('mobile/audit-after.json',{...audit,compared:46})
  assert.equal(run().snapshot.state,'review')
  write('mobile/latest.json','{')
  assert.deepEqual(run(),{schedule:null,snapshot:{state:'review'}})
})

test('equal counts cannot validate a different workbook or index',t=>{
  const {stamp,write,run}=fixture(t)
  const index=hash('index-A'), target=hash('sheet-A')
  const last={asOf:stamp,completed:stamp,verified:1,sources:[],count:1,index,target}
  write('mobile/latest.json',last)
  write('mobile/registry.json',{v:2,asOf:stamp,pages:{index:{sha:index}}})
  write('mobile/audit-after.json',{asOf:stamp,ok:true,mismatch:0,formulas:0,compared:1,workbook:target})
  assert.equal(run().snapshot.state,'verified')
  for(const fields of [{target:hash('other')},{index:hash('other')},{index:null},{target:null}]){
    write('mobile/latest.json',{...last,...fields})
    assert.equal(run().snapshot.state,'review')
    assert.ok(!JSON.stringify(run()).includes(target))
  }
})
