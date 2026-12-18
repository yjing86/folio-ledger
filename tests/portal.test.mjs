import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {selected} from '../scripts/notes.mjs'
import {createPortal,reuseProblem,drainOnStop} from '../scripts/portal.mjs'
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
  existsSync, statSync, readFileSync, readdirSync, linkSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {EventEmitter} from 'node:events'

const versionURL='/portal/status?version=1'
const binding='\n  const loaded=/*orbit-contract:1*/null\n'

// Synthetic files only. Dispatch to the actual server listener without requiring a network port.
function fixture(t) {
  const workspace = mkdtempSync(join(realpathSync(tmpdir()),'folio-route-test-'))
  const root = join(workspace,'app')
  t.after(()=>rmSync(workspace,{recursive:true,force:true}))
  function put(name,value) {
    const path=join(root,name)
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,typeof value==='string'?value:JSON.stringify(value))
  }
  const dataDir=join(root,'journal')
  const appDir=join(root,'connector')
  put('index.html','<script>'+binding+'let state=1</script><img src="data/local/卡面/card.png">')
  put('demo.html', '<script>'+binding+'let state=2</script><div style="background-image:url(\'data/demo/卡面/sample.svg\')"></div>'+
    '<script type="application/json">{"src":"data/demo/设备资产/图片/d1.webp","art":"data/demo/待办卡/卡面/test.jpg"}</script>')
  put('data/local/卡面/card.png','local-image')
  put('data/demo/卡面/sample.svg','demo-image')
  put('data/demo/卡面/unused.png','unused')
  put('data/demo/设备资产/图片/d1.webp','device-image')
  put('data/demo/待办卡/卡面/test.jpg','plan-image')
  put('scripts/briefing.py','import os,sys,json\nassert sys.argv[1]=="history"\nprint(json.dumps([{"demo":os.getenv("FOLIO_DEMO")}]))\n')
  put('scripts/career.py','import os,sys,json\nprint(json.dumps({"demo":os.getenv("FOLIO_DEMO"),"summary":"--summary" in sys.argv}))\n')
  put('src/features/health/theme.css','body{}')
  put('connector/web/index.html','<html lang="zh-CN"><head></head><body></body></html>')
  put('connector/server/app.mjs',[
    "import {createServer} from 'node:http'",
    "import {readFileSync} from 'node:fs'",
    "export function app(dir,demo){ return createServer((req,res)=>{",
    "if(req.url==='/api/health')return res.end(readFileSync(dir+'/health-data.json'))",
    "res.end(this ? 'unexpected' : 'delegated')})}"
  ].join('\n'))
  put('connector/server/sheets.mjs','export function sheetStatus(dir,db){return db.sheet || null}')
  put('connector/server/demo.mjs','export const fixture=()=>({records:[{date:"2023-06-01"}],medication_events:[]})')
  put('journal/health-data.json',{profile:{name:'private-fixture'},medication_events:[{name:'detail'}],
    records:Array.from({length:18},(_,i)=>({date:'2020-02-'+String(18-i).padStart(2,'0'),source:'fictional'}))})
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:process.env.FOLIO_BRIEF_ZONE || 'Asia/Shanghai'}).format(new Date())
  put('journal/meals.json',{entries:[{date:today,food:'detail'},{date:'2020-05-12',confirmed:true}],
    sheet:{issues:[{}],conflicts:[{name:'detail'}],checked:'2026-01-12T09:00:00.000Z'}})
  put('journal/apple-health.json',{syncedAt:'2026-01-12T08:00:00.000Z'})
  return {root,dataDir,appDir,put}
}

test('a shutdown drains active saves and releases only unused browser preconnections',()=>{
  const server=new EventEmitter()
  let closing=false
  server.close=()=>{closing=true}
  const stop=drainOnStop(server)
  function connect(bytesRead){
    const socket=Object.assign(new EventEmitter(),{bytesRead,destroy(){this.destroyed=true;this.emit('close')}})
    server.emit('connection',socket)
    return socket
  }
  const idle=connect(0),cancelled=connect(0),partial=connect(9),active=connect(0)
  cancelled.emit('close')
  server.emit('request',{socket:active,method:'PUT'})
  stop()
  assert.equal(closing,true)
  assert.equal(idle.destroyed,true)
  for(const socket of [active,partial,cancelled])assert.equal(socket.destroyed,undefined)
})

test('a request reaching a retired instance never dispatches an action or returns 500',async t=>{
  const {server}=await createPortal(fixture(t))
  t.after(()=>server.close())
  const headers={}
  const response={setHeader(k,v){headers[k]=v},end(){}}
  await server.listeners('request')[0]({method:'PUT',url:'/portal/focus'},response)
  assert.equal(response.statusCode,503)
  assert.equal(headers.Connection,'close')
  assert.equal(headers['Retry-After'],'1')
})

async function host(t,opts) {
  const {server} = await createPortal(opts)
  t.after(()=>server.close())
  server.address=()=>({port:4829})
  const [handler]=server.listeners('request')
  return async (url,headers={},method='GET',body='')=>{
    const response=Object.assign(new EventEmitter(),{
      statusCode:200, headers:{},
      setHeader(k,v){this.headers[k]=v},
      hasHeader(k){return Object.hasOwn(this.headers,k)},
      end(value){this.body=value.toString();this.emit('finish')},
      json(){return JSON.parse(this.body)}
    })
    await handler({url,method,headers:{host:'127.0.0.1:4829',...headers},
      async *[Symbol.asyncIterator](){yield Buffer.from(body)}
    },response)
    return response
  }
}

