const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const file=require('node:path').join(__dirname,'../src/features/mail/agenda.js')
const state=vm.runInNewContext(fs.readFileSync(file,'utf8')+';agendaState')
test('a meeting stays visible up to but excluding its end',()=>{
  const at='2031-01-05T21:00:00-08:00',end='2031-01-06T07:00:00Z'
  assert.equal(state(at,end,Date.parse(at)-1),'next')
  assert.equal(state(at,end,Date.parse(at)),'live')
  assert.equal(state(at,end,Date.parse(end)-1),'live')
  assert.equal(state(at,end,Date.parse(end)),'past')
})
test('all-day events and deadlines use distinct Beijing day boundaries',()=>{
  const before=Date.parse('2031-01-06T15:59:59.999Z')
  assert.equal(state('2031-01-05','2031-01-07',before),'live')
  assert.equal(state('2031-01-05','2031-01-07',before+1),'past')
  assert.equal(state('2031-01-06',null,before),'next')
  assert.equal(state('2031-01-06',null,before+1),'past')
  assert.equal(state('bad',null,before),'past')
})

const choices=vm.runInNewContext(fs.readFileSync(file,'utf8')+';calendarChoices')
const stamps=(day,time,zone)=>Array.from(choices(day,time,zone),x=>x.offset+' '+new Date(x.instant).toISOString())
test('selected minutes use the event day and zone, including skipped and repeated hours',()=>{
  assert.deepEqual(stamps('2032-03-14','02:30','America/Los_Angeles'),[])
  assert.deepEqual(stamps('2032-11-07','01:15','America/Los_Angeles'),[
    '-07:00 2032-11-07T08:15:00.000Z','-08:00 2032-11-07T09:15:00.000Z'])
  assert.deepEqual(stamps('2032-01-01','00:00','Asia/Shanghai'),['+08:00 2031-12-31T16:00:00.000Z'])
  assert.deepEqual(stamps('2032-06-21','14:36','Asia/Kathmandu'),['+05:45 2032-06-21T08:51:00.000Z'])
  assert.deepEqual(stamps('2032-06-21','24:00','UTC'),[])
})
