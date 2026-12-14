"""Read the application tracker on demand. No resume files or raw notes cross the API."""
import csv
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

LOCAL = Path(__file__).resolve().parents[2] / 'Folio' / 'applications'
CN = timezone(timedelta(hours=8))
PHASES = (('screen', '初筛'), ('assessment', '笔试测评'), ('interview', '面试'), ('offer', 'Offer'))
CLOSED = ('已拒绝', '其他结束', '已获 Offer')
SUBMITTED = re.compile(r'^(?:已投递|已提交|已邮件提交简历|已拒绝|已结束|已撤销|已录用|已获聘|已收到.*(?:邀请|offer)|(?:初筛|AI面试|面试|笔试|测评|OA)(?:已完成|邀请|中|通过|已通过)|offer\b)', re.I)
QUEUES = [('本人报告', '回执待核'), ('待投递', '待投递'), ('待登录', '待登录'),
          ('待本人|待补资料|已核查待补|等完善', '待本人处理'), ('暂缓|候补|备选', '暂缓')]


def get_table(file, archive=False):
    with file.open(encoding='utf-8-sig', newline='') as stream:
        rows = csv.DictReader(stream)
        if not {'编号', '公司', '岗位', '状态', '求职类别', '提交时间/证据'} <= set(rows.fieldnames or ()):
            raise ValueError('Unexpected tracker schema')
        seen = set()
        for row in rows:
            key = ('archive-' if archive else '') + row['编号'].strip()
            if not re.fullmatch(r'(?:archive-)?\d+', key) or key in seen or not row.get('状态'):
                raise ValueError('Check record identifiers and status')
            seen.add(key)
            yield key, row


def track(category, place):
    if re.search('暑期|summer', category, re.I):
        kind = '暑期实习'
    elif re.search('实习|intern', category, re.I):
        kind = '其他实习'
    elif re.search('全职|full.time|new.grad', category, re.I):
        kind = '全职'
    else:
        kind = '未明确'
    if re.search('中国|国内', category):
        area = '中国'
    elif '美国' in category or re.search(r'\b(?:US|USA|CA|NYC|SF|Palo Alto|San (?:Francisco|Jose|Mateo|Carlos)|Sunnyvale|Seattle)\b', place, re.I):
        area = '美国'
    else:
        area = '其他 / 待核'
    return kind, area


def first_day(note):
    for raw in re.findall(r'\d{4}-\d\d-\d\d', note):
        try:
            return date.fromisoformat(raw).isoformat()
        except ValueError:
            pass
    return ''


def stage_data(status, evidence):
    result = {}
    for field, name in PHASES:
        val = evidence.get(field)
        if val in ('invited', 'recorded', 'done', 'received', 'accepted'):
            result[field] = val
    if re.search('已录用|已获聘|已收到.*offer|^offer', status, re.I):
        result.setdefault('offer', 'received')
    for key, pattern in [('assessment', '笔试|测评|OA'), ('interview', '面试'), ('screen', '初筛')]:
        hit = re.match(r'^(?:已收到|AI|人才|在线)*(?:'+pattern+r')(已完成|已通过|通过|邀请|中)', status, re.I)
        if hit:
            token = hit[1]
            result.setdefault(key, 'invited' if token == '邀请' else 'recorded' if token == '中' else 'done')
    return result


def project(key, row, ev):
    company = row['公司'].strip()
    status = re.sub(r'\s+', '', row['状态'])
    applied = bool(SUBMITTED.match(status) or ev.get('applied') is True)
    queue = '' if applied else next((q for test, q in QUEUES if re.match(test, status)), '待核实')
    marks = stage_data(status, ev) if applied else {}
    stage = next((label for field, label in reversed(PHASES) if field in marks), '尚无后续')
    if not applied:
        outcome = queue
    elif status.startswith('已拒绝'):
        outcome = '已拒绝'
    elif status.startswith(('已结束', '已撤销')) or '本人放弃' in status or ev.get('outcome') == '其他结束':
        outcome = '其他结束'
    elif 'offer' in marks:
        outcome = '已获 Offer'
    else:
        outcome = '进展中' if marks else '等待反馈'
    place = row.get('地点') or ''
    kind, region = track(row['求职类别'], place)
    day = first_day(row['提交时间/证据']) if applied else ''
    # Only an explicit task deadline can be timed. A posting date is not an exam deadline.
    deadline = ev.get('deadline') or ''
    event = ev.get('event', '').split('（')[0]
    estimated = '推算' in ev.get('event', '') or ev.get('estimated') is True
    pending = 'invited' in marks.values() and outcome not in CLOSED
    raw = row.get('通知截止日期') or ''
    if pending and not deadline and re.match('^已收到.*(?:测评|笔试|OA|面试)邀请', status, re.I):
        stamp = re.match(r'(\d{4}-\d\d-\d\d) (\d\d:\d\d)', raw)
        if stamp and '北京时间' in raw:
            deadline = stamp[1]+'T'+stamp[2]+':00+08:00'
            event = '面试截止' if marks.get('interview') == 'invited' else '测评截止'
            estimated = any(x in raw for x in ('推算', '未标时区', '约', '邀请发件时间'))
    if not pending or (deadline and not datetime.fromisoformat(deadline).tzinfo):
        deadline = ''
    return dict(id=key, company=company, employer=company.casefold(),
                role=row['岗位'], place=place, type=kind, region=region, applied=applied, queue=queue,
                date=day, stage=stage if applied else '', outcome=outcome, **marks,
                summary=ev.get('summary', ''), deadline=deadline, estimated=estimated, event=event,
                expired=pending and '已过期' in status, attempts=[dict(id=key, date=day)] if applied else [])


