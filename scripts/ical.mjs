import {createHash} from 'node:crypto'

// Fold physical lines by UTF-8 octets. The continuation space counts toward the limit.
function fold(line) {
  let value='',size=0
  for(const char of line){
    const bytes=Buffer.byteLength(char)
    if(size+bytes>75){
      value+='\r\n '
      size=1
    }
    value+=char
    size+=bytes
  }
  return value
}

function text(value){
  return value.replace(/\\/g,'\\\\').replace(/[,;]/g,'\\$&')
    .replace(/\r\n|[\r\n\u0085\u2028\u2029]/g,'\\n').replace(/[\x00-\x1f\x7f-\x9f]/g,' ')
}

function safeLabel(value){
  return typeof value==='string' && !/[@＠]|[a-z][\w+.-]*:\/\/|www\.|mailto:|tel:/i.test(value)
    ? value.trim() : ''
}

function utc(instant){
  const iso=instant.toISOString()
  if(iso.length!==24)throw new RangeError('Unsupported calendar year')
  return iso.slice(0,19).replace(/[-:]/g,'')+'Z'
}

// Date-only values are civil days. Never use the host's local time for conversion.
function parse(value){
  const match=typeof value==='string' && /^(\d{4}-\d\d-\d\d)(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(value)
  if(!match || new Date(match[1]).toISOString().slice(0,10)!==match[1]){
    throw new RangeError('Invalid date or missing time zone')
  }
  return match[2] ? utc(new Date(value)) : match[1].replaceAll('-','')
}

// A manual selection can only supply a missing wall clock on the server's
// own calendar day. Verify the offset against the chosen IANA zone on that
// date. This rejects DST gaps and distinguishes the two repeated hours.
function onDay(day, clock, zone){
  if(typeof clock!=='string'||!/^(?:[01]\d|2[0-3]):[0-5]\d[+-](?:0\d|1[0-4]):[0-5]\d$/.test(clock))
    throw new RangeError('Invalid calendar clock')
  const value=day+'T'+clock
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
    .formatToParts(new Date(value))
  const p=Object.fromEntries(parts.map(({type,value})=>[type,value]))
  if(p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute!==value.slice(0,16))
    throw new RangeError('Clock and time zone disagree')
  return value
}

export function withCalendarTime(row, choice){
  if(choice===undefined){
    if(row.time)throw new RangeError('Confirm the time zone before import')
    return row
  }
  if(!choice||typeof choice!=='object'||row.at.length!==10||row.endAt||
     Object.keys(choice).some(k=>!['start','end','zone'].includes(k))||
     typeof choice.zone!=='string'||
     !/^[A-Za-z][A-Za-z0-9_+./-]{0,79}$/.test(choice.zone))
    throw new RangeError('Invalid calendar selection')
  const at=onDay(row.at,choice.start,choice.zone)
  let endAt=null
  if(choice.end!==undefined){
    if(row.kind!=='event')throw new RangeError('A deadline has no end')
    endAt=onDay(row.at,choice.end,choice.zone)
    if(Date.parse(endAt)<=Date.parse(at))throw new RangeError('Invalid event end')
  }else if(row.endTime)throw new RangeError('Missing event end')
  return {...row,at,endAt}
}

export function calendarFile(rows, now=new Date()){
  if(!Array.isArray(rows)||!rows.length)throw new TypeError('No events to export')
  const stamp=utc(now)
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Orbit//Mail Calendar//ZH','CALSCALE:GREGORIAN']
  const seen=new Set()
  for(const row of rows){
    const {id,kind,at,endAt,category,estimated}=row
    if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||!['event','deadline'].includes(kind)){
      throw new TypeError('Invalid event reference')
    }
    const uid=createHash('sha256').update('orbit-mail:'+id+':'+kind).digest('hex')
    if(seen.has(uid))continue
    seen.add(uid)
    const start=parse(at)
    const allDay=start.length===8
    const deadline=kind==='deadline'
    const title=category==='健康'?'健康事项':safeLabel(row.title)||'邮件事项'
    const location=category==='健康'||deadline?'':safeLabel(row.location)
    const summary=(estimated?'预计':'')+(deadline?'截止 · ':estimated?'日程 · ':'')+title
    const type=allDay?';VALUE=DATE:':':'
    lines.push('BEGIN:VEVENT','UID:'+uid,'DTSTAMP:'+stamp,'DTSTART'+type+start)
    // DTEND is exclusive. A timestamp with no known end is an instant, not a block.
    if(!deadline && endAt!=null){
      const end=parse(endAt)
      if(end.length!==start.length||end<=start)throw new RangeError('Invalid event end')
      lines.push('DTEND'+type+end)
    }else if(allDay){
      const next=utc(new Date(Date.parse(at)+86400000)).slice(0,8)
      lines.push('DTEND'+type+next)
    }
    lines.push('SUMMARY:'+text(summary))
    if(location)lines.push('LOCATION:'+text(location))
    if(deadline||allDay||!endAt)lines.push('TRANSP:TRANSPARENT')
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n')+'\r\n'
}
