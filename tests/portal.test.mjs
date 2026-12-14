import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPortal} from '../scripts/portal.mjs'
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
  existsSync, statSync, readFileSync, readdirSync, linkSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'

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
  put('index.html','<script>let state=1</script><img src="data/local/卡面/card.png">')
  put('demo.html', '<script>let state=2</script><div style="background-image:url(\'data/demo/卡面/sample.svg\')"></div>'+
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

async function host(t,opts) {
  const {server} = await createPortal(opts)
  t.after(()=>server.close())
  server.address=()=>({port:4829})
  const [handler]=server.listeners('request')
  return async (url,headers={},method='GET',body='')=>{
    const response={
      statusCode:200, headers:{},
      setHeader(k,v){this.headers[k]=v},
      end(value){this.body=value.toString()},
      json(){return JSON.parse(this.body)}
    }
    await handler({url,method,headers:{host:'127.0.0.1:4829',...headers},
      async *[Symbol.asyncIterator](){yield Buffer.from(body)}
    },response)
    return response
  }
}

test('loopback host, origins, navigation restrictions and cache policy are enforced',async t=>{
  const get=await host(t,fixture(t))
  for(const path of ['/','/health/','/api/health','/portal/briefings','/portal/career','/portal/career-summary','/portal/health-summary','/portal/focus']){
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
  assert.equal((await get('/api/health')).json().records.length,18)
  const summary=(await get('/portal/health-summary')).json()
  assert.deepEqual(summary,{
    records:18,medications:1,visits:Array.from({length:16},(_,i)=>'2020-02-'+String(i+3).padStart(2,'0')),
    latest:'2020-02-18',meals:1,unconfirmed:1,drive:true,conflicts:2,
    checked:'2026-01-12T09:00:00.000Z',apple:'2026-01-12T08:00:00.000Z'
  })
  inputs.put('journal/meals.json','invalid')
  assert.deepEqual((await get('/portal/health-summary')).json(),{
    ...summary,meals:null,unconfirmed:null,drive:false,checked:null,conflicts:null
  })
  assert.equal((await get('/')).statusCode,200)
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

test('mail only accepts local task changes, never mailbox instructions or cross-origin puts',async t=>{
  const inputs=fixture(t)
  const id='a'.repeat(32)
  inputs.put('scripts/mail.py',`import json,sys
if sys.argv[1]=='view':
 print(json.dumps({'items':[dict(id='${id}',state='待处理',done=False)]}))
else:
 data=json.load(sys.stdin)
 print(json.dumps({'ok':not data['previous']}))
`)
  for(const demo of [false,true]){
    const request=await host(t,{...inputs,demo})
    const put=(d,h=jsonHeaders)=>request('/portal/mail',h,'PUT',JSON.stringify(d))
    const action={id,done:true,previous:false}
    assert.equal((await request('/portal/mail')).json().items[0].done,false)
    assert.equal((await put(action,{})).statusCode,403)
    assert.equal((await put(action,{...jsonHeaders,origin:'https://example.invalid'})).statusCode,403)
    assert.equal((await put({...action,move:true})).statusCode,400)
    assert.equal((await put(action)).json().ok,true)
    if(demo)assert.equal((await request('/portal/mail')).json().items[0].done,true)
    assert.equal((await put({...action,previous:!demo})).statusCode,409)
    assert.equal((await request('/portal/mail',{},'DELETE')).statusCode,405)
    assert.equal((await request('/data/mail/digest.json')).statusCode,404)
  }
})
