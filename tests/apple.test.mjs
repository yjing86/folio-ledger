import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {reminderService, validReminderAction} from '../scripts/apple.mjs'

const sample={id:'a'.repeat(32),version:'b'.repeat(32),priority:0,title:'Example',list:'Personal',
  due:'2026-03-08',recurring:true,writable:true,notes:'Excluded',link:'Excluded'}
const complete={action:'complete',id:sample.id,version:sample.version}
test('an unconnected or demo workspace never accesses a reminder store',async()=>{
  for(const [demo,has] of [[true,true],[false,false]]){
    let called=false
    const svc=reminderService('',demo,()=>{called=true},()=>has)
    assert.equal((await svc.list()).status,'disabled')
    assert.equal((await svc.change(complete)).status,'disabled')
    assert.equal(called,false)
  }
})
test('only projected fields pass through and writes are verified against a fresh list',async()=>{
  let done=false,requests=0
  const svc=reminderService('',false,async(action,input)=>{
    if(action==='list'){requests++;return {status:'ok',items:done?[]:[sample]}}
    if(input.version!==sample.version)return {status:'conflict'}
    done=true
    return {status:'ok'}
  },()=>true)
  const [a,b]=await Promise.all([svc.list(),svc.list()])
  assert.equal(requests,1)
  assert.deepEqual(a,b)
  assert.equal(JSON.stringify(a).includes('Excluded'),false)
  assert.equal((await svc.change({...complete,version:'0'.repeat(32)})).status,'conflict')
  assert.equal((await svc.change(complete)).items.length,0)
  assert.equal(requests,2)
  const stale=reminderService('',false,async()=>({status:'ok',items:[sample]}),()=>true)
  assert.equal((await stale.change(complete)).status,'verify')
})
test('the connector limits actions and rejects malformed dates or accidental writes',()=>{
  assert(validReminderAction(complete))
  assert(!validReminderAction({...complete,action:'delete'}))
  assert(!validReminderAction({...complete,another:true}))
  const make=due=>validReminderAction({action:'create',title:'Check',due},0)
  assert(make('')&&make('2024-02-29')&&make('2024-11-02T12:00:00Z'))
  assert(!make('2026-02-29')&&!make('2026-11-22T12:00:00')&&!make('2024-02-29T25:90:00Z'))
})
test('floating dates stay local while timed items use the chosen time zone',()=>{
  const src=readFileSync('src/features/reminders/apple.js','utf8')
  const group=Function(src.split('const appleTasks=')[0]+';return groupAppleTasks')()
  const rows=[{due:''},{due:'2026-03-09'},{due:'2026-03-07'},{due:'2026-03-08'},{due:'2026-03-09T03:30:00Z'}]
  const got=group(rows,'2026-03-08',()=> '2026-03-08',()=> '20:30',Date.parse('2026-03-09T03:45:00Z'))
  assert.deepEqual(got.map(r=>r.group),['today','today','late','next','anytime'])
  assert.deepEqual(got.map(r=>r.expired),[true,false,true,false,false])
})
