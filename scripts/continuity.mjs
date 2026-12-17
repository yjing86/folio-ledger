// Local, opt-in continuity for browser-only financial changes. This module
// never contacts a cloud service. A missing key never deletes a saved value.
import {createHash,randomUUID} from 'node:crypto'
import {closeSync,constants,fsyncSync,lstatSync,openSync,readFileSync,realpathSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const hash=value=>createHash('sha256').update(value).digest('hex')
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
const plain=x=>typeof x==='string'&&x.length<256&&!/[\p{Cc}]/u.test(x)
const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)
const arrayKeys=['finance-ledger-v2','folio-devices-v1']
const quotes='finance-quotes-v1'
export function sharedKey(key){
  return plain(key)&&(arrayKeys.includes(key)||key===quotes||key==='finance-us-plan-v1'||
    /^finance-points-v1:[\w-]+$/.test(key)||/^waiver:[^:]+$/.test(key)||
    /^finance-v1:\d{4}-(0[1-9]|1[012]):(年费|月费|还款|返现选类):[^:]+$/.test(key))
}
function decode(raw){
  if(typeof raw!=='string')throw Error('Expected a serialized record')
  return JSON.parse(raw,(k,v)=>{
    if(['__proto__','prototype','constructor'].includes(k)||typeof v==='number'&&!Number.isFinite(v))throw Error('Invalid value')
    return v
  })
}
function valid(key,raw){
  if(!sharedKey(key))return false
  const v=decode(raw)
  if(arrayKeys.includes(key)){
    return Array.isArray(v)&&v.every(x=>object(x)&&plain(x.id)&&x.id&&
      (key==='finance-ledger-v2'||x.patch===null||object(x.patch)))&&new Set(v.map(x=>x.id)).size===v.length
  }
  if(!object(v))return false
  if(key===quotes)return Object.entries(v).every(([k,x])=>day(k)&&object(x)&&day(x.date)&&
    Number.isSafeInteger(x.time)&&object(x.rates)&&x.rates.CNY&&Object.keys(x.rates).every(c=>/^[A-Z]{3}$/.test(c)&&+x.rates[c]>0))
  if(key==='finance-us-plan-v1')return object(v.cards)&&object(v.months)&&Array.isArray(v.extra)
  if(key.startsWith('finance-points-v1:'))return day(v.updated)&&Array.isArray(v.lots)&&(v.balance===null||Number.isFinite(v.balance))
  if(key.startsWith('waiver:'))return Object.entries(v).every(([m,x])=>/^\d{4}-(0[1-9]|1[012])$/.test(m)&&typeof x==='boolean')
  return typeof v.done==='boolean'&&(!v.date||day(v.date))&&
    (v.manual===undefined||typeof v.manual==='boolean')&&(v.note==null||typeof v.note==='string')
}
function verified(entries){
  try{return object(entries)&&Object.keys(entries).length<=20000&&Object.entries(entries).every(([k,v])=>valid(k,v))}
  catch{return false}
}
function revision(entries){
  return hash(JSON.stringify(Object.keys(entries).sort().map(k=>[k,entries[k]])))
}
function hashes(entries){
  return Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,hash(v)]))
}
function mergeQuotes(current,incoming){
  const values=decode(current)
  for(const [d,q] of Object.entries(decode(incoming)))if(!values[d]||values[d].time<q.time)values[d]=q
  return JSON.stringify(values)
}
// Compare each key with the precise value acknowledged by this browser.
// Non-overlapping edits merge. Divergent edits to the same key abort the batch.
export function reconcile(current,change){
  if(!object(change)||!verified(change.entries))return {state:'invalid'}
  const {known,entries}=change
  if(known!==null&&(!object(known)||Object.keys(known).length>20000||
    !Object.entries(known).every(([k,v])=>sharedKey(k)&&digest(v))))return {state:'invalid'}
  const previous=known||{}
  if(Object.keys(previous).some(k=>!Object.hasOwn(current,k)))return {state:'conflict'}
  const next={...current},pull={}
  for(const k of new Set([...Object.keys(current),...Object.keys(entries)])){
    const ours=entries[k],theirs=current[k]
    if(ours===theirs)continue
    if(k===quotes&&ours!==undefined&&theirs!==undefined)next[k]=mergeQuotes(theirs,ours)
    else if(theirs===undefined||ours!==undefined&&previous[k]===hash(theirs))next[k]=ours
    else if(ours!==undefined&&previous[k]!==hash(ours))return {state:'conflict'}
    if(next[k]!==ours)pull[k]=next[k]
  }
  if(!known&&!change.restore&&Object.keys(pull).some(k=>k!==quotes))return {state:'available'}
  if(!Object.keys(next).length||!Object.keys(current).length&&Object.keys(next).every(k=>k===quotes))return {state:'empty'}
  return {state:'ok',next,pull,known:hashes(next)}
}
export const maxSnapshot=16*1024*1024
export function continuity(dir,disabled=false){
  const file=join(dir,'browser.json')
  function read(path,optional=true){
    const stat=lstatSync(path,{throwIfNoEntry:false})
    if(!stat&&optional)return null
    if(!stat?.isFile()||stat.nlink!==1||stat.size>maxSnapshot||realpathSync(path)!==path)throw Error('Unsafe state file')
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW)
    try{return decode(readFileSync(fd,'utf8'))}finally{closeSync(fd)}
  }
  function active(){
    if(disabled||!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()||realpathSync(dir)!==dir)return false
    return read(join(dir,'binding.json'))?.browserSync===1
  }
  function current(){
    const record=read(file)
    if(!record)return {entries:{},revision:'',updated:null}
    if(record.v!==1||!verified(record.entries)||!Number.isFinite(Date.parse(record.updated))||
       record.revision!==revision(record.entries))throw Error('Snapshot integrity check failed')
    return record
  }
  function write(path,value){
    const tmp=join(dir,'.state-'+randomUUID())
    const fd=openSync(tmp,'wx',0o600)
    try{writeFileSync(fd,JSON.stringify(value)+'\n');fsyncSync(fd)}finally{closeSync(fd)}
    renameSync(tmp,path)
  }
  function inspect(){
    if(!active())return {state:'disabled'}
    const {revision,updated}=current()
    const status=read(join(dir,'latest.json'))
    return {state:revision?'ready':'empty',revision,updated,
      published:status?.completed||null,asOf:status?.asOf||null,
      incomplete:!!status?.sources?.length}
  }
  function exchange(change,onWrite=()=>{}){
    if(!active())return {state:'disabled'}
    const prior=current()
    if(change?.restore&&change.restoreRevision!==prior.revision)return {state:'conflict'}
    const {next,...result}=reconcile(prior.entries,change)
    if(!next)return result
    const stamp=revision(next)
    if(stamp!==prior.revision){
      const packet={v:1,entries:next,revision:stamp,updated:new Date().toISOString()}
      if(Buffer.byteLength(JSON.stringify(packet))+1>maxSnapshot)return {state:'invalid'}
      if(prior.revision)write(join(dir,'browser.previous.json'),prior)
      write(file,packet)
    }
    const saved=current()
    if(saved.revision!==stamp)throw Error('Local read-back failed')
    if(stamp!==prior.revision){
      const keys=Object.keys(next).filter(key=>next[key]!==prior.entries[key])
      onWrite(keys,stamp)
    }
    return {...result,revision:saved.revision,updated:saved.updated}
  }
  return {inspect,exchange}
}
