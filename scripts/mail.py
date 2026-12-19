"""Private, local mail summaries. No OAuth tokens, bodies, attachments or mailbox mutations."""
import argparse
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata
from tempfile import NamedTemporaryFile
from time import monotonic, sleep
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

CN = ZoneInfo('Asia/Shanghai')
HOME = Path(__file__).resolve().parents[2] / 'data' / 'mail'
PROVIDERS = ('gmail', 'outlook')
PENDING = dict.fromkeys(PROVIDERS, 'pending')
CATEGORIES = ('求职', '财务', '学校', '生活', '健康', '设备', '积分', '其他')
TARGETS = ('', '#career', '#checks', '#ledger', '#rewards', '#assets', '#health', '#points', '#cards')
UNSAFE = re.compile(
    r'[\x00-\x1f\x7f<>@]|https?://|/(?:Users|home|private|Volumes)/|(?:\d[ -]?){9}|[A-Za-z0-9_-]{32,}'
    r'|验证码|通行证|口令|密码|token\b|passcode|password|[0-9]{5,}', re.I)
ID = re.compile('[0-9a-f]{32}')
LIMIT = 8 * 1024 * 1024


def require(value):
    if not value:
        raise ValueError('邮件摘要格式或来源不符合要求')


def clock():
    return datetime.now(CN).replace(microsecond=0)


def timestamp(value, only_day=False):
    require(isinstance(value, str))
    if only_day and re.fullmatch(r'\d{4}-\d\d-\d\d', value):
        return date.fromisoformat(value).isoformat()
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    require(dt.tzinfo and 'T' in value)
    return dt.astimezone(CN).isoformat(timespec='seconds')


def text(value, limit, required=False):
    require(isinstance(value, str) and len(value) <= limit and not UNSAFE.search(value))
    require(not required or value.strip())
    return value.strip()


def link(url, provider):
    if not url:
        return ''
    require(isinstance(url, str) and len(url) <= 1800 and re.fullmatch(r'[\x21-\x7e]+', url))
    parsed = urlsplit(url)
    require(parsed.scheme == 'https' and '\\' not in url and '@' not in url and '%40' not in url.lower())
    if provider == 'gmail':
        require(parsed.netloc == 'mail.google.com' and not parsed.query
                and re.fullmatch(r'/mail/(?:u/(?:\d+/)?)?', parsed.path)
                and re.fullmatch(r'(?:all|inbox)/[a-zA-Z0-9_-]+', parsed.fragment))
    else:
        require(parsed.netloc in ('outlook.live.com', 'outlook.office.com', 'outlook.office365.com'))
        require(not parsed.fragment and (
            (parsed.path.lower() in ('/owa/', '/owa', '/mail/') and
             re.fullmatch(r'ItemID=[\w%+/=-]+(?:&(?:exvsurl|viewmodel)=[\w.-]+)*', parsed.query, re.I))
            or (not parsed.query and re.fullmatch(r'/mail/(?:\d+/)?(?:deeplink/read|inbox/id|id)/[\w%+/=-]+', parsed.path))))
    return url


# A wall clock is useful even if the invitation does not establish a time zone.
# It is a hint for the import dialog, never a confirmed instant or an all-day event.
CLOCK_FIELDS = ('eventTime', 'eventEndTime', 'deadlineTime')
CLOCK = re.compile(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]')
CLOCK_IN_TEXT = re.compile(
    r'(?<![\d:])(?:(上午|下午|晚上|中午|凌晨)\s*)?([01]?[0-9]|2[0-3]):([0-5][0-9])'
    r'(?![\d:])(?:\s*([ap])\.?m\.?(?![a-z]))?', re.I)


CHINESE_CLOCK = re.compile(
    r'(?<![零〇一二两三四五六七八九十百\d])'
    r'([0-9]{1,2}|[一二两三四五六七八九十]|[一二]?十[一二三四五六七八九]?)'
    r'(?:点|时)(半|(?:[0-5]?[0-9]|[零〇]?[一二三四五六七八九]|[一二三四五]?十[一二三四五六七八九]?)分|整)'
)


