import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPortal} from '../scripts/portal.mjs'
import {mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {tmpdir} from 'node:os'

// Synthetic files only. Dispatch to the actual server listener without requiring a network port.
function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()),'folio-route-test-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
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
  return async (url,headers={},method='GET')=>{
    const response={
      statusCode:200, headers:{},
      setHeader(k,v){this.headers[k]=v},
      end(value){this.body=value.toString()},
      json(){return JSON.parse(this.body)}
    }
    await handler({url,method,headers:{host:'127.0.0.1:4829',...headers}},response)
    return response
  }
}

test('loopback host, origins, navigation restrictions and cache policy are enforced',async t=>{
  const get=await host(t,fixture(t))
  for(const path of ['/','/health/','/api/health','/portal/briefings','/portal/health-summary']){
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