test('loopback host, origins, navigation restrictions and cache policy are enforced',async t=>{
  const get=await host(t,fixture(t))
  for(const path of ['/',versionURL,'/health/','/api/health','/portal/briefings','/portal/career','/portal/career-summary','/portal/health-summary','/portal/focus']){
    for(const headers of [{host:'other'},{origin:'null'},{origin:'http://127.0.0.1:4828'},{'sec-fetch-site':'same-site'}]) {
      assert.equal((await get(path,headers)).statusCode,403)
    }
  }
  const nav={'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1'}
  assert.equal((await get('/',nav)).statusCode,200)
  assert.equal((await get('/api/health',nav)).statusCode,403)
  assert.equal((await get('/portal/status',{},'POST')).statusCode,405)
  const page=await get('/')
  assert.match(page.headers['Cache-Control'],/no-store/)
  assert.match(page.headers['Content-Security-Policy'],/frame-ancestors 'none'/)
  assert.match(page.headers['Content-Security-Policy'],/script-src 'sha256-/)
  assert.equal(page.headers['Referrer-Policy'],'no-referrer')
  assert.deepEqual((await get('/portal/briefings')).json(),[{demo:'0'}])
  assert.deepEqual((await get('/portal/career')).json(),{demo:'0',summary:false})
  assert.deepEqual((await get('/portal/career-summary')).json(),{demo:'0',summary:true})
  assert.deepEqual((await get('/portal/status')).json(),{app:'folio',demo:false,health:true})
})

test('the journal stays independent and only the permitted summary reaches Today',async t=>{
  const inputs=fixture(t), get=await host(t,inputs)
  const embedded=await get('/health/?embedded=1')
  assert.match(embedded.body,/data-embedded="true"/)
  assert.match(embedded.body,/href="\/health\/theme.css"/)
  assert.match(embedded.headers['Content-Security-Policy'],/frame-ancestors 'self'/)
  assert.doesNotMatch((await get('/health/')).body,/data-embedded/)
  assert.equal((await get('/health/theme.css')).body,'body{}')
  assert.equal((await get('/src/start.js')).body,'delegated')
  assert.equal((await get('/styles/base.css')).body,'delegated')
  const original=(await get('/api/health')).json()
  assert.equal(original.records.length,18)
  const summary=(await get('/portal/health-summary')).json()
  assert.deepEqual(summary,{
    records:18,medications:1,visits:Array.from({length:16},(_,i)=>'2020-02-'+String(i+3).padStart(2,'0')),
    latest:'2020-02-18',meals:1,unconfirmed:1,drive:true,conflicts:2,
    checked:'2026-01-12T09:00:00.000Z',apple:'2026-01-12T08:00:00.000Z'
  })
  inputs.put('journal/health-data.json',{records:[
    {date:'2020-01-02',measurement_only:true,vitals:{weight_kg:60}},
    {date:'2020-01-03',measurement_only:true,serum:{lab:1}},
    {date:'2020-01-04',measurement_only:true,vitals:{weight_kg:61}}
  ]})
  const visits=(await get('/portal/health-summary')).json()
  assert.deepEqual(visits.visits,['2020-01-03'])
  assert.equal(visits.records,1)
  assert.doesNotMatch(JSON.stringify(visits),/weight_kg/)
  inputs.put('journal/health-data.json',original)
  inputs.put('journal/meals.json','invalid')
  assert.deepEqual((await get('/portal/health-summary')).json(),{
    ...summary,meals:null,unconfirmed:null,drive:false,checked:null,conflicts:null
  })
  assert.equal((await get('/')).statusCode,200)
})

test('phone coverage only projects the last day and the local timestamp',async t=>{
  for(const [result,expected] of [
    ['return {through:"2032-02-29",updated:"2032-03-01T07:30:00+08:00",notes:"private-field",days:[1]}',
      {through:'2032-02-29',updated:'2032-02-29T23:30:00.000Z'}],
    ['return {through:"2031-02-29",updated:"2031-03-01T08:00:00Z"}',{error:true}],
    ['throw Error("private-field")',{error:true}]
  ]){
    const inputs=fixture(t)
    inputs.put('connector/server/store.mjs','export function dailyCoverage(){'+result+'}')
    const get=await host(t,inputs)
    const summary=(await get('/portal/health-summary')).json()
    assert.deepEqual(summary.daily,expected)
    assert.equal(summary.records,18)
    assert.doesNotMatch(JSON.stringify(summary),/private-field/)
  }
})
test('meal totals use the requested local day and omit source objects and device samples',async t=>{
  const inputs=fixture(t)
  inputs.put('connector/server/meal-guidance.mjs',`export function mealWindow(db,date){
    if(db.invalid)return {date,amount:-12}
    return {date,count:2,amount:0,known:1,estimated:true,days:2,sodiumDays:1,previousHigh:0,
      line:2000,occasions:db.occasions||['早餐','午餐'],notes:'not-for-dashboard',personal:db}
  }`)
  const get=await host(t,inputs)
  for(const zone of ['Pacific/Kiritimati','Pacific/Honolulu','Asia/Kathmandu']){
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(new Date())
    const result=await get('/portal/health-summary?zone='+encodeURIComponent(zone))
    assert.deepEqual(result.json().diet,{day,count:2,amount:0,known:1,estimated:true,days:2,
      sodiumDays:1,previousHigh:0,line:2000,occasions:['早餐','午餐']})
    assert.doesNotMatch(result.body,/not-for-dashboard|detail|fictional/)
  }
  assert.equal((await get('/portal/health-summary?zone=Mars')).statusCode,400)
  assert.equal((await get('/portal/health-summary?zone=UTC&zone=UTC')).statusCode,400)
  for(const occasions of [['fictional'],['早餐','早餐'],[],['早餐','午餐','晚餐']]){
    inputs.put('journal/meals.json',{entries:[],occasions})
    const diet=(await get('/portal/health-summary?zone=UTC')).json().diet
    assert.equal(diet.occasions,undefined)
  }
  inputs.put('journal/meals.json',{invalid:true,entries:[]})
  assert.equal((await get('/portal/health-summary?zone=UTC')).json().diet,null)
})

test('demo uses disposable journal data, synthetic briefs and only explicitly linked artwork',async t=>{
  const inputs=fixture(t),get=await host(t,{...inputs,demo:true})
  assert.equal((await get('/api/health')).json().records.length,1)
  assert.equal((await get('/portal/health-summary')).json().latest,'2023-06-01')
  assert.deepEqual((await get('/portal/briefings')).json(),[{demo:'1'}])
  assert.deepEqual((await get('/portal/career')).json(),{demo:'1',summary:false})
  assert.equal((await get(encodeURI('/data/demo/卡面/sample.svg'))).body,'demo-image')
  assert.equal((await get(encodeURI('/data/demo/设备资产/图片/d1.webp'))).body,'device-image')
  assert.equal((await get(encodeURI('/data/demo/待办卡/卡面/test.jpg'))).body,'plan-image')
  for(const path of ['/index.html','/data/demo/卡面/unused.png','/journal/meals.json','/../index.html',
    '/data/local/卡面/card.png','/data/demo/卡面/../../local/卡面/card.png','/scripts/briefing.py']){
    assert.equal((await get(encodeURI(path))).statusCode,404)
  }
  assert.equal((await get('/%2e%2e/index.html')).statusCode,404)
  symlinkSync(join(inputs.root,'data/local/卡面/card.png'),join(inputs.root,'data/demo/卡面/link.png'))
  inputs.put('demo.html','<img src="data/demo/卡面/link.png">')
  assert.equal((await get(encodeURI('/data/demo/卡面/link.png'))).statusCode,404)
  assert.equal((await get(encodeURI('/data/demo/设备资产/图片/d1.webp'))).statusCode,404)
})

test('a missing health app or broken briefing cannot take down the finance page',async t=>{
  const inputs=fixture(t),get=await host(t,{...inputs,appDir:join(inputs.root,'missing')})
  assert.deepEqual((await get('/portal/status')).json(),{app:'folio',demo:false,health:false})
  for(const path of ['/api/health','/portal/health-summary','/health/'])assert.equal((await get(path)).statusCode,503)
  inputs.put('scripts/briefing.py','print("broken")')
  assert.equal((await get('/portal/briefings')).statusCode,500)
  assert.equal((await get('/')).statusCode,200)
  assert.equal((await get(encodeURI('/data/local/卡面/card.png'))).body,'local-image')
})

const focusURL='/portal/focus'
const jsonHeaders={origin:'http://127.0.0.1:4829','content-type':'application/json; charset=UTF-8'}
const edit=(request,text,previous='')=>request(focusURL,jsonHeaders,'PUT',JSON.stringify({text,previous}))

test('browser continuity requires an enabled workspace, same origin and current runtime',async t=>{
  const inputs=fixture(t),url='/portal/continuity'
  inputs.put('../data/workspace/mobile/binding.json',{browserSync:1})
  const request=await host(t,inputs)
  const {workspace,runtime}=(await request(versionURL)).json()
  const change={workspace,runtime,known:null,entries:{'finance-v1:2030-01:年费:0001':'{"done":true}'}}
  const put=(data,headers=jsonHeaders)=>request(url,headers,'PUT',JSON.stringify(data))
  assert.equal((await put(change,{})).statusCode,403)
  assert.equal((await put({...change,workspace:'stale'})).statusCode,409)
  assert.equal((await put({...change,runtime:'stale'})).statusCode,409)
  assert.equal((await put({...change,entries:{unrelated:'{}'}})).statusCode,400)
  const saved=(await put(change)).json()
  assert.equal(saved.state,'ok')
  const summary=await request(url)
  assert.equal(summary.json().revision,saved.revision)
  assert(!summary.body.includes('年费'))
})

test('focus is plain text, private to the user, atomic and checked for conflicting edits',async t=>{
  const inputs=fixture(t),request=await host(t,inputs)
  const dir=join(inputs.root,'../Folio/preferences')
  const file=join(dir,'focus.json')
  assert.deepEqual((await request(focusURL)).json(),{text:''})
  assert.equal(existsSync(dir),false)
  const text='早上的安排\n<em>纯文本</em> 💡'
  const result=await edit(request,text)
  assert.equal(result.statusCode,200)
  assert.deepEqual(result.json(),{text})
  assert.equal(statSync(dir).mode & 0o777,0o700)
  assert.equal(statSync(file).mode & 0o777,0o600)
  assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),{text})
  const fresh=await host(t,inputs)
  assert.deepEqual((await fresh(focusURL)).json(),{text})
  const oldInode=statSync(file).ino
  const outcomes=await Promise.all([edit(request,'one',text),edit(fresh,'two',text)])
  assert.deepEqual(outcomes.map(r=>r.statusCode).sort(),[200,409])
  assert.notEqual(statSync(file).ino,oldInode)
  assert.deepEqual(readdirSync(dir),['focus.json'])
  const next=(await fresh(focusURL)).json().text
  assert.equal((await edit(request,'',next)).statusCode,200)
  assert.equal((await edit(request,'old',text)).statusCode,409)
  assert.deepEqual((await fresh(focusURL)).json(),{text:''})
})

