import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calendarFile} from '../scripts/ical.mjs'

const item={id:'0123456789abcdef'.repeat(2),kind:'event',title:'校园开放日',category:'学校',
  location:'校园礼堂',at:'2032-03-14T01:30:00-08:00',endAt:'2032-03-14T03:30:00-07:00'}
const now=new Date('2032-03-01T02:03:04Z')
const file=(changes={})=>calendarFile([{...item,...changes}],now)
const uid=data=>/^UID:(.*)$/m.exec(data)[1]

test('offset-aware dates convert independently to UTC across a daylight-saving transition',()=>{
  const data=file()
  assert.ok(data.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'))
  assert.ok(data.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'))
  assert.match(data,/DTSTAMP:20320301T020304Z\r\nDTSTART:20320314T093000Z\r\nDTEND:20320314T103000Z/)
  assert.match(data,/LOCATION:校园礼堂\r\n/)
  assert.doesNotMatch(data,/VALARM|ATTENDEE|ORGANIZER|METHOD:|DESCRIPTION:|URL:|TRANSPARENT/)
})

test('civil dates do not shift and have exclusive ends',()=>{
  const deadline=file({kind:'deadline',at:'2032-02-29',estimated:true})
  assert.match(deadline,/DTSTART;VALUE=DATE:20320229\r\nDTEND;VALUE=DATE:20320301/)
  assert.match(deadline,/SUMMARY:预计截止 · 校园开放日\r\nTRANSP:TRANSPARENT/)
  assert.doesNotMatch(deadline,/LOCATION:/)
  assert.match(file({at:'2032-12-31',endAt:null}),/DTEND;VALUE=DATE:20330101/)
  assert.match(file({at:'2032-12-31',endAt:'2033-01-03'}),/DTEND;VALUE=DATE:20330103/)
})

test('deadlines and appointments without end times do not invent a duration',()=>{
  for(const options of [{kind:'deadline'},{endAt:null},{endAt:undefined}]){
    const data=file(options)
    assert.doesNotMatch(data,/DTEND|DURATION/)
    assert.match(data,/TRANSP:TRANSPARENT/)
  }
  assert.match(file({kind:'deadline'}),/SUMMARY:截止 · 校园开放日/)
})

test('stable identity survives rescheduling, deduplicates events and separates deadlines',()=>{
  const data=calendarFile([item,item,{...item,kind:'deadline'}])
  assert.equal(data.match(/BEGIN:VEVENT/g).length,2)
  assert.equal(new Set(data.match(/^UID:.*$/gm)).size,2)
  assert.equal(uid(file()),uid(file({at:'2032-03-13T16:00Z',title:'校庆'})))
  assert.notEqual(uid(file()),uid(file({kind:'deadline'})))
  assert.ok(!data.includes(item.id))
})

test('long UTF-8 text folds without splitting code points, and cannot inject properties',()=>{
  const prefix='时区🌙'.repeat(25)
  const title=prefix+'一,二;三\\四\r\nEND:VEVENT\nBEGIN:VALARM'
  const data=file({title,location:'甲,乙;丙\\丁\r楼上'})
  for(const line of data.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75)
  assert.doesNotMatch(data.replaceAll('\r\n',''),/[\r\n]/)
  const unfolded=data.replaceAll('\r\n ','')
  assert.ok(unfolded.includes('SUMMARY:'+prefix+'一\\,二\\;三\\\\四\\nEND:VEVENT\\nBEGIN:VALARM\r\n'))
  assert.ok(unfolded.includes('LOCATION:甲\\,乙\\;丙\\\\丁\\n楼上\r\n'))
  assert.doesNotMatch(unfolded,/^BEGIN:VALARM/m)
})

test('private metadata, health details and linked titles stay out of exports',()=>{
  const data=file({category:'健康',sender:'隐私',summary:'隐私',action:'隐私',link:'https://example.invalid'})
  assert.match(data,/SUMMARY:健康事项/)
  assert.doesNotMatch(data,/校园|隐私|LOCATION:|https:/)
  const linked=file({location:'box@example.invalid',title:'https://example.invalid'})
  assert.doesNotMatch(linked,/example|LOCATION:/)
})

test('invalid rows and ambiguous times are rejected',()=>{
  assert.throws(()=>calendarFile([]))
  for(const opts of [{kind:'note'},{id:'other'},{at:'2031-02-29'},{at:'2032-05-05T01:00'},
    {at:'2032-06-01T24:00Z'},{endAt:item.at},{endAt:'2032-06-01'},{at:'2032-03-15T13:00:00+08:00'}]){
    assert.throws(()=>file(opts))
  }
})