def chinese_clock(match):
    def number(part):
        if part.isdecimal():
            return int(part)
        part = part.replace('两','二').replace('〇','零').lstrip('零')
        if not part:
            return 0
        digits = '零一二三四五六七八九'
        if '十' in part:
            a, b = part.split('十')
            return (digits.index(a) if a else 1)*10 + (digits.index(b) if b else 0)
        return digits.index(part)
    hour, minute = match.groups()
    mm = 30 if minute == '半' else 0 if minute == '整' else number(minute[:-1])
    return f'{number(hour):02}:{mm:02}'


def clock_hints(item):
    # Legacy summaries may already contain the clock. Never assign a clock
    # across multiple milestones, a multi-day span or conflicting alternatives.
    hints = {k:item[k] for k in CLOCK_FIELDS if item.get(k)}
    if hints or item.get('eventEndAt') or bool(item.get('eventAt')) == bool(item.get('deadline')):
        return hints
    at = item.get('eventAt') or item.get('deadline')
    if len(at) != 10:
        return hints
    found = set()
    for field in ('title','summary','english'):
        value = unicodedata.normalize('NFKC', item.get(field) or '')
        value = CHINESE_CLOCK.sub(chinese_clock, value)
        for marker,hour,minute,ampm in CLOCK_IN_TEXT.findall(value):
            h = int(hour)
            if ampm or marker:
                if h > 12 or (ampm and not h):
                    return {}
                if ampm.lower() == 'p' or marker in ('下午','晚上') or (marker == '中午' and h < 11):
                    h = h % 12 + 12
                elif ampm.lower() == 'a' or marker == '凌晨':
                    h %= 12
            found.add(f'{h:02}:{minute}')
    if len(found) == 1:
        hints['eventTime' if item.get('eventAt') else 'deadlineTime'] = found.pop()
    return hints


# Read the original language from the mail assistant, never from translated
# summaries. An English message alone does not locate a US time zone.
ZONE_FIELDS = ('eventZone','deadlineZone')
REGIONS = {
    'Asia/Shanghai':r'中国大陆|北京|上海|深圳|广州|杭州|成都|\b(?:beijing|shanghai|shenzhen|guangzhou)\b',
    'Asia/Hong_Kong':r'香港|\bhong kong\b',
    'Asia/Taipei':r'台湾|台北|\btai(?:wan|pei)\b',
    'Asia/Singapore':r'新加坡|\bsingapore\b',
    'Asia/Tokyo':r'东京|日本|\b(?:japan|tokyo)\b',
    'Europe/London':r'伦敦|\blondon\b',
    'America/Los_Angeles':r'洛杉矶|旧金山|加州|西雅图|\b(?:los angeles|california|seattle|san francisco|ucla)\b',
    'America/New_York':r'纽约|波士顿|\b(?:new york|boston)\b',
    'America/Chicago':r'芝加哥|\bchicago\b',
    'America/Denver':r'丹佛|\bdenver\b',
}


def guess_zone(item,kind):
    # The agent can supply a stronger, per-milestone location-based inference.
    if item.get(kind+'Zone'):
        return item[kind+'Zone']
    sender = item.get('sender','')
    venue = item.get('location','') if kind=='event' else ''
    for source in (venue,sender):
        matches = [k for k,pattern in REGIONS.items() if re.search(pattern,source,re.I)]
        if matches:
            return matches[0] if len(matches)==1 else None
    context = ' '.join([sender,venue,item.get('title',''),item.get('summary','')])
    if re.search(r'海外|国外|美国|加拿大|欧洲|澳大利亚|澳洲|英国|日本|韩国|香港|澳门|台湾|新加坡|美东|美西|太平洋|东部时间|\b(?:USA?|Canada|Australia|UK|[ECMP][DS]?T|GMT|UTC)\b',context,re.I):
        return None
    if item.get('language')=='zh' or (not item.get('language') and
        re.search('[一-龥]',sender) and re.search('飞书|腾讯会议|钉钉',context)):
        return 'Asia/Shanghai'
    return None