test('focus rejects invalid origins, non-JSON, invalid UTF-8 and oversized requests',async t=>{
  const request=await host(t,fixture(t))
  const put=(headers,body)=>request(focusURL,headers,'PUT',body)
  const body=JSON.stringify({text:'entry',previous:''})
  assert.equal((await put({'content-type':'application/json'},body)).statusCode,403)
  assert.equal((await put({...jsonHeaders,origin:'http://localhost:4829'},body)).statusCode,403)
  assert.equal((await put({...jsonHeaders,'sec-fetch-site':'cross-site'},body)).statusCode,403)
  assert.equal((await put({...jsonHeaders,'content-type':'text/plain'},body)).statusCode,415)
  assert.equal((await put(jsonHeaders,'a'.repeat(16385))).statusCode,413)
  for(const invalid of ['bad','null','{}','{"text":"missing previous"}',Buffer.from([255]),
    '{"text":"","previous":"","unknown":true}','{"text":[],"previous":""}']){
    assert.equal((await put(jsonHeaders,invalid)).statusCode,400)
  }
  assert.equal((await edit(request,'💡'.repeat(501))).statusCode,400)
  assert.equal((await edit(request,'\ud800')).statusCode,400)
  assert.equal((await edit(request,'💡'.repeat(500))).statusCode,200)
})

