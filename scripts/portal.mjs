import {selectedNote} from './notes.mjs'
import {readiness} from './readiness.mjs'
// One loopback origin. The finance build, daily briefs and health store remain independent.
import { calendarFile, withCalendarTime } from './ical.mjs'
import {reminderService} from './apple.mjs'
import {continuity,maxSnapshot} from './continuity.mjs'
import { createServer } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify, parseArgs } from 'node:util'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
  mkdirSync, lstatSync, renameSync, openSync, closeSync, constants } from 'node:fs'

const project = fileURLToPath(new URL('../', import.meta.url))
const run = promisify(execFile)
const local = '127.0.0.1'
const images = {'.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg',
  '.webp':'image/webp', '.avif':'image/avif', '.svg':'image/svg+xml'}
const common = "default-src 'none'; base-uri 'none'; form-action 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
const healthPolicy = common + "script-src 'self'; connect-src 'self'; frame-ancestors 'self'"

// Never project source objects, file paths, clinical values or device data.
const dayOnly = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
const timestamp = s => typeof s === 'string' && Number.isFinite(Date.parse(s))
  ? new Date(s).toISOString() : null

function healthSummary(dir, sheetStatus, zone, mealWindow, dailyCoverage) {
  const day = new Intl.DateTimeFormat('sv-SE',{timeZone:zone || process.env.FOLIO_BRIEF_ZONE || 'Asia/Shanghai'}).format(new Date())
  const read = file => {
    try { return JSON.parse(readFileSync(regular(join(dir,file)),'utf8')) }
    catch { return null }
  }
  const data = read('health-data.json')
  const checks = Array.isArray(data?.records) ? data.records.filter(r=>!r?.measurement_only ||
    Object.keys(r.serum||{}).length || Object.keys(r.urine||{}).length || r.imaging?.length) : null
  const visits = [...new Set((checks || []).map(r=>r?.date).filter(dayOnly))].sort().slice(-16)
  const db = read('meals.json')
  const entries = Array.isArray(db?.entries) ? db.entries : null
  let cloud
  try { cloud = sheetStatus && entries ? sheetStatus(dir,db) : null }
  catch { cloud = undefined }
  let daily
  try {
    const coverage=dailyCoverage?.(dir)
    if(coverage!=null){
      const updated=timestamp(coverage.updated)
      daily=dayOnly(coverage.through)&&updated?{through:coverage.through,updated}:{error:true}
    }
  }catch{daily={error:true}}
  let diet=null
  if(zone && entries && mealWindow){
    try {
      const item=mealWindow(db,day)
      const natural=v=>Number.isSafeInteger(v)&&v>=0
      if(item?.date===day && [item.count,item.known,item.days,item.sodiumDays,item.previousHigh].every(natural)
        && item.known<=item.count && item.days<=7 && item.sodiumDays<=item.days
        && item.previousHigh<=Math.min(6,item.sodiumDays) && Number.isFinite(item.line) && item.line>0
        && (item.known ? Number.isFinite(item.amount)&&item.amount>=0 : item.amount===null)){
        const {count,known,amount,days,sodiumDays,previousHigh,line}=item
        diet={day,count,known,amount,days,sodiumDays,previousHigh,line,estimated:item.estimated===true}
        const seen=item.occasions
        if(Array.isArray(seen)&&seen.length<=count&&(!count||seen.length)&&seen.length===new Set(seen).size
          &&seen.every(type=>['早餐','午餐','晚餐','加餐'].includes(type)))diet.occasions=seen
      }
    }catch{ /* A meal data issue must not conceal other source health. */ }
  }
  return {
    ...(zone?{diet}:{}),
    ...(daily?{daily}:{}),
    records:checks?.length ?? null,
    medications:Array.isArray(data?.medication_events) ? data.medication_events.length : null,
    latest:visits.at(-1) ?? null, visits,
    meals:entries?.filter(e=>e?.date===day).length ?? null,
    unconfirmed:entries?.filter(e=>e && e.confirmed!==true).length ?? null,
    drive:!!cloud, checked:timestamp(cloud?.checked),
    conflicts:cloud === undefined || !entries ? null : cloud ? cloud.issues.length + cloud.conflicts.length : 0,
    apple:timestamp(read('apple-health.json')?.syncedAt)
  }
}

