"""Read the application tracker on demand. No resume files or raw notes cross the API."""
import csv
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from folio import WORKSPACE

LOCAL = WORKSPACE / 'applications'
CN = timezone(timedelta(hours=8))
PHASES = (('screen', '初筛'), ('assessment', '笔试测评'), ('interview', '面试'), ('offer', 'Offer'))
CLOSED = ('已拒绝', '其他结束', '已获 Offer')
SUBMITTED = re.compile(r'^(?:已投递|已提交|已邮件提交简历|已拒绝|已结束|已撤销|已录用|已获聘|已收到.*(?:邀请|offer)|offer\b)', re.I)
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
    if re.match(r'已录用|已获聘|已收到.*offer|offer\b', status, re.I):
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
    # Recognize the same explicit phase phrases in both the funnel and detail view.
    # Stale evidence must never turn an unconfirmed job into a submission.
    phases = stage_data(status, {})
    applied = bool(SUBMITTED.match(status) or phases or ev.get('applied') is True)
    queue = '' if applied else next((q for test, q in QUEUES if re.match(test, status)), '待核实')
    marks = (stage_data(status, ev) if ev else phases) if applied else {}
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
    expired = pending and '已过期' in status
    if not pending or expired:
        deadline = ''
    invalid = False
    if deadline:
        try:
            invalid = datetime.fromisoformat(deadline).tzinfo is None
        except (TypeError, ValueError):
            invalid = True
        if invalid:
            deadline = ''
    return dict(id=key, company=company, employer=company.casefold(),
                role=row['岗位'], place=place, type=kind, region=region, applied=applied, queue=queue,
                date=day, stage=stage if applied else '', outcome=outcome, **marks,
                summary=ev.get('summary', ''), invalidTime=invalid, deadline=deadline, estimated=estimated, event=event,
                expired=expired, attempts=[dict(id=key, date=day)] if applied else [])


def merge_attempts(first, repeats):
    """Keep the original role identity and reconcile progress for each stage."""
    rows = [first, *repeats]
    merged = dict(first, attempts=[a for r in rows for a in r['attempts']],
                  summary=' '.join(dict.fromkeys(r['summary'] for r in rows if r['summary'])))

    # A canonical identifier need not be the earliest dated submission.
    # Never move a job into a later weekly bar because it was submitted again.
    merged['date'] = min((r['date'] for r in rows if r['date']), default='')
    merged['invalidTime'] = False

    # An archive can supply missing history but must not override the live tracker.
    # Submission dates are only day-precise. Prefer explicit closure on ties.
    def recency(r):
        return (not r['id'].startswith('archive-'), r['date'])

    current = max(rows, key=lambda r: (recency(r), r['outcome'] in CLOSED))
    # A later reapplication can start a new process. Old invitations still
    # count as historical milestones but must not reopen closed reminders.
    closed = max((recency(r) for r in rows if r['outcome'] in CLOSED), default=())
    merged['outcome'] = current['outcome']
    events = {}
    expired = False
    for field, label in PHASES:
        candidates = [r for r in rows if field in r]
        if not candidates:
            continue
        # Completion supersedes an invitation. Prefer known times to estimates.
        def rank(r):
            return (recency(r), r[field] != 'invited', r['expired'], bool(r['deadline']), not r['estimated'])

        owner = max(candidates, key=rank)
        merged[field], merged['stage'] = owner[field], label
        if recency(owner) <= closed:
            continue
        merged['outcome'] = '进展中'
        if owner[field] != 'invited':
            continue
        expired |= owner['expired']
        merged['invalidTime'] |= owner['invalidTime']
        if not owner['deadline']:
            continue
        # Same-day evidence cannot identify a reschedule. Keep each distinct
        # instant for review, collapsing equivalent timestamps across offsets.
        slots = {}
        for r in sorted(candidates, key=lambda r: r['id']):
            if rank(r) == rank(owner):
                slots.setdefault(datetime.fromisoformat(r['deadline']), r)
        for instant, r in slots.items():
            key = (instant, r['event'])
            event = events.setdefault(key, dict(deadline=r['deadline'], event=r['event'],
                                                estimated=r['estimated'], needsReview=False))
            if len(slots) > 1:
                event.update(needsReview=True, attemptId=r['id'])
    merged['deadlines'] = [events[k] for k in sorted(events)]
    merged.update(deadline='', event='', estimated=False, expired=expired)
    if merged['deadlines']:
        merged.update({k: merged['deadlines'][0][k] for k in ('deadline', 'event', 'estimated')})
    return merged