test('focus storage refuses linked files, linked folders and damaged preferences',async t=>{
  for(const kind of ['file','folder','home','hardlink','damaged']){
    const inputs=fixture(t),request=await host(t,inputs)
    const home=join(inputs.root,'../Folio'),dir=join(home,'preferences'),file=join(dir,'focus.json')
    inputs.put('outside/preferences/focus.json',{text:'outside'})
    const outside=join(inputs.root,'outside'),target=join(outside,'preferences/focus.json')
    if(kind==='home')symlinkSync(outside,home)
    else if(kind==='folder'){
      mkdirSync(home)
      symlinkSync(join(outside,'preferences'),dir)
    }else{
      mkdirSync(dir,{recursive:true})
      if(kind==='hardlink')linkSync(target,file)
      else if(kind==='damaged')writeFileSync(file,'not json')
      else symlinkSync(target,file)
    }
    assert.equal((await request(focusURL)).statusCode,500)
    assert.equal((await edit(request,'replacement')).statusCode,500)
    assert.deepEqual(JSON.parse(readFileSync(target,'utf8')),{text:'outside'})
  }
})

test('demo focus remains ephemeral even with existing personal preferences',async t=>{
  const inputs=fixture(t)
  const personal=await host(t,inputs)
  await edit(personal,'personal')
  const demo=await host(t,{...inputs,demo:true})
  assert.deepEqual((await demo(focusURL)).json(),{text:''})
  assert.deepEqual((await edit(demo,'only in this session')).json(),{text:'only in this session'})
  assert.deepEqual((await demo(focusURL)).json(),{text:'only in this session'})
  assert.deepEqual((await personal(focusURL)).json(),{text:'personal'})
  const reopened=await host(t,{...inputs,demo:true})
  assert.deepEqual((await reopened(focusURL)).json(),{text:''})
})

test('workspace keeps state outside the checkout and serves only referenced ledger art',async t=>{
  const inputs=fixture(t)
  const {root,put}=inputs
  mkdirSync(join(root,'../data/workspace'),{recursive:true})
  put('../data/finance/卡面/card.png','wallet')
  put('../data/finance/卡面/unused.png','hidden')
  put('index.html','<img src="本地数据/卡面/card.png"><img src="本地数据/卡面/other.png">')
  symlinkSync('../data/finance',join(root,'本地数据'))
  symlinkSync('unused.png',join(root,'../data/finance/卡面/other.png'))
  const request=await host(t,inputs)
  const image=name=>request(encodeURI('/本地数据/卡面/'+name+'.png'))
  assert.equal((await image('card')).body,'wallet')
  for(const name of ['other','unused']) assert.equal((await image(name)).statusCode,404)
  assert.equal((await edit(request,'local')).statusCode,200)
  assert.equal(existsSync(join(root,'../data/workspace/preferences/focus.json')),true)
  assert.equal(existsSync(join(root,'../Folio')),false)
})

