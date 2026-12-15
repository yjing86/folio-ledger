// Only the installed, locally approved helper can access EventKit. No network calls.
import {createHash, randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {readFileSync, lstatSync, realpathSync, mkdirSync, renameSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const scripts=fileURLToPath(new URL('.',import.meta.url))
const folder=join(homedir(),'Library/Application Support/Orbit/Reminders')
const binary=join(folder,'orbit-reminders')
const run=promisify(execFile)
const digest=value=>createHash('sha256').update(value).digest('hex')
function approved(root) {
  const binding=join(root,'saved-reminders.json')
  if(process.platform!=='darwin'||!lstatSync(binding,{throwIfNoEntry:false})?.isFile())return false
  if(realpathSync(binding)!==binding||realpathSync(binary)!==binary)throw Error()
  const info=lstatSync(binary)
  if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o022))throw Error()
  return digest(readFileSync(binary))===JSON.parse(readFileSync(binding,'utf8')).binary
}
async function native(action,input) {
  const out=run(binary,[action],{timeout:action==='authorize'?145000:27000,maxBuffer:4*1024*1024})
  if(input)out.child.stdin.end(JSON.stringify(input))
  return JSON.parse((await out).stdout)
}
const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)
const validTime=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)&&
  Number.isFinite(Date.parse(s))&&new Date(s).toISOString().replace('.000Z','Z')===s
const token=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
const label=(s,limit)=>typeof s==='string'&&[...s].length<=limit&&!/[\p{Cc}]/u.test(s)
export function validReminderAction(change,now=Date.now()){
  if(!change||Object.keys(change).length!==3)return false
  if(change.action==='complete')return token(change.id)&&token(change.version)
  return change.action==='create'&&label(change.title,300)&&!!change.title.trim()&&
    (change.due===''||validDate(change.due)||validTime(change.due)&&Date.parse(change.due)>now)
}
export function reminderService(home,demo,call=native,enabled=approved){
  let reading,writing=false,cache
  const unavailable=status=>({status,items:[]})
  async function fetch(){
    try{
      if(demo||!enabled(home))return unavailable('disabled')
      const data=await call('list')
      if(data.status!=='ok')return unavailable(data.status==='denied'?'denied':'unavailable')
      if(!Array.isArray(data.items))throw Error()
      const items=data.items.map(({id,version,title,list,due,priority,recurring,writable})=>{
        if(!token(id)||!token(version)||typeof title!=='string'||typeof list!=='string'||
            !(due===''||validDate(due)||validTime(due)))throw Error()
        return {id,version,title:title.slice(0,480),list:list.slice(0,100),due,
          priority:Number.isInteger(priority)?priority:0,recurring:recurring===true,writable:writable===true}
      })
      return {status:'ok',items,at:new Date().toISOString()}
    }catch{return unavailable('unavailable')}
  }
  function list(force=false){
    if(!force&&cache&&Date.now()-Date.parse(cache.at)<10000)return cache
    return reading??=fetch().then(s=>cache=s).finally(()=>{reading=null})
  }
  async function change(data){
    if(!validReminderAction(data))return {status:'invalid'}
    if(demo||!enabled(home))return {status:'disabled'}
    if(writing)return {status:'conflict'}
    writing=true
    try{
      await reading
      const {action,...input}=data
      const r=await call(action,input)
      if(r.status!=='ok')return {status:['conflict','invalid','duplicate','denied','failed'].includes(r.status)?r.status:'verify'}
      const fresh=await list(true)
      if(fresh.status!=='ok')return {status:'verify'}
      if(action==='complete'&&fresh.items.some(v=>v.id===input.id&&v.version===input.version))return {status:'verify'}
      if(action==='create'&&!fresh.items.some(v=>v.id===r.item?.id&&v.title===input.title.trim()&&v.due===input.due))return {status:'verify'}
      return fresh
    } catch{return {status:'verify'}}
    finally {cache=null;writing=false}
  }
  return {list,change}
}
async function connect(){
  if(process.platform!=='darwin'||process.env.FOLIO_DEMO==='1')throw Error('macOS 14+ is required.')
  const root=resolve(scripts,'../../data/workspace')
  if(realpathSync(root)!==root)throw Error('Check your local workspace.')
  mkdirSync(folder,{recursive:true,mode:0o700})
  if(realpathSync(folder)!==folder)throw Error('Check your local helper directory.')
  const output=binary+'.'+randomUUID()
  await run('/usr/bin/xcrun',['swiftc','-swift-version','5','-target',process.arch==='arm64'?'arm64-apple-macosx14.0':'x86_64-apple-macosx14.0',
    '-Xlinker','-sectcreate','-Xlinker','__TEXT','-Xlinker','__info_plist','-Xlinker',join(scripts,'reminders.plist'),
    join(scripts,'reminders.swift'),'-o',output],{timeout:180000})
  renameSync(output,binary)
  const status=await native('authorize')
  if(status.status!=='ok')throw Error('Reminders access unavailable. Check macOS Privacy & Security.')
  const file=join(root,'saved-reminders.json')
  const path=file+'.'+randomUUID()
  writeFileSync(path,JSON.stringify({binary:digest(readFileSync(binary))}),{flag:'wx',mode:0o600})
  renameSync(path,file)
  console.log(JSON.stringify(status))
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv[2]==='connect')await connect()
