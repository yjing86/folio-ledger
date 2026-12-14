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
from tempfile import NamedTemporaryFile
from time import monotonic, sleep
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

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


def normalize(raw, day):
    fields = {'source','key','sender','title','summary','category','priority','state','receivedAt',
              'action','english','deadline','eventAt','eventEndAt','location','estimated','careerId','link','target'}
    require(isinstance(raw, dict) and raw.keys() <= fields)
    source, key = raw['source'], raw['key']
    require(source in PROVIDERS and isinstance(key, str) and 1 <= len(key) <= 1024)
    item = dict(id=hashlib.sha256((source + ':' + key).encode()).hexdigest()[:32], source=source,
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
    place = text(raw.get('location') or '', 80) if item['category'] != '健康' else ''
    require(not place or start)
    item['location'] = place
    return item


def empty():
    return {'items':{},'runs':[],'checkpoints':{}}


def load(home):
    if not home.exists():
        return empty()
    require(home.resolve() == home and home.is_dir())
    path = home/'digest.json'
    if not os.path.lexists(path):
        return empty()
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size <= LIMIT)
    data = json.loads(path.read_text(encoding='utf-8'))
    require(set(data) == set(empty()))
    return data


@contextmanager
def edit(home):
    require(home.resolve() == home)
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(home/'.lock', os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        db = load(home)
        yield db
        contents = json.dumps(db, ensure_ascii=False, separators=(',',':')).encode()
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


def publish(db, payload, now):
    day = now.date().isoformat()
    require(payload.keys() <= {'day','sources','items','archived','retire','startedAt','initial'})
    require(payload['day'] == day)
    sources = payload['sources']
    require(set(sources)==set(PROVIDERS) and set(sources.values()) <= {'ok','error'})
    archived = payload.get('archived', 0)
    require(type(archived) is int and 0 <= archived <= 100000)
    initial = payload.get('initial', False)
    require(type(initial) is bool and (not initial or not db['runs']))
    started = timestamp(payload['startedAt'])
    require(started[:10] == day and datetime.fromisoformat(started) <= now)
    if not initial:
        require(datetime.fromisoformat(started).hour >= 8)
        if db['runs'] and not db['runs'][0]['initial']:
            require(started >= db['runs'][0].get('startedAt',''))
    require(isinstance(payload['items'],list) and len(payload['items'])<=500)
    items = [normalize(row,day) for row in payload['items']]
    require(len({i['id'] for i in items}) == len(items))
    require(all(sources[i['source']]=='ok' for i in items))
    retire = payload.get('retire', [])
    require(isinstance(retire,list) and not set(retire).intersection(i['id'] for i in items))
    for key in retire:
        prior = db['items'][key]
        require(sources[prior['source']]=='ok')
        del db['items'][key]
    for item in items:
        old = db['items'].get(item['id'])
        if old:
            schedule = ('deadline', 'eventAt', 'eventEndAt', 'location', 'estimated')
            changed = any((old.get(k) or None) != (item[k] or None) for k in schedule)
            if not changed and old['state'] == item['state']:
                item['day'] = old['day']
            # Completion belongs to the version the user saw. Preserve that
            # version when a new time or venue needs a separate confirmation.
            if item['state']=='待处理':
                item['done'] = old['done']
                if old.get('completedSchedule'):
                    item['completedSchedule'] = old['completedSchedule']
                if old['done'] and changed:
                    item['completedSchedule'] = {k:old.get(k) for k in schedule}
                    item['done'] = False
                if not item['done'] and (old.get('review') or old['done'] and changed):
                    item['review'] = True
        db['items'][item['id']] = item
    status = 'ready' if 'error' not in sources.values() else 'partial' if 'ok' in sources.values() else 'failed'
    run = dict(day=day, startedAt=started, checkedAt=now.isoformat(), sources=sources, status=status,
               archived=archived, count=len(items), initial=initial)
    if not initial:
        for source, state in sources.items():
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
    payload = json.dumps([item.get(key) for key in fields], separators=(',', ':'))
    return hashlib.sha256(payload.encode()).hexdigest()


def toggle(db, data):
    require(set(data)=={'id','done','previous','revision'} and ID.fullmatch(data['id']))
    require(type(data['done']) is bool and type(data['previous']) is bool)
    item = db['items'].get(data['id'])
    if not item or item['state']!='待处理' or item['done']!=data['previous'] or revision(item)!=data['revision']:
        return {'ok':False}
    item['done'] = data['done']
    if data['done']:
        item.pop('review',None)
    return {'ok':True}


def view(db, now):
    today = now.date().isoformat()
    last = next((run for run in db['runs'] if not run['initial']), None)
    status = 'waiting' if not last else last['status'] if last['day']==today else 'stale'
    return dict(date=today, checkedAt=last and last['checkedAt'], status=status,
                sources=last['sources'] if last else PENDING,
                items=sorted((dict(i,revision=revision(i)) for i in db['items'].values()),
                             key=lambda i:i['receivedAt'],reverse=True), runs=db['runs'])


def wait(home, seconds, day, current=clock):
    require(0 <= seconds <= 1800)
    until = monotonic()+seconds
    while True:
        db = load(home)
        now = current()
        require(day == now.date().isoformat())
        data = view(db,now)
        ready = data['status'] in ('ready','partial','failed')
        if ready or monotonic() >= until:
            # The brief never receives mailbox links or provider IDs.
            fields = ('category','action','title','summary','deadline','eventAt','estimated','priority','target','state')
            rows = [dict({k:i[k] for k in fields}, **({'review':True} if i.get('review') else {}))
                    for i in data['items']
                    if ready and not i['done'] and data['sources'][i['source']]=='ok'
                    and (i['day']==day or i['state']=='待处理') and i['state']!='已完成']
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
        ('示例银行','奖励进度更新','财务','本期奖励明细已可查看。','','#rewards',None,None)]
    items = [dict(source=PROVIDERS[n%2],key=str(n),sender=s,title=t,category=c,summary=b,action=a,target=h,
                  deadline=due,eventAt=event,receivedAt=at(0,max(now.hour-n,0)),priority='重要' if n else '紧急',
                  state='待处理' if a else '已归档') for n,(s,t,c,b,a,h,due,event) in enumerate(examples)]
    items[2].update(eventEndAt=at(2,12), location='示例服务中心')
    publish(db,dict(day=now.date().isoformat(),sources=dict.fromkeys(PROVIDERS,'ok'),
                    items=items,startedAt=now.isoformat(),initial=True),now)
    db['runs'][0]['initial'] = False  # The demo depicts a completed daily check.
    return db


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=('publish','view','status','wait','toggle'))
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
            return publish(db,payload,now) if args.command=='publish' else toggle(db,payload)
    db=load(HOME)
    if args.command=='view':
        return view(db,now)
    return dict(day=now.date().isoformat(),startedAt=now.isoformat(),checkpoints=db['checkpoints'],
                last=db['runs'][:1], tracked=[{k:item[k] for k in ('id','source','link','state','done')}
                for item in db['items'].values() if item['state'] in ('待处理','已保留')])


if __name__=='__main__':
    try:
        print(json.dumps(main(),ensure_ascii=False))
    except (OSError, KeyError, IndexError, TypeError, ValueError, AttributeError, OverflowError):
        sys.exit('邮件摘要未通过校验或文件不可用。请保留上一版并检查数据源和日期。')
