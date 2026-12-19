// Optional, read-only diagnostics. Return fixed states, never task contents,
// identities, paths, sheet links, or the contents of personal records.
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

function read(file,limit=256*1024) {
  const st=lstatSync(file,{throwIfNoEntry:false})
  if(!st)return null
  if(!st.isFile()||st.nlink!==1||st.size>limit||realpathSync(file)!==file)throw Error()
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const opened=fstatSync(fd)
    if(opened.ino!==st.ino||opened.dev!==st.dev||opened.size!==st.size)throw Error()
    return readFileSync(fd,'utf8')
  } finally {closeSync(fd)}
}
const hash=s=>createHash('sha256').update(s).digest('hex')
function task(dir,id) {
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error()
  const contents=read(join(dir,id,'automation.toml'))
  if(!contents)return null
  // Accept only the installed app's single-line, quoted string format.
  const get=key=>{
    const hits=contents.split(/\r?\n/).filter(s=>s.startsWith(key+' = '))
    if(hits.length!==1)throw Error()
    const value=JSON.parse(hits[0].slice(key.length+3))
    if(typeof value!=='string')throw Error()
    return value
  }
  if(get('id')!==id||!['PAUSED','ACTIVE'].includes(get('status')))throw Error()
  if(get('status')==='PAUSED')return {active:false}
  return {active:true,digest:hash(get('prompt').trim()),time:hash(get('rrule')),owner:hash(get('target_thread_id'))}
}

function morning(work,dir) {
  const file=read(join(work,'morning','watch.json'),4096)
  if(!file)return null
  const pair=JSON.parse(file)
  if(pair.v!==1||pair.daily===pair.mail)throw Error()
  const daily=task(dir,pair.daily),mail=task(dir,pair.mail)
  if(!daily?.active)return 'paused'
  if(!mail||daily.time!==pair.time||daily.owner!==pair.owner)return 'review'
  const expected=read(join(work,'morning','prompt.txt'))
  if(expected?.trim()&&daily.digest===hash(expected.trim()))return mail.active?'overlap':'ready'
  if(daily.digest!==pair.legacy)return 'review'
  return mail.active?'separate':'handoff'
}

// The scheduled review keeps Beijing time even while the owner travels.
// A receipt documents a run, never guarantees the phone applied its changes.
const morningDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'})
function morningReceipt(work,now){
  const day=morningDay.format(now)
  const elapsed=now-Date.parse(day+'T07:00:00+08:00')
  if(elapsed<0)return
  try{
    const raw=read(join(work,'morning','receipts',day+'.md'),64*1024)
    if(raw===null)return {day,state:elapsed<60*60000?'waiting':'missing'}
    const [heading,...body]=raw.trim().split(/\r?\n/)
    const [year,month,date]=day.split('-')
    const localized=year+'年'+Number(month)+'月'+Number(date)+'日'
    const iso=heading.match(/^# (\d{4}-\d\d-\d\d)(?!\d)/)?.[1]
    const chinese=heading.replace(/\s/g,'').startsWith('#'+localized)
    if(!body.length||iso!==day&&!chinese)return {day,state:'review'}
    const outcome=body.findLast(line=>/^本轮(有缺项|已核对)$/.test(line.trim()))
    return {day,state:outcome?.trim()==='本轮有缺项'?'partial':'recorded'}
  }catch{return {day,state:'review'}}
}
function mobile(work,now) {
  const get=file=>{
    const raw=read(join(work,'mobile',file+'.json'),4*1024*1024)
    if(raw===null)return null
    const value=JSON.parse(raw)
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error()
    return value
  }
  const instant=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(value))throw Error()
    const date=value.slice(0,10), stamp=Date.parse(value)
    if(!Number.isFinite(stamp)||stamp>now+300000||new Date(date).toISOString().slice(0,10)!==date)throw Error()
    return stamp
  }
  const last=get('latest')
  const stamp=last?instant(last.asOf):-Infinity
  const previous={}
  if(last){
    const completed=instant(last.completed)
    if(completed<stamp||!Number.isSafeInteger(last.count)||last.count<1||!Array.isArray(last.sources))throw Error()
    previous.asOf=new Date(stamp).toISOString()
    previous.verifiedAt=new Date(completed).toISOString()
  }
  // A first publication can fail before latest.json exists. Staging
  // survives a crash and must not look like a permanently active sync.
  const stage=get('stage')
  if(stage&&Object.keys(stage).length){
    const cutoff=instant(stage.asOf)
    if(cutoff<stamp)return {state:'review',...previous}
    return {state:now-cutoff>=3600000?'delayed':'pending',...previous,pendingAsOf:new Date(cutoff).toISOString()}
  }
  const failed=get('source-failure')
  if(failed&&Object.keys(failed).length&&instant(failed.asOf)>stamp){
    if(!Array.isArray(failed.problems)||!failed.problems.length)throw Error()
    return {state:'blocked',...previous}
  }
  if(!last)return null
  const {asOf,verifiedAt}=previous
  const version=get('registry'),audit=get('audit-after')
  if(!audit?.ok||audit.asOf!==last.asOf||audit.mismatch!==0||audit.formulas!==0||audit.compared!==last.count||
      version?.asOf!==last.asOf||!Number.isSafeInteger(last.verified)||last.verified<1||
      Object.keys(version.pages||{}).length!==last.verified)return {state:'review',asOf}
  // Counts can match across two unrelated releases. Compare the actual
  // document index and the audited workbook without exposing either ID.
  if(version.v===2||last.target||version.pages?.index){
    const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
    if(!digest(last.index)||!digest(last.target)||last.index!==version.pages.index?.sha||
       last.target!==audit.workbook)return {state:'review',asOf}
  }
  // Label a snapshot older than one full daily cycle. Do not infer that
  // the phone actually read it, or that a morning job ran.
  const state=last.sources.length?'incomplete':now-stamp>=86400000?'stale':'verified'
  return {state,asOf,verifiedAt}
}

export function readiness(work,dir=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'automations'),now=Date.now()){
  let schedule=null,snapshot=null
  try{schedule=morning(work,dir)}catch{schedule='review'}
  try{snapshot=mobile(work,now)}catch{snapshot={state:'review'}}
  const result={schedule,snapshot}
  if(schedule==='ready'){
    const receipt=morningReceipt(work,now)
    if(receipt)result.receipt=receipt
  }
  return result
}

// The morning review can check the same small projection with the portal
// closed. Never dump the underlying task, receipt or cloud manifest.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=process.env.FOLIO_DEMO==='1'?{schedule:null,snapshot:null}
    :readiness(fileURLToPath(new URL('../../data/workspace',import.meta.url)))
  console.log(JSON.stringify(result))
}