test('journal records the result of a local change without leaking its contents or permitting arbitrary log writes',async t=>{
  const inputs=fixture(t)
  mkdirSync(join(inputs.root,'../data/workspace'),{recursive:true})
  inputs.put('scripts/activity.py',readFileSync(new URL('../scripts/activity.py',import.meta.url),'utf8'))
  const request=await host(t,inputs)
  assert.equal((await edit(request,'sensitive example')).statusCode,200)
  const result=await request('/portal/activity')
  assert.equal(result.json().items[0].action,'preferences')
  assert.equal(result.json().items[0].state,'ok')
  assert.equal(result.body.includes('sensitive example'),false)
  assert.equal((await request('/portal/activity',{},'POST')).statusCode,405)
  assert.equal((await request('/portal/activity?trace=path%20test')).statusCode,400)
  assert.equal((await request('/portal/activity',{origin:'null'})).statusCode,403)
})

test('mail only accepts local task changes, never mailbox instructions or cross-origin puts',async t=>{
  const inputs=fixture(t)
  const id='a'.repeat(32)
  inputs.put('scripts/mail.py',`import json,sys
if sys.argv[1]=='view':
 print(json.dumps({'items':[dict(id='${id}',state='待处理',done=False,revision='a'*64)]}))
else:
 data=json.load(sys.stdin)
 print(json.dumps({'ok':not data['previous']}))
`)
  for(const demo of [false,true]){
    const request=await host(t,{...inputs,demo})
    const put=(d,h=jsonHeaders)=>request('/portal/mail',h,'PUT',JSON.stringify(d))
    const action={id,done:true,previous:false,revision:'a'.repeat(64)}
    assert.equal((await request('/portal/mail')).json().items[0].done,false)
    assert.equal((await put(action,{})).statusCode,403)
    assert.equal((await put(action,{...jsonHeaders,origin:'https://example.invalid'})).statusCode,403)
    assert.equal((await put({...action,move:true})).statusCode,400)
    assert.equal((await put({...action,revision:'bad'})).statusCode,400)
    if(demo)assert.equal((await put({...action,revision:'b'.repeat(64)})).statusCode,409)
    assert.equal((await put(action)).json().ok,true)
    if(demo)assert.equal((await request('/portal/mail')).json().items[0].done,true)
    assert.equal((await put({...action,previous:!demo})).statusCode,409)
    assert.equal((await request('/portal/mail',{},'DELETE')).statusCode,405)
    assert.equal((await request('/data/mail/digest.json')).statusCode,404)
  }
})

const calendarURL='/portal/mail/calendar'
const appointment={
  id:'a'.repeat(32),title:'技术面试',category:'求职',done:false,state:'待处理',estimated:false,
  deadline:'2027-01-01',eventAt:'2027-01-04T09:00:00+08:00',eventEndAt:'2027-01-04T10:00:00+08:00',
  location:'会议室 3',sender:'private@example.invalid',link:'https://mail.google.com/mail/#inbox/abc',
  summary:'private-summary',action:'private-action',english:'private-detail',careerId:'private-career'
}
async function calendarHost(t,{demo=false,open=()=>true}={}){
  const inputs=fixture(t), opened=[]
  inputs.put('scripts/mail.py',`import sys
assert sys.argv[1:] == ['view']
print(open('mail.json',encoding='utf-8').read())
`)
  const publish=(...items)=>inputs.put('mail.json',{items})
  publish(appointment)
  const request=await host(t,{...inputs,demo,calendarOpener:contents=>{
    opened.push(contents)
    return open()
  }})
  const list=async()=>(await request('/portal/mail')).json().items
  const put=(keys,mode='open')=>request(calendarURL,jsonHeaders,'PUT',JSON.stringify({keys,mode}))
  return {request,put,list,publish,opened}
}

function checkAttachment(response){
  assert.equal(response.statusCode,200)
  assert.equal(response.headers['Content-Type'],'text/calendar; charset=utf-8')
  assert.equal(response.headers['Content-Disposition'],'attachment; filename="Orbit.ics"')
  assert.match(response.headers['Cache-Control'],/no-store/)
  assert.match(response.body,/^BEGIN:VCALENDAR\r\n/)
  assert.match(response.body,/END:VCALENDAR\r\n$/)
  assert.doesNotMatch(response.body,/private-|https?:|@|a{32}|ATTENDEE|ORGANIZER|VALARM|DESCRIPTION/)
}