def local_instant(day,clock,zone):
    wall = datetime.fromisoformat(day+'T'+clock)
    tz = ZoneInfo(zone)
    # Gaps and repeated minutes both need a decision, not an arbitrary fold.
    a, b = (wall.replace(tzinfo=tz,fold=n) for n in (0,1))
    if a.utcoffset() == b.utcoffset():
        return a.isoformat(timespec='seconds')
    return None


def calendar_view(item):
    # Derive display times without changing stored facts, receipts or completion.
    result = dict(item,**clock_hints(item))
    if item.get('cancelled'):
        change = result.pop('cancelled')
        result.update(title=change['title'],summary=change['summary'],done=True,state='已完成',
                      english='',action='',eventAt=None,deadline=None,estimated=False)
        for k in ('eventTime','eventEndAt','eventEndTime','eventZone','deadlineTime','deadlineZone',
                  'location','review','completedSchedule'):
            result.pop(k,None)
        return result
    for kind,key in [('event','eventAt'),('deadline','deadline')]:
        clock = result.get(kind+'Time')
        if not clock:
            continue
        zone = guess_zone(item,kind)
        if not zone:
            continue
        day = result[key]
        start = local_instant(day,clock,zone)
        end_clock = result.get('eventEndTime') if kind=='event' else None
        end = local_instant(day,end_clock,zone) if end_clock else None
        result[kind+'Zone'] = zone
        if not start or (end_clock and not end):
            continue
        result[key] = start
        result.pop(kind+'Time')
        if end:
            result['eventEndAt'] = end
            result.pop('eventEndTime')
    return result


def message_id(source, key):
    require(source in PROVIDERS and isinstance(key, str) and 1 <= len(key) <= 1024)
    return hashlib.sha256((source + ':' + key).encode()).hexdigest()[:32]


def normalize(raw, day):
    fields = {'source','key','sender','title','summary','category','priority','state','receivedAt',
              'action','english','deadline','eventAt','eventEndAt','location','estimated','careerId','link','target'}
    require(isinstance(raw, dict) and raw.keys() <= fields.union(CLOCK_FIELDS,ZONE_FIELDS,{'language'}))
    source, key = raw['source'], raw['key']
    item = dict(id=message_id(source, key), source=source,
                receivedAt=timestamp(raw['receivedAt']), day=day, done=False,
                link=link(raw.get('link',''),source), target=raw.get('target',''),
                estimated=raw.get('estimated', False), careerId=raw.get('careerId',''))
    require(item['target'] in TARGETS and type(item['estimated']) is bool)
    require(re.fullmatch(r'(?:archive-)?[\w-]{0,40}', item['careerId']))
    for k, options in [('category',CATEGORIES), ('priority',('紧急','重要','一般')),
                       ('state',('待处理','已保留','已归档','已完成'))]:
        require(raw[k] in options)
        item[k] = raw[k]
    for k, n in [('sender',48),('title',80),('summary',200),('english',240),('action',100)]:
        item[k] = text(raw.get(k,''), n, k in ('sender','title','summary') or
                       (k == 'action' and item['state'] == '待处理'))
    for k in ('deadline','eventAt','eventEndAt'):
        item[k] = timestamp(raw[k], True) if raw.get(k) else None
    start, end = item['eventAt'], item['eventEndAt']
    if end:
        # Both timestamps are normalized to +08:00. Whole-day ends are exclusive.
        require(start and len(start) == len(end) and start < end)
    for field in CLOCK_FIELDS:
        if raw.get(field) is None:
            continue
        at = item['deadline'] if field == 'deadlineTime' else start
        require(at and len(at) == 10 and (field == 'deadlineTime' or not end))
        require(isinstance(raw[field], str) and CLOCK.fullmatch(raw[field]))
        item[field] = raw[field]
    if item.get('eventEndTime'):
        require(item.get('eventTime') and item['eventTime'] < item['eventEndTime'])
    if raw.get('language') is not None:
        require(raw['language'] in ('zh','en','other'))
        item['language'] = raw['language']
    for field in ZONE_FIELDS:
        zone = raw.get(field)
        if zone is None:
            continue
        require(item.get(field[:-4]+'Time') and isinstance(zone,str) and len(zone)<=80 and
                re.fullmatch(r'UTC|[A-Za-z_]+(?:/[A-Za-z0-9_+-]+)+',zone))
        try:
            ZoneInfo(zone)
        except ZoneInfoNotFoundError:
            raise ValueError('无效的活动时区') from None
        item[field]=zone
    place = text(raw.get('location') or '', 80) if item['category'] != '健康' else ''
    require(not place or start)
    item['location'] = place
    return item


