"""Local audit journal. Closed vocabularies only, no free text or source records."""
from contextlib import closing
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import json
import os
import re
import sqlite3
import sys
import uuid


HOME = Path(__file__).resolve().parents[2] / 'data/workspace'
ACTIONS = {
    'drive': 'receive publish verify archive recover audit',
    'requests': 'receive verify apply review resolve',
    'ledger': 'save add import adjust archive rates restore',
    'devices': 'save add adjust restore',
    'wallet': 'plan points checks waiver restore',
    'browser': 'save restore exchange',
    'health': 'add edit remove meals upload attach resolve queue accept',
    'reminders': 'add complete refresh',
    'mail': 'check publish calendar export',
    'career': 'review',
    'today': 'preferences publish',
}
SOURCES = {'web', 'mac', 'phone', 'drive', 'apple'}
STATES = {'start', 'ok', 'blocked', 'error', 'conflict', 'review', 'skipped'}
FIELDS = ('time', 'source', 'area', 'action', 'state', 'trace', 'ref', 'count')
EMPTY = '0' * 64


def validate(data):
    if (not isinstance(data, dict) or not set(data) <= set(FIELDS)
            or data['area'] not in ACTIONS or data['action'] not in ACTIONS[data['area']].split()
            or data['state'] not in STATES or data['source'] not in SOURCES
            or not re.fullmatch(r'(?:[a-f0-9]{12,64}|ORB-[a-f0-9]{16,32})', data['trace'])
            or not re.fullmatch(r'(?:[a-f0-9]{12,64}|ORB-[a-f0-9]{16,32})?', data['ref'])
            or type(data['count']) is not int or not 0 <= data['count'] <= 10**9
            or datetime.fromisoformat(data['time']).tzinfo is None):
        raise ValueError('Invalid activity metadata')


def fingerprint(seq, previous, payload):
    return sha256(f'{seq}|{previous}|{payload}'.encode()).hexdigest()


def enabled(home):
    return (os.environ.get('FOLIO_DEMO') != '1' and home.is_dir()
            and home.is_absolute() and home.resolve() == home)


def connect(home, read=False):
    file = home/'activity.sqlite3'
    for ext in ('', '-journal', '-wal', '-shm'):
        p = file.with_name(file.name+ext)
        if p.is_symlink() or (p.exists() and (not p.is_file() or p.stat().st_nlink != 1)):
            raise ValueError('Unsafe journal file')
    if not read and not file.exists():
        try:
            os.close(os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600))
        except FileExistsError:
            pass
    db = sqlite3.connect(file.as_uri()+('?mode=ro' if read else '?mode=rw'), uri=True, timeout=8)
    db.execute('PRAGMA trusted_schema=OFF')
    if not read:
        db.execute('PRAGMA synchronous=FULL')
        db.execute('CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, value TEXT NOT NULL, '
                   'previous TEXT NOT NULL, digest TEXT NOT NULL UNIQUE)')
    return db


def append(area, action, state='ok', *, source='mac', trace=None, ref='', count=1, home=HOME):
    if not enabled(home):
        return None
    item = dict(area=area, action=action, state=state, source=source, trace=trace or uuid.uuid4().hex,
                count=count, ref=ref, time=datetime.now(timezone.utc).isoformat(timespec='milliseconds'))
    validate(item)
    value = json.dumps(item, sort_keys=True, separators=(',', ':'))
    with closing(connect(home)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        tail = db.execute('SELECT seq, value, previous, digest FROM events ORDER BY seq DESC LIMIT 1').fetchone()
        if tail and fingerprint(tail[0], tail[2], tail[1]) != tail[3]:
            raise ValueError('The last log entry is damaged')
        seq, previous = (tail[0]+1, tail[3]) if tail else (1, EMPTY)
        digest = fingerprint(seq, previous, value)
        db.execute('INSERT INTO events VALUES (?, ?, ?, ?)', (seq, value, previous, digest))
        if db.execute('SELECT digest FROM events WHERE seq=?', (seq,)).fetchone()[0] != digest:
            raise ValueError('Write verification failed')
    return {'seq': seq, 'trace': item['trace']}


def note(*args, **kwargs):
    """A failed log must not turn a saved business change into a retry."""
    try:
        return append(*args, **kwargs)
    except (OSError, ValueError, sqlite3.Error, TypeError, KeyError):
        print('本机操作日志未能保存，请先核实原记录。', file=sys.stderr)
        return None


def history(*, home=HOME, before=0, area='', issues=False, trace='', limit=60):
    if (type(before) is not int or not 0 <= before < 2**53 or type(limit) is not int or not 1 <= limit <= 100
            or area and area not in ACTIONS or not re.fullmatch(r'(?:ORB-)?[a-f0-9]{0,64}', trace)):
        raise ValueError('Invalid log filter')
    result = dict(ok=True, total=0, items=[], more=False)
    if not enabled(home) or not (home/'activity.sqlite3').exists():
        return result
    with closing(connect(home, True)) as db, db:
        next_digest = None
        following = 0
        for seq, value, previous, digest in db.execute('SELECT seq, value, previous, digest FROM events ORDER BY seq DESC'):
            if (following and seq+1 != following or next_digest and next_digest != digest
                    or fingerprint(seq, previous, value) != digest):
                raise ValueError('Journal integrity check failed')
            next_digest, following = previous, seq
            item = json.loads(value)
            validate(item)
            result['total'] += 1
            if before and seq >= before or area and area != item['area']:
                continue
            if issues and item['state'] not in ('error', 'blocked', 'review', 'conflict'):
                continue
            if trace and not any(trace in item[k] for k in ('ref', 'trace')):
                continue
            if len(result['items']) == limit:
                result['more'] = True
                continue
            result['items'].append(dict(item, seq=seq))
        if following and (following != 1 or next_digest != EMPTY):
            raise ValueError('Incomplete journal')
    return result


if __name__ == '__main__':
    try:
        payload = json.loads(sys.stdin.read(4096))
        if sys.argv[1:] == ['list']:
            if not set(payload) <= {'before', 'area', 'trace', 'issues'}:
                raise ValueError()
            out = history(**payload)
        elif sys.argv[1:] == ['note']:
            if not set(payload) <= set(FIELDS)-{'time'}:
                raise ValueError()
            out = append(**payload)
        else:
            raise ValueError()
        print(json.dumps(out, separators=(',', ':')))
    except (OSError, sqlite3.Error, TypeError, ValueError, KeyError, IndexError):
        print('{"ok":false}')
        sys.exit(1)