test('mail exposes distinct event and deadline revisions and opens just the selected unique entries',async t=>{
  const {list,put,opened,publish}=await calendarHost(t)
  publish(appointment,{...appointment,id:'b'.repeat(32),title:'未选择的预约'})
  const [{calendar}]=await list()
  for(const key of [calendar.event,calendar.deadline])assert.match(key,/^[a-f0-9]{64}$/)
  assert.notEqual(calendar.event,calendar.deadline)
  assert.deepEqual((await list())[0].calendar,calendar)
  const result=await put([calendar.event,calendar.deadline,calendar.event])
  assert.equal(result.statusCode,200)
  assert.deepEqual(result.json(),{opened:true,count:2})
  assert.equal(opened.length,1)
  const file=opened[0]
  assert.equal(file.match(/BEGIN:VEVENT/g).length,2)
  assert.match(file,/DTSTART:20270104T010000Z\r\nDTEND:20270104T020000Z/)
  assert.match(file,/SUMMARY:技术面试\r\nLOCATION:会议室 3/)
  assert.match(file,/DTSTART;VALUE=DATE:20270101/)
  assert.match(file,/SUMMARY:截止 · 技术面试/)
  assert.doesNotMatch(file,/未选择|private-|https?:|@|a{32}/)
  for(const key of Object.values(calendar))assert.ok(!file.includes(key))
  const download=await put([calendar.deadline,calendar.deadline],'download')
  checkAttachment(download)
  assert.equal(download.body.match(/BEGIN:VEVENT/g).length,1)
  assert.doesNotMatch(download.body,/LOCATION|20270104|未选择/)
  assert.equal(opened.length,1)
})

test('mail falls back to an attachment when Calendar cannot open and never launches from demo',async t=>{
  for(const demo of [false,true]){
    const {list,put,opened,publish}=await calendarHost(t,{demo,open:()=>false})
    publish({...appointment,category:'健康',title:'敏感检查',location:'敏感地点'})
    const [{calendar}]=await list()
    const response=await put([calendar.event])
    checkAttachment(response)
    assert.match(response.body,/SUMMARY:健康事项/)
    assert.doesNotMatch(response.body,/敏感|LOCATION/)
    assert.deepEqual(opened,demo?[]:[response.body])
  }
})

test('calendar rejects cross-origin, malformed and forged requests before opening any event',async t=>{
  const {request,list,put,opened}=await calendarHost(t)
  const [{calendar}]=await list()
  const data={keys:[calendar.event],mode:'open'}
  const send=(d,headers=jsonHeaders,method='PUT')=>request(calendarURL,headers,method,JSON.stringify(d))
  for(const headers of [{},{...jsonHeaders,origin:'https://example.invalid'},
      {...jsonHeaders,'sec-fetch-site':'cross-site'},{...jsonHeaders,host:'localhost:4829'}]){
    assert.equal((await send(data,headers)).statusCode,403)
  }
  for(const method of ['GET','POST','DELETE'])assert.equal((await send(data,jsonHeaders,method)).statusCode,405)
  assert.equal((await send(data,{...jsonHeaders,'content-type':'text/plain'})).statusCode,415)
  assert.equal((await send('x'.repeat(65537))).statusCode,413)
  for(const invalid of [null,{},data.keys,{...data,mode:'send'},{...data,title:'override'},
      {...data,keys:[]},{...data,keys:[appointment.id]},{...data,keys:[null]},
      {...data,keys:Array(201).fill(calendar.event)}]){
    assert.equal((await send(invalid)).statusCode,400)
  }
  const forged=await put([calendar.event,'f'.repeat(64)])
  assert.equal(forged.statusCode,409)
  assert.doesNotMatch(forged.body,/private-|技术面试|[a-f0-9]{32}|VCALENDAR/)
  assert.deepEqual(opened,[])
})

test('calendar rechecks changed, completed and withdrawn schedules on each request',async t=>{
  const {list,put,publish,opened}=await calendarHost(t)
  const [{calendar}]=await list()
  publish({...appointment,eventAt:'2027-01-04T09:30:00+08:00'})
  const [changed]=await list()
  assert.notEqual(changed.calendar.event,calendar.event)
  assert.equal(changed.calendar.deadline,calendar.deadline)
  assert.equal((await put([calendar.deadline,calendar.event])).statusCode,409)
  checkAttachment(await put([changed.calendar.event],'download'))
  for(const update of [{done:true},{state:'已完成'},{eventAt:null,eventEndAt:null,deadline:null,location:''}]){
    publish({...appointment,...update})
    assert.deepEqual((await list())[0].calendar,{})
    for(const key of Object.values(calendar))assert.equal((await put([key])).statusCode,409)
  }
  // A cancelled appointment can also be retired from the digest entirely.
  publish()
  assert.equal((await put([changed.calendar.event],'download')).statusCode,409)
  assert.deepEqual(opened,[])
})

test('calendar prevents overlapping app launches and releases its guard after completion',async t=>{
  let entered,finish
  const started=new Promise(resolve=>{entered=resolve})
  const pending=new Promise(resolve=>{finish=resolve})
  const {list,put,opened}=await calendarHost(t,{open:()=>{entered();return pending}})
  const [{calendar}]=await list()
  const first=put([calendar.event])
  await started
  try{
    assert.equal((await put([calendar.event])).statusCode,429)
    assert.equal(opened.length,1)
  }finally{
    finish(true)
  }
  assert.equal((await first).statusCode,200)
  assert.equal((await put([calendar.deadline])).statusCode,200)
  assert.equal(opened.length,2)
})