def read_local(folder):
    cfg = json.loads((folder/'config.json').read_text())
    path = Path(cfg['source'])
    if not path.is_absolute() or path.suffix.lower() != '.csv':
        raise ValueError('Expected an absolute CSV path')
    # Find the reviewed archive beside the actual tracker, even when a workspace
    # exposes only a link to the CSV. Resolve on every refresh after atomic writes.
    path = path.resolve(strict=True)
    if not path.is_file() or path.suffix.lower() != '.csv':
        raise ValueError('Expected a regular CSV file')
    if 'expectedSource' in cfg and path != Path(cfg['expectedSource']).resolve(strict=True):
        raise ValueError('Tracker link no longer points to the shared file')
    evidence = folder/'evidence.json'
    notes = json.loads(evidence.read_text()) if evidence.exists() else {}
    files = [path]
    archive = path.parent/'归档'/'历史岗位筛查.csv'
    if archive.is_file():
        files.append(archive)
    items, repeats, matched = {}, {}, set()
    for file in files:
        for key, row in get_table(file, file == archive):
            ev = notes.get(key, {})
            if ev and ev.get('match') == row['公司'] and ev.get('status') == row['状态']:
                matched.add(key)
            else:
                ev = {}
            if file == archive and not ev.get('applied'):
                continue
            items[key] = project(key, row, ev)
            name = items[key]['company']
            items[key]['employer'] = cfg.get('employers', {}).get(name, name).casefold()
            if ev.get('sameAs'):
                repeats[key] = ev['sameAs']
    for duplicate, primary in repeats.items():
        first, later = items.get(primary), items[duplicate]
        if first and first['applied'] and later['applied'] and first['employer'] == later['employer']:
            first['attempts'].extend(later['attempts'])
            first['summary'] = ' '.join(filter(None, [first['summary'], later['summary']]))
            del items[duplicate]
    threads = [x for x in cfg.get('threads', []) if re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', x)]
    return dict(records=list(items.values()), threads=threads, stale=len(notes.keys()-matched),
                updated=datetime.fromtimestamp(max(f.stat().st_mtime for f in files), CN).isoformat())


def demo(now):
    rows = []
    for i in range(50):
        sample = {}
        if i < 3:
            sample = dict(assessment='invited', event='测评截止', deadline=(now+timedelta(days=i+1)).isoformat())
        elif i < 9:
            sample = dict(assessment='done')
        elif i < 12:
            sample = dict(interview='done')
        elif i < 15:
            sample = dict(screen='recorded')
        row = {'公司': '示例企业 '+str(i%18+1), '岗位': ('软件工程师', '产品设计师', '数据分析师')[i%3],
               '地点': ('北京', 'Seattle')[i%2], '求职类别': ('中国', '美国')[i%2]+('全职' if i%3 else '暑期实习'),
               '状态': '待投递' if i>=44 else '已拒绝' if 13<=i<20 else '已提交',
               '提交时间/证据': (now-timedelta(days=i)).date().isoformat()}
        rows.append(project(str(i+1), row, sample))
    return dict(records=rows, threads=[], stale=0, updated=now.date().isoformat())


def snapshot(data, now, summary=False):
    records = data['records']
    applied = [r for r in records if r['applied']]
    due = []
    for row in applied:
        row['urgent'] = False
        if row['deadline']:
            row['expired'] = datetime.fromisoformat(row['deadline']) <= now
            row['urgent'] = not row['expired']
            if row['urgent']:
                due.append({field: row[field] for field in ('id', 'company', 'event', 'deadline', 'estimated')})
    due.sort(key=lambda e: datetime.fromisoformat(e['deadline']))
    result = dict(available=True, applied=len(applied), submissions=sum(len(r['attempts']) for r in applied),
                  companies=len({r['employer'] for r in applied}), upcoming=due,
                  overdue=sum(r['expired'] for r in applied), stale=data['stale'],
                  **{k: sum(k in r for r in applied) for k, _ in PHASES})
    if not summary:
        result.update(data)
    return result


if __name__ == '__main__':
    clock = datetime.now(CN)
    try:
        data = demo(clock) if os.getenv('FOLIO_DEMO') == '1' else read_local(LOCAL)
        output = snapshot(data, clock, '--summary' in sys.argv)
    except (OSError, csv.Error, ValueError, KeyError, AttributeError, TypeError):
        output = {'available': False}
    print(json.dumps(output, ensure_ascii=False))