function regular(path) {
  // A symlink is not an invitation to serve a file from somewhere else.
  if (realpathSync(path) !== path || !statSync(path).isFile()) throw Object.assign(Error(), {code:'ENOENT'})
  return path
}

// Personal priorities are plain text for local review. Never put them in the
// generated HTML, a subprocess argument, a health record or the ledger.
const focusText = v => typeof v === 'string' && [...v].length <= 500 &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(v)

function hasWorkspace(root) {
  return lstatSync(resolve(root,'../data/workspace'),{throwIfNoEntry:false})?.isDirectory() === true
}

function focusStore(root,demo) {
  const home = resolve(root,hasWorkspace(root) ? '../data/workspace' : '../Folio')
  const dir = join(home,'preferences')
  const path = join(dir,'focus.json')
  let memory = ''
  function directories(create) {
    for (const folder of [home,dir]) {
      const info = lstatSync(folder,{throwIfNoEntry:false})
      if (!info) {
        if (!create) return false
        mkdirSync(folder,{mode:0o700})
      } else if (!info.isDirectory()) throw Error('Unsafe preferences directory')
    }
    return true
  }
  function get() {
    if (demo) return memory
    if (!directories(false)) return ''
    const info = lstatSync(path,{throwIfNoEntry:false})
    if (!info) return ''
    if (!info.isFile() || info.nlink !== 1 || info.size > 16384) throw Error('Unsafe preferences file')
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const data = JSON.parse(readFileSync(fd,'utf8'))
      if (!focusText(data?.text)) throw Error('Invalid preferences')
      return data.text
    } finally { closeSync(fd) }
  }
  function update(text,previous) {
    // No await between the comparison and atomic commit, including across tabs.
    if (get() !== previous) return false
    if (demo) { memory = text; return true }
    directories(true)
    const temp = join(dir,'.focus-'+randomUUID())
    const fd = openSync(temp,'wx',0o600)
    try {
      try { writeFileSync(fd, JSON.stringify({text})+'\n',{flush:true}) }
      finally { closeSync(fd) }
      renameSync(temp,path)
    } catch (error) {
      rmSync(temp,{force:true})
      throw error
    }
    return true
  }
  return {get,update}
}

async function focusRequest(req,store,send,fail,previewNotes) {
  if (req.method === 'GET') return send(JSON.stringify({text:store.get(),previewNotes:previewNotes||undefined}))
  return readChange(req,fail,data=>{
    if (!focusText(data?.text) || !focusText(data?.previous) || Object.keys(data).length !== 2) return fail(400)
    if (!store.update(data.text,data.previous)) return fail(409)
    return send(JSON.stringify({text:data.text}))
  })
}

async function readChange(req,fail,accept,limit=16384) {
  if (req.method !== 'PUT') return fail(405)
  if (req.headers.origin !== 'http://'+req.headers.host) return fail(403)
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(req.headers['content-type'] || '')) {
    return fail(415)
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) return fail(413)
    chunks.push(chunk)
  }
  let data
  try { data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) }
  catch { return fail(400) }
  return accept(data)
}

const contract=/^  const loaded=\/\*orbit-contract:1\*\/null$/m
const rebuild='网页与本机服务版本不匹配。请先保留草稿，再运行 python3 scripts/build.py 重新生成网页。'
const restart='无法确认已有服务的版本。请先保留草稿，确认并关闭旧的 Orbit 服务后再双击启动。'
const conflict='该端口由其他服务或工作台使用。请先保留草稿，确认原来的 Orbit 服务，避免混用浏览器记录。'
const digest=value=>createHash('sha256').update(value).digest('hex')