test('versioned status identifies this workspace only and keeps the old status contract',async t=>{
  const inputs=fixture(t),a=await host(t,inputs)
  const b=await host(t,inputs),other=await host(t,fixture(t))
  const instance=(await a(versionURL)).json()
  assert.deepEqual(instance,(await b(versionURL)).json())
  assert.equal(instance.restart,false)
  assert.deepEqual(Object.keys(instance).sort(),['app','demo','health','page','restart','runtime','workspace'])
  for (const k of ['workspace','page','runtime'])assert.match(instance[k],/^[a-f0-9]{64}$/)
  assert.equal(reuseProblem(instance,(await b(versionURL)).json()),'')
  assert.match(reuseProblem((await other(versionURL)).json(),instance),/其他服务或工作台/)
  assert.match(reuseProblem(null,instance),/其他服务或工作台/)
  assert.match(reuseProblem((await a('/portal/status')).json(),instance),/版本/)
  for(const change of [{app:'other'},{demo:true},{health:false},{restart:true},{runtime:'x'},{page:'x'}]){
    assert.match(reuseProblem({...instance,...change},instance),/保留草稿/)
  }
  const page=await a('/')
  assert.ok(!page.body.includes(inputs.root))
  const script=page.body.match(/<script>([\s\S]*?)<\/script>/)[1]
  const payload=JSON.parse(script.match(/const loaded=(.*)/)[1])
  const {workspace,runtime}=instance
  assert.deepEqual(payload,{workspace,runtime,page:instance.page})
  const hash=createHash('sha256').update(script).digest('base64')
  assert.ok(page.headers['Content-Security-Policy'].includes("'sha256-"+hash+"'"))
})

test('an outdated page requires rebuilding, a new page is hot-loaded and changed service code requires restart',async t=>{
  const inputs=fixture(t),a=await host(t,inputs)
  const stamp=async()=> (await a(versionURL)).json()
  const first=await stamp()
  inputs.put('index.html','<div>old /*orbit-contract:1*/null</div>')
  assert.equal((await stamp()).page,null)
  assert.equal((await a('/')).statusCode,409)
  assert.match((await a('/')).body,/build.py/)
  assert.doesNotMatch((await a('/')).body,/old/)
  inputs.put('index.html','<script>'+binding+'let state=20</script>')
  const updated=await stamp()
  assert.notEqual(first.page,updated.page)
  assert.equal(updated.runtime,first.runtime)
  assert.equal(updated.restart,false)
  assert.match((await a('/')).body,/state=20/)
  inputs.put('connector/server/progress.mjs','export const version=2')
  const stale=await stamp()
  assert.equal(stale.restart,true)
  const next=await host(t,inputs)
  const fresh=(await next(versionURL)).json()
  assert.equal(fresh.restart,false)
  assert.notEqual(fresh.runtime,first.runtime)
  assert.match(reuseProblem(stale,fresh),/旧的 Orbit 服务/)
})

test('only changes to service imports invalidate the running journal, including shared browser helpers',async t=>{
  const inputs=fixture(t)
  const shared='connector/web/src/meal-zones.js'
  inputs.put(shared,'export const zone=1')
  const get=await host(t,inputs)
  const changed=async()=> (await get(versionURL)).json().restart
  inputs.put('connector/web/src/meals.js','export const view=1')
  assert.equal(await changed(),false)
  inputs.put(shared,'export const zone=2')
  assert.equal(await changed(),true)
  inputs.put(shared,'export const zone=1')
  assert.equal(await changed(),false)
  inputs.put('connector/server/body.mjs','export const profile=1')
  assert.equal(await changed(),true)
})

test('a damaged clinical file or empty lab history cannot disable other health views',async t=>{
  for(const health of ['malformed',{records:[]}]){
    const inputs=fixture(t)
    inputs.put('journal/health-data.json',health)
    const get=await host(t,inputs)
    assert.equal((await get('/portal/status')).json().health,true)
    assert.equal((await get('/health/')).statusCode,200)
    const status=(await get('/portal/health-summary')).json()
    assert.equal(status.records,health==='malformed'?null:0)
    assert.equal(status.meals,1)
  }
})

