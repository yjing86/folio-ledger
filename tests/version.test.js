const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {runInNewContext}=require('node:vm')
const source=readFileSync(join(__dirname,'../src/features/portal/version.js'),'utf8')
const stamp={workspace:'this',runtime:'v1',page:'index-v1'}
const active={...stamp,app:'folio',demo:false,health:true,restart:false}
async function run(options={}){
  let current=options.current||active,notice,poll,reads=0
  const document={
    createElement:()=>({style:{},setAttribute(){},append(copy,retry){this.firstChild=copy;this.retry=retry},remove(){notice=null}}),
    getElementById:()=>({after(n){notice=n}}),addEventListener(){}
  }
  const loaded=options.legacy?'null':JSON.stringify(stamp)
  const fetch=async url=>{
    assert.equal(url,'/portal/status?version=1')
    reads++
    if(current===null)throw Error('offline')
    return {ok:true,json:async()=>current}
  }
  const location={protocol:options.file?'file:':'http:',hostname:'127.0.0.1',reload(){assert.fail('must preserve drafts')}}
  runInNewContext(source.replace('/*orbit-contract:1*/null',loaded),{
    document,location,config:{demo:false},fetch,AbortSignal,setInterval(fn){poll=fn}
  })
  await new Promise(resolve=>setImmediate(resolve))
  return {
    get reads(){return reads},
    get message(){return notice?.firstChild?.textContent||''},
    async check(data,retry=false){current=data; await (retry?notice.retry.onclick:poll)()}
  }
}

test('local version mismatch advises preserving drafts without automatically reloading',async()=>{
  const page=await run()
  assert.equal(page.message,'')
  await page.check({...active,page:'page-v2'})
  assert.match(page.message,/保留未保存.*刷新/)
  await page.check({...active,restart:true})
  assert.match(page.message,/关闭旧的 Orbit 服务/)
  await page.check({...active,workspace:'other'})
  assert.match(page.message,/其他工作台/)
  await page.check({...active,demo:true})
  assert.match(page.message,/其他工作台/)
  await page.check({...active,page:null})
  assert.match(page.message,/构建/)
  await page.check(null)
  assert.match(page.message,/暂时无法检查/)
  await page.check(active,true)
  assert.equal(page.message,'')
})

test('unversioned loopback services require explicit reopening and file mode stays offline',async()=>{
  const legacy=await run({legacy:true,current:{app:'folio',demo:false,health:true}})
  assert.match(legacy.message,/启动 Orbit/)
  const offline=await run({file:true})
  assert.equal(offline.reads,0)
  assert.equal(offline.message,'')
})