// The launcher compares only opaque identifiers. No paths, preferences or
// journal values enter the stamp. Child Python processes reload on each call.
function runtimeStamp(root,health,dataDir,demo,unified) {
  const directory=path=>{
    const {dev,ino}=statSync(path,{bigint:true})
    return [String(dev),String(ino)]
  }
  const identity=[directory(root),unified]
  const files=['portal.mjs','ical.mjs','apple.mjs','continuity.mjs','readiness.mjs','notes.mjs'].map(name=>join(project,'scripts',name))
  if (health) {
    const code=resolve(health.page,'../..')
    identity.push(directory(code))
    if (!demo) identity.push(directory(dataDir))
    const names=['app','http','store','daily-summary','nutrition','progress','sheets',
      'activity','body','doses','meal-guidance','read-controls']
    if (demo) names.push('demo')
    for (const name of names) files.push(join(code,'server',name+'.mjs'))
    // These browser utilities are also imported once by the Node service.
    // Style sheets and browser-only views can still refresh without a restart.
    for(const name of ['apple-series','meal-scope','meal-zones','measurement','nutrients']){
      files.push(join(code,'web','src',name+'.js'))
    }
  }
  const workspace=digest(JSON.stringify(identity))
  const versions=new Map()
  const fingerprint=()=>digest(JSON.stringify(files.map(path=>{
    try {
      const info=statSync(path,{bigint:true,throwIfNoEntry:false})
      if(!info?.isFile()||realpathSync(path)!==path)return null
      const key=[info.dev,info.ino,info.ctimeNs,info.mtimeNs,info.size].join(':')
      if(versions.get(path)?.key===key)return versions.get(path).hash
      const hash=digest(readFileSync(path))
      versions.set(path,{key,hash})
      return hash
    }
    catch { return null }
  })))
  const runtime=fingerprint()
  return {workspace,runtime,changed:()=>runtime!==fingerprint()}
}

export function reuseProblem(active,expected) {
  if (active?.app!=='folio'||active.demo!==expected.demo) return conflict
  if (!active.workspace||!active.runtime||active.restart!==false) return restart
  if (active.health!==expected.health) return restart
  if (active.workspace!==expected.workspace) return conflict
  if (active.runtime!==expected.runtime||expected.restart) return restart
  if (!active.page||active.page!==expected.page) return rebuild
  return ''
}

function dashboard(root, demo, stamp) {
  const path = join(root, demo ? 'demo.html' : 'index.html')
  let cached
  return () => {
    const info = statSync(regular(path), {bigint:true})
    const key = [info.ino,info.ctimeNs,info.mtimeNs,info.size].join(':')
    if (key === cached?.key) return cached
    const source = readFileSync(path,'utf8').replace(/\r\n?/g,'\n')
    const revision = contract.test(source) ? digest(key) : null
    const {workspace,runtime}=stamp
    const html = source.replace(contract,'  const loaded='+JSON.stringify({workspace,runtime,page:revision}))
    const hashes = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),
      m => "'sha256-" + createHash('sha256').update(m[1]).digest('base64') + "'")
    const policy = common + "frame-ancestors 'none'; frame-src 'self'; " +
      "connect-src 'self' https://api.frankfurter.dev https://api.coinbase.com; " +
      "script-src " + (hashes.join(' ') || "'none'")
    const art = new Set()
    // Match the wallet CSS, image tags, card catalog and inventory image map.
    const refs = /(?:src="|url\('|"(?:art|src)"\s*:\s*")((本地数据|演示数据|data\/(?:local|demo))\/(?:卡面|待办卡\/卡面|设备资产\/图片)\/[a-z0-9_-][\w.-]*\.(?:png|jpe?g|webp|avif|svg))['"]/gi
    for (const [,name,folder] of html.matchAll(refs)) {
      if (demo === (folder === '演示数据' || folder === 'data/demo')) art.add('/'+name)
    }
    cached = {key, html, policy, art, revision}
    return cached
  }
}

