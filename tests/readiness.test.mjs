import {test} from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,mkdtempSync,mkdirSync,realpathSync,rmSync,writeFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readiness} from '../scripts/readiness.mjs'

const hash=s=>createHash('sha256').update(s).digest('hex')
test('the offline preflight uses the script location and never emits source contents',t=>{
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'preflight-cli-')))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const scripts=join(dir,'app/scripts'),mobile=join(dir,'data/workspace/mobile')
  for(const path of [scripts,mobile])mkdirSync(path,{recursive:true})
  copyFileSync(fileURLToPath(new URL('../scripts/readiness.mjs',import.meta.url)),join(scripts,'readiness.mjs'))
  writeFileSync(join(mobile,'stage.json'),JSON.stringify({asOf:'2022-01-01T00:00:00Z',alias:'private'}))
  const read=demo=>JSON.parse(execFileSync(process.execPath,['app/scripts/readiness.mjs'],{
    cwd:dir,env:{CODEX_HOME:dir,FOLIO_DEMO:demo},encoding:'utf8'
  }))
  assert.deepEqual(read('1'),{schedule:null,snapshot:null})
  assert.deepEqual(read('0'),{schedule:null,snapshot:{state:'delayed',pendingAsOf:'2022-01-01T00:00:00.000Z'}})
})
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
  assert.deepEqual(run(),{schedule:'ready',snapshot:null,receipt:{day:'2031-03-01',state:'waiting'}})
  task('daily','ACTIVE','new plan','changed')
  assert.equal(run().schedule,'review')
  task('daily','ACTIVE','confidential')
  assert.deepEqual(run(),{schedule:'review',snapshot:null})
  task('daily','PAUSED')
  assert.equal(run().schedule,'paused')
})
test('the Beijing morning window checks the dated receipt, not the task switch or last snapshot',t=>{
  const {dir,write,watch,task,run}=fixture(t)
  write('morning/watch.json',watch)
  write('morning/prompt.txt','plan')
  task('mail','PAUSED')
  task('daily','ACTIVE','plan')
  mkdirSync(join(dir,'morning/receipts'))
  const at=date=>run(Date.parse(date)).receipt
  const receipt='morning/receipts/2031-03-01.md'
  write('morning/receipts/2031-02-28.md','# 2031-02-28\nPrevious')
  assert.equal(at('2031-02-28T23:59:59Z'),undefined)
  assert.equal(at('2031-03-01T00:00Z').state,'waiting')
  assert.equal(at('2031-03-01T00:44:59Z').state,'waiting')
  assert.deepEqual(at('2031-02-28T16:45:00-08:00'),{day:'2031-03-01',state:'missing'})
  write(receipt,'# 2031 年 3 月 1 日晨间补跑\nPrivate receipt')
  assert.equal(at('2031-03-01T01:00Z').state,'recorded')
  for(const value of ['','# 2031-03-01\n  ','# 2031-02-28\nOld content']){
    write(receipt,value)
    assert.equal(at('2031-03-01T01:00Z').state,'review')
  }
  write(receipt,'# 2031-03-01\nPrivate text\n本轮有缺项\n')
  assert.equal(at('2031-03-01T01:00Z').state,'partial')
  write(receipt,'# 2031-03-01\nPrivate text\n本轮有缺项\n本轮已核对\n')
  assert.deepEqual(at('2031-03-01T02:00Z'),{day:'2031-03-01',state:'recorded'})
  assert.equal(at('2031-03-01T16:00Z'),undefined)
  symlinkSync(join(dir,receipt),join(dir,'morning/receipts/2031-03-02.md'))
  assert.equal(at('2031-03-02T01:00Z').state,'review')
  assert.equal(run().schedule,'ready')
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

test('a first or interrupted publication remains visible without leaking staging data',t=>{
  const {stamp,write,run}=fixture(t)
  const start=Date.parse(stamp)
  write('mobile/stage.json',{asOf:stamp,pages:{index:'private-index'}})
  assert.deepEqual(run(start+3599999).snapshot,{state:'pending',pendingAsOf:new Date(start).toISOString()})
  assert.equal(run(start+3600000).snapshot.state,'delayed')
  assert.doesNotMatch(JSON.stringify(run()),/private-index/)
  for(const invalid of [[],{asOf:4},{asOf:'2031-02-29T00:00:00Z'},{asOf:'2031-03-02T00:00:00Z'},{asOf:'invalid'}]){
    write('mobile/stage.json',invalid)
    assert.equal(run().snapshot.state,'review')
  }
  write('mobile/stage.json',{})
  write('mobile/source-failure.json',{asOf:stamp,problems:['private-source']})
  assert.deepEqual(run().snapshot,{state:'blocked'})
  const newer='2031-03-01T00:40:10Z'
  write('mobile/latest.json',{asOf:newer,completed:newer,verified:1,sources:[],count:12})
  write('mobile/registry.json',{asOf:newer,pages:{a:{}}})
  write('mobile/audit-after.json',{asOf:newer,ok:true,mismatch:0,formulas:0,compared:12})
  assert.equal(run().snapshot.state,'verified')
  write('mobile/source-failure.json',{asOf:'2031-03-01T00:40:30Z',problems:['private-source']})
  assert.equal(run().snapshot.state,'blocked')
  assert.equal(run().snapshot.asOf,new Date(newer).toISOString())
  assert.doesNotMatch(JSON.stringify(run()),/private-source/)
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