test('a wall clock without a zone requires confirmation and never silently becomes all day',async t=>{
  const {request,list,publish,put,opened}=await calendarHost(t)
  const row={...appointment,eventAt:'2031-06-02',eventEndAt:null,eventTime:'10:30',eventEndTime:'11:15'}
  publish(row)
  const [{calendar:{event,deadline}}]=await list()
  const send=(times,keys=[event,deadline],mode='open')=>
    request(calendarURL,jsonHeaders,'PUT',JSON.stringify({keys,times,mode}))
  assert.equal((await put([event])).statusCode,400)
  const slot={zone:'Asia/Shanghai',start:'10:30+08:00',end:'11:15+08:00'}
  const due={zone:'America/Los_Angeles',start:'23:40-08:00'}
  assert.equal((await send({[event]:slot,[deadline]:due})).statusCode,200)
  const file=opened[0]
  assert.match(file,/DTSTART:20310602T023000Z\r\nDTEND:20310602T031500Z/)
  assert.match(file,/DTSTART:20270102T074000Z\r\nSUMMARY:截止/)
  assert.doesNotMatch(file,/VALUE=DATE|private-|UTC\+|Asia\//)
  const retry=await send({[event]:slot,[deadline]:due},[event,deadline],'download')
  checkAttachment(retry)
  assert.deepEqual(retry.body.match(/^(?:UID|DTSTART|DTEND):.+$/gm),file.match(/^(?:UID|DTSTART|DTEND):.+$/gm))
  assert.deepEqual((await list())[0].calendar,{event,deadline})
  publish({...row,eventTime:'10:45'})
  assert.equal((await send({[event]:slot})).statusCode,409)
  assert.equal(opened.length,1)
})

test('a time selection cannot replace a known instant, wrong zone, date, location or title',async t=>{
  const {request,list,publish,opened}=await calendarHost(t)
  const [{calendar:{event,deadline}}]=await list()
  const send=(times,keys=[deadline])=>request(calendarURL,jsonHeaders,'PUT',JSON.stringify({keys,times,mode:'open'}))
  const good={zone:'Asia/Shanghai',start:'09:45+08:00'}
  for(const invalid of [null,[],false,{[event]:good},{[deadline]:null},{[deadline]:{}},
    ...[{start:'10:00'},{start:'25:01+08:00'},{start:'10:30+09:00'},{zone:'not-a-zone'},
        {end:'10:15+08:00'},{title:'变更'},{date:'2031-05-06'},{location:'自填'}].map(x=>({[deadline]:{...good,...x}}))]){
    assert.equal((await send(invalid)).statusCode,400)
  }
  assert.equal((await send({[event]:good},[event])).statusCode,400)
  publish({...appointment,eventAt:'2031-01-01',eventEndAt:'2031-01-03'})
  const span=(await list())[0].calendar.event
  assert.equal((await send({[span]:good},[span])).statusCode,400)
  assert.deepEqual(opened,[])
})

test('an inferred zone marks only its own timed milestone and bypasses the date-only picker',async t=>{
  const {list,publish,put,opened}=await calendarHost(t)
  publish({...appointment,eventZone:'Asia/Shanghai',deadline:'2031-07-04T17:00:00-07:00'})
  const [{calendar}]=await list()
  assert.equal((await put([calendar.event,calendar.deadline])).statusCode,200)
  assert.match(opened[0],/DTSTART:20270104T010000Z[\s\S]*?SUMMARY:预计日程 · 技术面试/)
  assert.match(opened[0],/DTSTART:20310705T000000Z\r\nSUMMARY:截止 · 技术面试/)
  assert.doesNotMatch(opened[0],/VALUE=DATE|预计截止/)
})

test('only a stable selection in private Notes can produce a text preview',()=>{
  let reads=0
  const item={id:()=>1,shared:()=>false,passwordProtected:()=>false,container:()=>({shared:()=>false}),
    plaintext:()=>{reads++;return '<draft>'}}
  const pick=(...rows)=>selected({running:()=>true,selection:()=>rows})
  assert.equal(selected({running:()=>false}).state,'select')
  assert.equal(pick().state,'select')
  assert.equal(pick(item,item).state,'select')
  assert.equal(pick({...item,shared:()=>true}).state,'protected')
  assert.equal(pick({...item,passwordProtected:()=>true}).state,'protected')
  assert.equal(pick({...item,container:()=>({shared:()=>true})}).state,'protected')
  assert.equal(reads,0)
  assert.deepEqual(pick(item),{state:'preview',text:'<draft>'})
  let id=0
  assert.equal(pick({...item,id:()=>++id}).state,'changed')
  assert.equal(pick({...item,plaintext:()=>''}).state,'empty')
  assert.equal(pick({...item,plaintext:()=>'a'.repeat(12001)}).state,'long')
})

test('Notes preview is explicit, never stored, and disabled outside a local workspace',async t=>{
  const inputs=fixture(t),path='/portal/selected-note'
  const body=JSON.stringify({action:'preview'})
  let calls=0
  inputs.noteReader=async()=>{calls++;return {state:'preview',text:'temporary note'}}
  const offline=await host(t,inputs)
  assert.equal((await offline(path,jsonHeaders,'PUT',body)).statusCode,404)
  inputs.put('../data/workspace/marker','ok')
  const demo=await host(t,{...inputs,demo:true})
  assert.equal((await demo(path,jsonHeaders,'PUT',body)).statusCode,404)
  const local=await host(t,inputs)
  assert.equal((await local(path)).statusCode,405)
  assert.equal((await local(path,{...jsonHeaders,origin:'https://invalid.example'},'PUT',body)).statusCode,403)
  assert.equal((await local(path,jsonHeaders,'PUT',JSON.stringify({action:'preview',query:'all'}))).statusCode,400)
  assert.equal(calls,0)
  const preview=await local(path,jsonHeaders,'PUT',body)
  assert.equal(preview.statusCode,200)
  assert.match(preview.headers['Cache-Control'],/no-store/)
  assert.equal(preview.json().text,'temporary note')
  assert.equal(calls,1)
  assert.deepEqual((await local(focusURL)).json(),{text:'',previewNotes:true})
  const unavailable=await host(t,{...inputs,noteReader:null})
  for(const get of [demo,offline,unavailable]){
    assert.equal((await get(focusURL)).json().previewNotes,undefined)
    assert.equal((await get(path,jsonHeaders,'PUT',body)).statusCode,404)
  }
  assert.doesNotMatch((await local('/')).body,/temporary note/)
})