async function attachHealth(appDir, dataDir, demo) {
  let scratch
  const cleanup = () => { if (scratch) rmSync(scratch,{recursive:true,force:true}) }
  try {
    const code = realpathSync(appDir)
    const module = name => import(pathToFileURL(join(code, 'server', name+'.mjs')).href)
    const {app} = await module('app')
    const page = regular(join(code,'web/index.html'))
    if (demo) {
      const {fixture} = await module('demo')
      // Keep sample data isolated from the private journal.
      scratch = mkdtempSync(join(realpathSync(tmpdir()),'folio-demo-'))
      dataDir = scratch
      writeFileSync(join(scratch,'health-data.json'), JSON.stringify(fixture()), {mode:0o600})
    } else {
      dataDir = realpathSync(dataDir)
      if (dataDir === code || dataDir.startsWith(code+'/')) throw Error('Invalid data directory')
      // Check the directory without coupling meals and Apple Health to
      // the presence of lab results. Each endpoint validates its own input.
      let present=false
      for(const source of ['health-data.json','meals.json','apple-health.json']){
        const file=join(dataDir,source)
        if(!lstatSync(file,{throwIfNoEntry:false}))continue
        regular(file)
        present=true
      }
      if(!present)throw Error('Missing journal directory')
    }
    const server = app(dataDir,demo)
    // Reuse the original server and its port-aware request handler, including
    // the journal's own origin validation and meal locks.
    const listeners = server.listeners('request')
    if (listeners.length !== 1) throw Error('Unexpected journal interface')
    const [handle] = listeners
    server.off('request',handle)
    server.once('close',cleanup)
    const sheetStatus = demo ? null : (await module('sheets')).sheetStatus
    const {mealWindow}=await module('meal-guidance').catch(()=>({}))
    const {dailyCoverage}=demo?{}:await module('store').catch(()=>({}))
    return {server,handle,page,summary:zone=>healthSummary(dataDir,sheetStatus,zone,mealWindow,dailyCoverage)}
  } catch {
    cleanup()
    return null
  }
}

function authorized(req, port) {
  const {host,origin,referer} = req.headers
  const site = req.headers['sec-fetch-site']
  if (host !== local+':'+port || (origin !== undefined && origin !== 'http://'+host)) return false
  if (!site || site === 'same-origin' || site === 'none') return true
  // A user can follow the old file:// launch link. No exceptions for API or iframe requests.
  return req.method === 'GET' && req.url === '/' && !origin && !referer &&
    req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document' &&
    req.headers['sec-fetch-user'] === '?1'
}

// The browser only receives opaque revision keys. Any schedule change invalidates
// an old selection. Never trust client-supplied titles, dates, paths or URLs.
function calendarSnapshot(digest) {
  const entries = new Map()
  const items = digest.items.map(item=>{
    const calendar = {}
    function add(kind,at,endAt=null,location='') {
      const {id,category,title,estimated} = item
      const row = {id,kind,at,endAt,location,category,title,estimated}
      if (item[kind+'Zone']) {
        row.assumedZone = item[kind+'Zone']
        row.estimated = true
      }
      // Keep existing keys for unchanged all-day and fully resolved entries.
      if (item[kind+'Time']) row.time = item[kind+'Time']
      if (kind==='event' && item.eventEndTime) row.endTime = item.eventEndTime
      const key = createHash('sha256').update(JSON.stringify(row)).digest('hex')
      entries.set(key,row)
      calendar[kind] = key
    }
    if (!item.done && item.state !== '已完成') {
      if (item.eventAt) add('event',item.eventAt,item.eventEndAt,item.location)
      if (item.deadline && item.state === '待处理') add('deadline',item.deadline)
    }
    return {...item,calendar}
  })
  return {entries,view:{...digest,items}}
}

async function openInCalendar(contents) {
  if (process.platform !== 'darwin') return false
  const dir = mkdtempSync(join(realpathSync(tmpdir()),'orbit-calendar-'))
  const file = join(dir,'Orbit.ics')
  const clean = () => {
    try { rmSync(dir,{recursive:true,force:true}) } catch {}
  }
  try {
    writeFileSync(file,contents,{flag:'wx',mode:0o600})
    await run('/usr/bin/open',['-b','com.apple.iCal',file],{timeout:10000})
    // Launch Services returns before Calendar necessarily reads the file.
    setTimeout(clean,300000).unref()
    return true
  } catch {
    clean()
    return false
  }
}

