const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const {readFileSync}=require('node:fs')
const source=readFileSync(require('node:path').join(__dirname,'../src/lib/write-gate.js'),'utf8')
const create=vm.runInNewContext(source+'\ncreateWriteGate',{setTimeout,clearTimeout,AbortController})
function sandbox(){
  const queues=new Map(),errors=[]
  const locks={request(name,{mode,signal},run){
    assert.equal(mode,'exclusive')
    const result=Promise.resolve(queues.get(name)).then(()=>{
      signal.throwIfAborted()
      return run()
    })
    queues.set(name,result.catch(()=>{}))
    return result
  }}
  return {tab:(space='demo')=>create({locks,space,notify:m=>errors.push(m)}),errors,queues}
}
test('two tabs run the read and write under the same lock, with the demo isolated',async()=>{
  const {tab,queues}=sandbox()
  const a=tab(),b=tab(),c=tab('personal')
  let revision=0,release
  const first=a.change(()=>new Promise(resolve=>{release=()=>{revision=1;resolve(true)}}))
  const second=b.change(()=>revision)
  assert.equal(await c.change(()=>revision),0)
  assert.equal(queues.size,2)
  release()
  assert.deepEqual(await Promise.all([first,second]),[true,1])
})
test('a rejected write releases the lock and a double submit cannot enqueue a second commit',async()=>{
  const {tab,errors}=sandbox(),a=tab(),control={}
  const result=await Promise.all([a.change(()=>{throw Error('conflict')},control),a.change(()=>true,control)])
  assert.deepEqual(result,[false,false])
  assert.deepEqual(errors,['conflict'])
  assert.equal(await a.change(()=>true,control),true)
})
test('the failed lock, closed dialog, disconnected form and timed out queue never write',async()=>{
  let changes=0
  const write=()=>++changes
  const a=sandbox().tab(),failures=[]
  await a.change(write,{closest:()=>({open:false})})
  await a.change(write,{isConnected:false})
  await create({notify:m=>failures.push(m)}).change(write)
  const locks={request:(key,opts,run)=>new Promise(resolve=>setTimeout(()=>resolve(run()),10))}
  await create({locks,timeout:1,notify:m=>failures.push(m)}).change(write)
  assert.equal(changes,0)
  assert.match(failures[0],/本机启动器/)
})
