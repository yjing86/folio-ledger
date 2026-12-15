// Optional, read-only diagnostics. Return fixed states, never task contents,
// identities, paths, sheet links, or the contents of personal records.
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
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
function mobile(work,now) {
  const get=file=>JSON.parse(read(join(work,'mobile',file+'.json'),4*1024*1024))
  const last=get('latest')
  if(!last)return null
  const stamp=Date.parse(last.asOf),completed=Date.parse(last.completed)
  if(!Number.isFinite(stamp)||!Number.isFinite(completed)||completed<stamp||completed>now+300000||
     !Number.isSafeInteger(last.count)||last.count<1||!Array.isArray(last.sources))throw Error()
  const version=get('registry'),audit=get('audit-after')
  const asOf=new Date(stamp).toISOString(),verifiedAt=new Date(completed).toISOString()
  const stage=get('stage')
  const staged=stage&&Object.keys(stage).length>0
  if(staged)return {state:'pending',asOf,verifiedAt}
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
  return {schedule,snapshot}
}