def read_local(folder, *, confirmed_only=False):
    def fingerprint(file):
        try:
            stat = file.stat()
            return stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns
        except FileNotFoundError:
            return None
    config = folder/'config.json'
    evidence = folder/'evidence.json'
    versions = {file:fingerprint(file) for file in (config,evidence)}
    cfg = json.loads(config.read_text())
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
    notes = json.loads(evidence.read_text()) if evidence.exists() else {}
    files = [path]
    archive = path.parent/'归档'/'历史岗位筛查.csv'
    versions.update({file:fingerprint(file) for file in (path,archive)})
    if archive.is_file():
        files.append(archive)
    items, repeats, matched = {}, {}, set()
    confirmations = []
    for file in files:
        for key, row in get_table(file, file == archive):
            ev = notes.get(key, {})
            if (ev and ev.get('match') == row['公司'] and ev.get('status') == row['状态']
                    and ('role' not in ev or ev['role'] == row['岗位'])):
                matched.add(key)
            else:
                ev = {}
            if confirmed_only:
                # Never send unreviewed notes, links, deadlines or application materials back.
                day = ev.get('confirmedOn')
                done = [field for field, _ in PHASES if ev.get(field) == 'done']
                if done and ev.get('role') and day and first_day(day) == day:
                    confirmations.append(dict(id=key, company=row['公司'], role=row['岗位'],
                                              confirmedOn=day, completed=done))
                continue
            if file == archive and not ev.get('applied'):
                continue
            items[key] = project(key, row, ev)
            name = items[key]['company']
            items[key]['employer'] = cfg.get('employers', {}).get(name, name).casefold()
            if ev.get('sameAs'):
                repeats[key] = ev['sameAs']
    if any(fingerprint(file) != previous for file, previous in versions.items()):
        raise ValueError('The application tracker changed during this read')
    updated = datetime.fromtimestamp(max(v[3] for v in versions.values() if v) / 1e9, CN).isoformat()
    if confirmed_only:
        return dict(available=True, confirmed=confirmations, stale=len(notes.keys()-matched), updated=updated)
    groups = {}
    for duplicate in repeats:
        # Resolve chains before removing any row. Ignore cycles, missing links
        # and cross-employer references rather than hiding an application.
        key, seen = duplicate, set()
        while key in repeats and key not in seen:
            seen.add(key)
            key = repeats[key]
            if (key not in items or not items[key]['applied']
                    or items[key]['employer'] != items[duplicate]['employer']):
                break
        else:
            if key not in seen and items[duplicate]['applied']:
                groups.setdefault(key, []).append(duplicate)
    for key, duplicates in groups.items():
        items[key] = merge_attempts(items[key], [items.pop(k) for k in duplicates])
    threads = [x for x in cfg.get('threads', []) if re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', x)]
    return dict(records=list(items.values()), threads=threads, stale=len(notes.keys()-matched),
                updated=updated)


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
        events = row.get('deadlines') or ([row] if row['deadline'] else [])
        if events:
            upcoming = [e for e in events if datetime.fromisoformat(e['deadline']) > now]
            row['urgent'] = bool(upcoming)
            row['expired'] = not upcoming
            # Existing role cards show the nearest open event, or the last
            # expired one. The agenda retains every distinct upcoming event.
            if 'deadlines' in row:
                next_event = upcoming[0] if upcoming else events[-1]
                row.update({k: next_event[k] for k in ('deadline', 'event', 'estimated')})
            for event in upcoming:
                entry = dict(id=row['id'], company=row['company'], event=event['event'],
                             deadline=event['deadline'], estimated=event['estimated'])
                if len(row['attempts']) > 1:
                    entry['attemptIds'] = [a['id'] for a in row['attempts']]
                if event.get('needsReview'):
                    entry['needsReview'] = True
                due.append(entry)
    due.sort(key=lambda e: datetime.fromisoformat(e['deadline']))
    result = dict(available=True, applied=len(applied), submissions=sum(len(r['attempts']) for r in applied),
                  companies=len({r['employer'] for r in applied}), upcoming=due,
                  recent=sum((now.date()-timedelta(days=6)).isoformat()<=r.get('date','')<=now.date().isoformat() for r in applied),
                  waiting=sum(r['outcome']=='等待反馈' for r in applied),
                  progressing=sum(r['outcome']=='进展中' for r in applied),
                  offers=sum(r['outcome']=='已获 Offer' for r in applied),
                  overdue=sum(r['expired'] for r in applied), stale=data['stale'],
                  **{k: sum(k in r for r in applied) for k, _ in PHASES})
    if not summary:
        result.update(data)
    elif data.get('updated'):
        result['updated'] = data['updated']
    return result


if __name__ == '__main__':
    clock = datetime.now(CN)
    try:
        example = os.getenv('FOLIO_DEMO') == '1'
        if '--confirmed' in sys.argv:
            output = dict(available=True, confirmed=[], stale=0) if example else read_local(LOCAL, confirmed_only=True)
        else:
            data = demo(clock) if example else read_local(LOCAL)
            output = snapshot(data, clock, '--summary' in sys.argv)
    except (OSError, csv.Error, ValueError, KeyError, AttributeError, TypeError):
        output = {'available': False}
    print(json.dumps(output, ensure_ascii=False))