def empty():
    return {'items':{},'runs':[],'checkpoints':{}}


def _read_digest(home):
    if not home.exists():
        return empty(), None
    require(home.resolve() == home and home.is_dir())
    path = home/'digest.json'
    if not os.path.lexists(path):
        return empty(), None
    # Read the modification time from the same open file as the rows. A
    # concurrent checkbox edit can atomically replace the pathname.
    require(stat.S_ISREG(path.lstat().st_mode))
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK),'rb') as f:
        info = os.fstat(f.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= LIMIT)
        contents=f.read(LIMIT+1)
        require(len(contents)==info.st_size)
        data=json.loads(contents.decode('utf-8'))
    require(set(data) == set(empty()))
    return data, datetime.fromtimestamp(info.st_mtime,CN).isoformat(timespec='milliseconds')


def load(home):
    return _read_digest(home)[0]


def encode_digest(db):
    return json.dumps(db,ensure_ascii=False,separators=(',',':')).encode()


@contextmanager
def edit(home):
    require(home.resolve() == home)
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(home/'.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        db = load(home)
        before = encode_digest(db)
        yield db
        contents = encode_digest(db)
        if contents == before:
            return
        require(len(contents) <= LIMIT)
        with NamedTemporaryFile(dir=home, delete=False) as out:
            temp = Path(out.name)
            out.write(contents)
            out.flush()
            os.fsync(out.fileno())
        try:
            os.replace(temp,home/'digest.json')
        finally:
            temp.unlink(missing_ok=True)
    finally:
        os.close(fd)


def schedule_details(item):
    clocks = clock_hints(item)
    for kind in ('event','deadline'):
        if kind+'Time' in clocks:
            clocks[kind+'Zone'] = guess_zone(item,kind)
    return clocks


def handoff(db, now):
    """Plan this Beijing day from a consistent snapshot, without touching an Inbox."""
    day = now.date().isoformat()
    last = next((r for r in db['runs'] if not r['initial']), None)
    prior = last if last and last['day']==day else None
    reuse = {k:'reuse' for k in PROVIDERS if prior and prior['sources'][k]=='ok'
             and db['checkpoints'].get(k, '')[:10]==day}
    due = [k for k in PROVIDERS if k not in reuse]
    after = {}
    for k in due:
        checkpoint = db['checkpoints'].get(k)
        at = datetime.fromisoformat(checkpoint) if checkpoint else now - timedelta(days=1)
        require(at.tzinfo and at <= now)
        # Both connectors use an inclusive safety window. Deduplicate on the
        # provider message ID, never on subject, sender or read/unread state.
        after[k] = int(at.timestamp()) - (120 if checkpoint else 0)
    key = json.dumps([day,last,db['checkpoints']],sort_keys=True,separators=(',',':'))
    return dict(day=day, startedAt=now.isoformat(), due=due, reuse=reuse, after=after,
                base=hashlib.sha256(key.encode()).hexdigest())


TRACKED = ('待处理', '已保留')


def match_inbox(db, payload, now):
    """Read-only ID match. A time window can never establish that an item left the Inbox."""
    require(isinstance(payload,dict) and set(payload)=={'source','base','scope','complete','keys'})
    plan = handoff(db,now)
    source, scope = payload['source'], payload['scope']
    require(source in plan['due'] and payload['base']==plan['base'])
    require(scope in ('inbox','window') and type(payload['complete']) is bool)
    keys = payload['keys']
    require(isinstance(keys,list) and len(keys)<=100000)
    ids = [message_id(source,key) for key in keys]
    seen = set(ids)
    # Duplicate IDs can indicate offset drift during pagination. Recheck the
    # listing instead of treating a skipped row as evidence of a manual move.
    require(len(seen)==len(ids))
    new = [i for i,ident in enumerate(ids) if ident not in db['items']]
    missing = None
    if scope=='inbox' and payload['complete']:
        missing = sorted(ident for ident,row in db['items'].items()
                         if row['source']==source and row['state'] in TRACKED and ident not in seen)
    return dict(source=source,checked=len(ids),unseen=new,missing=missing)


def publish(db, payload, now):
    day = now.date().isoformat()
    require(payload.keys() <= {'day','sources','items','archived','retire','startedAt','initial','base'})
    require(payload['day'] == day)
    requested = payload['sources']
    require(isinstance(requested,dict) and set(requested)==set(PROVIDERS)
            and set(requested.values()) <= {'ok','error','reuse'})
    reuse = {k:v for k,v in requested.items() if v=='reuse'}
    if 'base' in payload or reuse:
        plan = handoff(db, now)
        require(not payload.get('initial') and plan['due'] and payload.get('base')==plan['base']
                and reuse==plan['reuse'])
    sources = {k:'ok' if v=='reuse' else v for k,v in requested.items()}
    archived = payload.get('archived', 0)
    require(type(archived) is int and 0 <= archived <= 100000)
    initial = payload.get('initial', False)
    require(type(initial) is bool and (not initial or not db['runs']))
    started = timestamp(payload['startedAt'])
    require(started[:10] == day and datetime.fromisoformat(started) <= now)
    if not initial:
        require(datetime.fromisoformat(started).hour >= 7)
        if db['runs'] and not db['runs'][0]['initial']:
            require(started >= db['runs'][0].get('startedAt',''))
    require(isinstance(payload['items'],list) and len(payload['items'])<=500)
    items = [normalize(row,day) for row in payload['items']]
    require(len({i['id'] for i in items}) == len(items))
    require(all(requested[i['source']]=='ok' for i in items))
    retire = payload.get('retire', [])
    require(isinstance(retire,list) and not set(retire).intersection(i['id'] for i in items))
    for key in retire:
        prior = db['items'][key]
        require(requested[prior['source']]=='ok' and prior['state'] in TRACKED)
        del db['items'][key]
    for item in items:
        old = db['items'].get(item['id'])
        if old:
            schedule = ('deadline', 'eventAt', 'eventEndAt', 'location', 'estimated')
            changed = (any((old.get(k) or None) != (item[k] or None) for k in schedule)
                       or schedule_details(old) != schedule_details(item))
            if not changed and old['state'] == item['state']:
                item['day'] = old['day']
            if not changed and old.get('cancelled'):
                item.update(cancelled=old['cancelled'],done=True)
                db['items'][item['id']] = item
                continue
            # Completion belongs to the version the user saw. Preserve that
            # version when a new time or venue needs a separate confirmation.
            if item['state']=='待处理':
                item['done'] = old['done']
                if old.get('completedSchedule'):
                    item['completedSchedule'] = old['completedSchedule']
                if old['done'] and changed:
                    item['completedSchedule'] = {**{k:old.get(k) for k in schedule}, **schedule_details(old)}
                    item['done'] = False
                if not item['done'] and (old.get('review') or old['done'] and changed):
                    item['review'] = True
        db['items'][item['id']] = item
    status = 'ready' if 'error' not in sources.values() else 'partial' if 'ok' in sources.values() else 'failed'
    run = dict(day=day, startedAt=started, checkedAt=now.isoformat(), sources=sources, status=status,
               archived=archived, count=len(items), initial=initial)
    if reuse:
        first = db['runs'][0]
        run['reused'] = sorted(reuse)
        run['sourceTimes'] = {k:first.get('sourceTimes',{}).get(k,first['checkedAt'])
                              if k in reuse else run['checkedAt'] for k in PROVIDERS}
    if not initial:
        for source, state in requested.items():
            if state=='ok':
                require(started >= db['checkpoints'].get(source,''))
                db['checkpoints'][source] = started
    db['runs'] = [run]+db['runs'][:365]
    cutoff = (now.date()-timedelta(days=365)).isoformat()
    db['items'] = {k:v for k,v in db['items'].items() if v['day']>=cutoff or
                   (v['state']=='待处理' and not v['done'])}
    return run


def revision(item):
    # Never let a stale tab acknowledge a different schedule.
    fields = ('id','deadline','eventAt','eventEndAt','location','estimated','review')
    values = [item.get(key) for key in fields]
    hints = schedule_details(item)
    if hints:
        values.append(hints)
    if item.get('cancelled'):
        values.append(item['cancelled'])
    payload = json.dumps(values, separators=(',', ':'))
    return hashlib.sha256(payload.encode()).hexdigest()


def record_cancellation(db, ident, previous, title, summary):
    """Record an owner-confirmed cancellation of this one appointment in Orbit."""
    item=db['items'].get(ident)
    require(item and item.get('eventAt') and not item.get('deadline') and
            not item.get('cancelled') and revision(item)==previous)
    item['cancelled']=dict(title=text(title,64,True),summary=text(summary,180,True))
    item['done']=True
    item.pop('review',None)


def toggle(db, data):
    require(set(data)=={'id','done','previous','revision'} and ID.fullmatch(data['id']))
    require(type(data['done']) is bool and type(data['previous']) is bool)
    item = db['items'].get(data['id'])
    if not item or item.get('cancelled') or item['state']!='待处理' or item['done']!=data['previous'] or revision(item)!=data['revision']:
        return {'ok':False}
    item['done'] = data['done']
    if data['done']:
        item.pop('review',None)
    return {'ok':True}


def latest_check(db, now):
    today = now.date().isoformat()
    last = next((run for run in db['runs'] if not run['initial']), None)
    status = 'waiting' if not last else last['status'] if last['day']==today else 'stale'
    return dict(date=today, checkedAt=last and last['checkedAt'], status=status,
                sources=last['sources'] if last else PENDING,
                sourceTimes=last.get('sourceTimes',{}) if last else {})


def view(db, now):
    return dict(**latest_check(db,now),
                items=sorted((dict(calendar_view(i),revision=revision(i)) for i in db['items'].values()),
                             key=lambda i:i['receivedAt'],reverse=True), runs=db['runs'])


def file_view(home, now):
    db, updated = _read_digest(home)
    return dict(view(db,now), updatedAt=updated)


def wait(home, seconds, day, current=clock):
    require(0 <= seconds <= 1800)
    until = monotonic()+seconds
    while True:
        db = load(home)
        now = current()
        require(day == now.date().isoformat())
        # Waiting checks the run header only. Skip calendar inference, revisions and
        # sorting a year of messages on each three-second poll.
        data = latest_check(db,now)
        ready = data['status'] in ('ready','partial','failed')
        if ready or monotonic() >= until:
            # The brief never receives mailbox links or provider IDs.
            fields = ('category','action','title','summary','deadline','eventAt','estimated','priority','target','state')
            fields += CLOCK_FIELDS + ZONE_FIELDS + ('review','eventEndAt')
            selected = [item for item in db['items'].values()
                        if ready and not item['done'] and data['sources'][item['source']]=='ok'
                        and (item['day']==day or item['state']=='待处理') and item['state']!='已完成']
            selected.sort(key=lambda item:item['receivedAt'], reverse=True)
            rows = [{k:i[k] for k in fields if k in i} for i in map(calendar_view,selected)]
            return dict(day=day,status=data['status'] if ready else 'timeout',
                        sources=data['sources'] if ready else PENDING,items=rows)
        sleep(min(3,max(0,until-monotonic())))


def sample(now):
    db = empty()
    def at(days, hour):
        return datetime.combine(now.date()+timedelta(days=days),time(hour),CN).isoformat()
    examples = [
        ('示例招聘组','确认技术面试时段','求职','选择可参加的时段，留意原邮件的时区。','确认面试时间','#career',at(1,15),None),
        ('校园服务中心','春季课程登记','学校','请在截止前核对课程和时间安排。','核对选课信息','',at(3,10)[:10],None),
        ('示例服务中心','设备检修预约已确认','设备','预约已经确认，请提前备份资料。','按时到店','#assets',None,at(2,11)),
        ('示例银行','奖励进度更新','财务','本期奖励明细已可查看。','','#rewards',None,None),
        ('校园活动组','校友分享会','学校','通知写明 14:15 开始，未注明时区。','确认活动时区','',None,at(4,14)[:10])]
    items = [dict(source=PROVIDERS[n%2],key=str(n),sender=s,title=t,category=c,summary=b,action=a,target=h,
                  deadline=due,eventAt=event,receivedAt=at(0,max(now.hour-n,0)),priority='重要' if n else '紧急',
                  state='待处理' if a else '已归档') for n,(s,t,c,b,a,h,due,event) in enumerate(examples)]
    items[2].update(eventEndAt=at(2,12), location='示例服务中心')
    items[4].update(language='en',eventTime='14:15')
    publish(db,dict(day=now.date().isoformat(),sources=dict.fromkeys(PROVIDERS,'ok'),
                    items=items,startedAt=now.isoformat(),initial=True),now)
    db['runs'][0]['initial'] = False  # The demo depicts a completed daily check.
    return db


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=('prepare','match','validate','publish','view','status','wait','toggle'))
    parser.add_argument('--seconds',type=int,default=600)
    parser.add_argument('--day')
    args=parser.parse_args()
    now=clock()
    demo=os.environ.get('FOLIO_DEMO')=='1'
    if demo:
        require(args.command=='view')
        return view(sample(now),now)
    if args.command=='wait':
        return wait(HOME,args.seconds,args.day or now.date().isoformat())
    if args.command in ('publish','toggle'):
        payload=json.load(sys.stdin)
        with edit(HOME) as db:
            result=publish(db,payload,now) if args.command=='publish' else toggle(db,payload)
        if args.command=='publish':
            from activity import note
            state = {'ready':'ok','failed':'error','partial':'review'}[result['status']]
            note('mail','publish',state,count=result['count']+result['archived'])
        return result
    if args.command=='view':
        return file_view(HOME,now)
    db=load(HOME)
    if args.command=='prepare':
        return handoff(db,now)
    if args.command=='match':
        return match_inbox(db,json.load(sys.stdin),now)
    if args.command=='validate':
        # Dry run against a detached copy. No file lock, new directory,
        # activity entry, mailbox operation or checkpoint on this path.
        return publish(db,json.load(sys.stdin),now)
    return dict(day=now.date().isoformat(),startedAt=now.isoformat(),checkpoints=db['checkpoints'],
                last=db['runs'][:1], tracked=[{k:item[k] for k in ('id','source','link','state','done')}
                for item in db['items'].values() if item['state'] in TRACKED])


if __name__=='__main__':
    try:
        print(json.dumps(main(),ensure_ascii=False))
    except (OSError, KeyError, IndexError, TypeError, ValueError, AttributeError, OverflowError):
        sys.exit('邮件摘要未通过校验或文件不可用。请保留上一版并检查数据源和日期。')