export async function createPortal({
  root = project, demo = false, appDir = process.env.FOLIO_HEALTH_APP,
  dataDir = process.env.FOLIO_HEALTH_DATA, calendarOpener = openInCalendar, noteReader = process.platform==='darwin'?selectedNote:null
} = {}) {
  root = realpathSync(root)
  const unified = hasWorkspace(root)
  appDir ||= resolve(root,unified ? '../data/health/renal-journal' : '../Folio/health-app')
  dataDir ||= resolve(root,unified ? '../data/health/health_dashboard' : '../../Health/health_dashboard')
  const health = await attachHealth(appDir,dataDir,demo)
  const server = health?.server ?? createServer()
  const stamp = runtimeStamp(root,health,dataDir,demo,unified)
  const page = dashboard(root,demo,stamp)
  const focus = focusStore(root,demo)
  const previewNotes=unified&&!demo&&typeof noteReader==='function'
  let readingNote=false
  const apple = reminderService(resolve(root,'../data/workspace'),demo||!unified)
  const mirror=continuity(resolve(root,'../data/workspace/mobile'),demo||!unified)
  const filename = demo ? '/demo.html' : '/index.html'
  const status = {app:'folio',demo,health:!!health}
  const version = () => ({...status,workspace:stamp.workspace,runtime:stamp.runtime,
    restart:stamp.changed(),page:page().revision})
  let brief
  const careers = new Map()
  async function applications(summary) {
    const file = regular(join(root,'scripts/career.py'))
    const {stdout} = await run('python3',[file,...(summary ? ['--summary'] : [])], {
      cwd:root, env:{...process.env,FOLIO_DEMO:demo?'1':'0',PYTHONUTF8:'1'},
      timeout:10000, maxBuffer:4*1024*1024
    })
    return JSON.stringify(JSON.parse(stdout))
  }
  let demoMail
  async function mailData(command, change) {
    if (demo && demoMail) return demoMail
    const options = {cwd:root,env:{...process.env,FOLIO_DEMO:demo?'1':'0',PYTHONUTF8:'1'},
      maxBuffer:9*1024*1024,timeout:10000}
    const child = run('python3',[regular(join(root,'scripts/mail.py')),command],options)
    if (change) {
      child.child.stdin.on('error',()=>{})
      child.child.stdin.end(JSON.stringify(change))
    }
    const data = JSON.parse((await child).stdout)
    if (demo) demoMail = data
    return data
  }
  let journalQueue=Promise.resolve(), journalFailed=false
  async function activity(mode,fields){
    if(demo||!unified)return {ok:true,items:[],total:0,more:false}
    const job=run('python3',['-B',regular(join(root,'scripts/activity.py')),mode],
      {cwd:root,timeout:12000,maxBuffer:150000,env:{...process.env,FOLIO_DEMO:'0'}})
    job.child.stdin.on('error',()=>{})
    job.child.stdin.end(JSON.stringify(fields))
    return JSON.parse((await job).stdout)
  }
  function record(area,action,state='ok',extra={}){
    if(demo||!unified)return
    journalQueue=journalQueue.then(()=>activity('note',{source:'web',area,action,state,...extra}))
      .catch(()=>{journalFailed=true})
  }
  function recordBrowser(keys,revision){
    const groups=new Map()
    for(const k of keys){
      const op=k==='finance-ledger-v2'?'ledger save':k==='folio-devices-v1'?'devices save':
        k==='finance-us-plan-v1'?'wallet plan':k==='finance-quotes-v1'?'ledger rates':
        k.startsWith('waiver:')?'wallet waiver':k.startsWith('finance-points-v1:')?'wallet points':'wallet checks'
      groups.set(op,1+(groups.get(op)||0))
    }
    for(const [pair,count]of groups){
      const [area,action]=pair.split(' ')
      record(area,action,'ok',{count,trace:revision})
    }
  }
  let openingCalendar = false
  async function calendarRequest(req,res,send,fail) {
    return readChange(req,fail,async data=>{
      const {mode,keys,times={}} = data ?? {}
      if (!['open','download'].includes(mode) || Object.keys(data).some(k=>!['mode','keys','times'].includes(k)) ||
          !Array.isArray(keys) || !keys.length || keys.length > 200 ||
          keys.some(k=>typeof k !== 'string' || !/^[a-f0-9]{64}$/.test(k))) return fail(400)
      const unique = new Set(keys)
      if (!times || typeof times!=='object' || Array.isArray(times) ||
          Object.keys(times).some(key=>!unique.has(key))) return fail(400)
      const {entries} = calendarSnapshot(await mailData('view'))
      if (keys.some(key=>!entries.has(key))) return fail(409)
      let rows
      try {
        rows = [...unique].map(key=>withCalendarTime(entries.get(key),times[key]))
      } catch { return fail(400) }
      const contents = calendarFile(rows)
      if (mode === 'open' && !demo) {
        if (openingCalendar) return fail(429)
        openingCalendar = true
        try {
          if (await calendarOpener(contents)) return send(JSON.stringify({opened:true,count:rows.length}))
        } finally { openingCalendar = false }
      }
      res.setHeader('Content-Disposition','attachment; filename="Orbit.ics"')
      return send(contents,'text/calendar; charset=utf-8')
    },65536) // Up to 200 keys plus per-entry clock and zone selections.
  }
  async function mailRequest(req,send,fail) {
    if (req.method==='GET') return send(JSON.stringify(calendarSnapshot(await mailData('view')).view))
    return readChange(req,fail,async data=>{
      if (!/^[a-f0-9]{32}$/.test(data?.id) || typeof data.done!=='boolean' ||
          typeof data.previous!=='boolean' || !/^[a-f0-9]{64}$/.test(data.revision) || Object.keys(data).length!==4) return fail(400)
      if (demo) {
        const row=(await mailData('view')).items.find(i=>i.id===data.id)
        if (!row || row.state!=='待处理' || row.done!==data.previous || row.revision!==data.revision) return fail(409)
        row.done=data.done
      } else if (!(await mailData('toggle',data)).ok) return fail(409)
      return send(JSON.stringify({ok:true}))
    })
  }
  async function history() {
    const {stdout} = await run('python3',[regular(join(root,'scripts/briefing.py')),'history'], {
      cwd:root, env:{...process.env,FOLIO_DEMO:demo?'1':'0',PYTHONUTF8:'1'},
      timeout:10000, maxBuffer:256*1024
    })
    const list = JSON.parse(stdout)
    if (!Array.isArray(list)) throw Error('Invalid brief history')
    return list
  }

  server.on('request',async (req,res) => {
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    function send(data,type='application/json; charset=utf-8',code=200) {
      res.statusCode = code
      res.setHeader('Content-Type',type)
      res.end(data)
    }
    function fail(code) {
      const message = {400:'请检查输入内容与长度',403:'仅允许本机同源访问',404:'没有此资源',405:'不支持此操作',
        409:'记录已更新，请刷新后重试',413:'内容过长',415:'只支持 JSON'}
      return send(JSON.stringify({error:message[code] || '本机服务暂不可用'}),undefined,code)
    }
    try {
      const address=server.address()
      if (!address) {
        // A late request must not reach the old workspace during a restart.
        res.setHeader('Connection','close')
        res.setHeader('Retry-After','1')
        return fail(503)
      }
      if (!authorized(req,address.port)) return fail(403)
      const [path] = req.url.split('?')
      if(path==='/portal/activity'){
        if(req.method!=='GET')return fail(405)
        const params=new URL(req.url,'http://'+req.headers.host).searchParams
        const before=Number(params.get('before')||0),area=params.get('area')||'',trace=params.get('trace')||''
        if(!Number.isSafeInteger(before)||before<0||!/^[a-z]{0,15}$/.test(area)||!/^(?:ORB-)?[a-f0-9]{0,64}$/.test(trace))return fail(400)
        await journalQueue
        const result=await activity('list',{before,area,trace,issues:params.get('issues')==='1'})
        return send(JSON.stringify({...result,warning:journalFailed}))
      }
      if(!demo&&unified&&['POST','PUT','DELETE'].includes(req.method)){
        const entry=path==='/portal/focus'?['today','preferences']:path==='/portal/mail'?['mail','check']:
          path==='/portal/mail/calendar'?['mail','calendar']:path==='/api/meal-sync'?['health','queue']:
          path==='/api/doses/import'?['health','accept']:path==='/api/doses/auto'?['health','edit']:
          path==='/api/sheet/resolve'?['health','resolve']:path==='/api/meals'?['health','add']:
          /^\/api\/meals\/[0-9a-f-]+$/.test(path)?['health',req.method==='DELETE'?'remove':'edit']:null
        if(entry)res.once('finish',()=>{
          const status=res.statusCode
          const action=entry[1]==='calendar'&&res.hasHeader('Content-Disposition')?'export':entry[1]
          record(entry[0],action,status===409?'conflict':status>=400?'error':'ok')
        })
      }
      if (!/^\/(?!\/)/.test(path) || path.includes('\\') || path.includes('..')) return fail(404)
      if (/^\/(?:api|styles|src)\//.test(path)) {
        if (!health) return fail(503)
        return await health.handle.call(server,req,res)
      }
      if (path === '/portal/mail/calendar') return await calendarRequest(req,res,send,fail)
      if (path === '/portal/mail') return await mailRequest(req,send,fail)
      if (path === '/portal/selected-note') {
        if(!previewNotes)return fail(404)
        return await readChange(req,fail,async data=>{
          if(data?.action!=='preview'||Object.keys(data).length!==1)return fail(400)
          if(readingNote)return fail(409)
          readingNote=true
          try{return send(JSON.stringify(await noteReader()))}
          finally{readingNote=false}
        },128)
      }
      if (path === '/portal/focus') return await focusRequest(req,focus,send,fail,previewNotes)
      if (path === '/portal/continuity') {
        if(req.method==='GET')return send(JSON.stringify(mirror.inspect()))
        return await readChange(req,fail,input=>{
          if(input?.workspace!==stamp.workspace||input.runtime!==stamp.runtime||stamp.changed())return fail(409)
          const data=mirror.exchange(input,recordBrowser)
          if(['invalid','conflict'].includes(data.state))record('browser','exchange',data.state==='conflict'?'conflict':'blocked')
          else if(data.state==='ok'&&Object.keys(data.pull).length)record('browser','restore','ok',
            {trace:data.revision,count:Object.keys(data.pull).length})
          if(data.state==='invalid')return fail(400)
          return send(JSON.stringify(data))
        },maxSnapshot)
      }
      if (path === '/portal/reminders') {
        if(req.method==='GET')return send(JSON.stringify(await apple.list(req.url.endsWith('?refresh=1'))))
        return await readChange(req,fail,async input=>{
          const data=await apple.change(input)
          if(['create','complete'].includes(input?.action))record('reminders',input.action==='create'?'add':'complete',
            data.status==='ok'?'ok':['verify','conflict'].includes(data.status)?'review':'blocked')
          if(data.status==='invalid')return fail(400)
          return send(JSON.stringify(data))
        },8192)
      }
      if (req.method !== 'GET') return fail(405)
      if (path === '/portal/readiness') {
        const summary=demo||!unified?{schedule:null,snapshot:null}:readiness(resolve(root,'../data/workspace'))
        return send(JSON.stringify(summary))
      }
      if (path === '/portal/status') return send(JSON.stringify(req.url==='/portal/status?version=1'?version():status))
      if (path === '/portal/career' || path === '/portal/career-summary') {
        if (!careers.has(path)) careers.set(path, applications(path.endsWith('-summary')).finally(()=>careers.delete(path)))
        return send(await careers.get(path))
      }
      if (path === '/portal/health-summary') {
        if (!health) return fail(503)
        const zones=new URL(req.url,'http://127.0.0.1').searchParams.getAll('zone')
        if(zones.length){
          if(zones.length!==1 || !zones[0] || zones[0].length>100)return fail(400)
          try{new Intl.DateTimeFormat('en',{timeZone:zones[0]})}catch{return fail(400)}
        }
        return send(JSON.stringify(health.summary(zones[0])))
      }
      if (path === '/portal/briefings') {
        brief ??= history().finally(() => { brief = null })
        return send(JSON.stringify(await brief))
      }
      if (path === '/' || path === filename) {
        const {html,policy,revision} = page()
        if (!revision) return send(rebuild,'text/plain; charset=utf-8',409)
        res.setHeader('Content-Security-Policy',policy)
        return send(html,'text/html; charset=utf-8')
      }
      if (path === '/health/' || path === '/health') {
        if (!health) return fail(503)
        const embedded = new URL(req.url,'http://'+req.headers.host).searchParams.get('embedded') === '1'
        const html = readFileSync(regular(health.page),'utf8')
          .replace('<html',embedded ? '<html data-embedded="true"' : '<html')
          .replace('</head>','<link rel="stylesheet" href="/health/theme.css"></head>')
        res.setHeader('Content-Security-Policy',healthPolicy)
        return send(html,'text/html; charset=utf-8')
      }
      if (path === '/health/theme.css') {
        return send(readFileSync(regular(join(root,'src/features/health/theme.css'))),'text/css; charset=utf-8')
      }
      let name
      try { name = decodeURIComponent(path) } catch { return fail(400) }
      const type = images[extname(name).toLowerCase()]
      if (!type || !page().art.has(name)) return fail(404)
      // Only allow the ledger root to point outside the app, and only to the
      // designated sibling. Keep checking each referenced artwork path below it.
      if (unified && !demo && name.startsWith('/本地数据/')) {
        const store = resolve(root,'../data/finance')
        if (realpathSync(join(root,'本地数据')) !== store) return fail(404)
        return send(readFileSync(regular(join(store,name.slice('/本地数据/'.length)))),type)
      }
      return send(readFileSync(regular(join(root,name))),type)
    } catch (error) {
      if (!res.headersSent) fail(error.code==='ENOENT' ? 404 : 500)
      else res.destroy()
    }
  })
  return {server,status,version}
}

// Node drains HTTP requests on close(), but browsers can also keep
// speculative TCP connections open without ever sending a first request.
export function drainOnStop(server) {
  const unused=new Set()
  server.on('connection',socket=>{
    unused.add(socket)
    socket.once('close',()=>unused.delete(socket))
  })
  server.on('request',req=>unused.delete(req.socket))
  return ()=>{
    server.close()
    for(const socket of unused)if(socket.bytesRead===0)socket.destroy()
  }
}

async function start() {
  const {values} = parseArgs({options:{demo:{type:'boolean'},port:{type:'string'},open:{type:'boolean'}}})
  const demo = !!values.demo || process.env.FOLIO_DEMO === '1'
  const port = Number(values.port ?? (demo ? 4821 : 4820))
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('请检查端口。')
  try { regular(resolve(project,demo?'demo.html':'index.html')) }
  catch { throw Error('请先在项目目录运行 python3 scripts/build.py'+(demo?' --demo':'')) }
  const {server,status,version} = await createPortal({demo})
  const stop=drainOnStop(server)
  if (!version().page) {
    server.close()
    throw Error(demo?rebuild.replace('build.py','build.py --demo'):rebuild)
  }
  const launch = url => {
    if (process.send) process.send({url})
    console.log('Orbit · '+url)
    if (values.open && process.platform==='darwin') execFile('open',[url])
  }
  try {
    await new Promise((ok,fail)=>{
      server.once('error',fail)
      server.listen(port,local,ok)
    })
  } catch (error) {
    server.close()
    if (error.code==='EADDRINUSE' && values.open) {
      const url = 'http://'+local+':'+port+'/'
      let active
      try {
        const response = await fetch(url+'portal/status?version=1',{signal:AbortSignal.timeout(1500),redirect:'error'})
        if (response.ok) active = await response.json()
      } catch {}
      const problem = reuseProblem(active,version())
      if (problem) throw Error(problem)
      return launch(url)
    }
    throw Error('无法启动本机服务，请检查端口 '+port+' 是否已被占用。')
  }
  if (!status.health) console.warn('健康模块未连接。财务和简报仍可使用。')
  launch('http://'+local+':'+server.address().port+'/')
  for (const name of ['SIGINT','SIGTERM']) process.once(name,stop)
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // The double-click launcher exits only after the child has bound the
  // loopback port or validated an existing instance of this workspace.
  if (process.argv.includes('--detach')) {
    const child=spawn(process.execPath,process.argv.slice(1).filter(x=>x!=='--detach'),{
      detached:true,stdio:['ignore','ignore','ignore','ipc']
    })
    const fail=message=>{console.error(message);process.exitCode=1}
    child.once('error',error=>fail(error.message))
    child.once('exit',()=>fail('Orbit 启动中断，请重新启动。'))
    child.once('message',({url,error})=>{
      child.removeAllListeners('exit')
      if (error) fail(error)
      else console.log('Orbit · '+url)
      if (child.connected) child.disconnect()
      child.unref()
    })
  } else start().catch(error => {
    if (process.send) process.send({error:error.message})
    console.error(error.message)
    process.exitCode=1
  })
}
