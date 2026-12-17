"""Read the iCloud inbox without modifying it. Archive each source with its transaction or note."""
from datetime import date, datetime
from decimal import Decimal
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from folio.config import DATA, DEMO, ZONE
from folio.ledger import apply_purpose
from folio import exchange_rates, ledger

base = Path(__file__).resolve().parent
folder = DATA / '日常记账' / '流水'


def _inboxes(project, home):
    """Enable extra desktop inboxes only in known layouts."""
    shortcuts = home / 'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/记账待导入'
    if project.parent in ((home / 'Desktop' / name).resolve() for name in ('Orbit', 'Finance')):
        return project.parent / '记账待导入', shortcuts
    return shortcuts, None


def _inbox_roots(primary, legacy, home):
    yield primary
    # A phone with stale shortcut settings may still deliver to the old inbox.
    # Never create that folder or scan other personal Finance files.
    if primary == (home / 'Desktop/Orbit').resolve() / '记账待导入':
        yield home / 'Desktop/Finance/记账待导入'
    yield legacy


inbox, legacy_inbox = _inboxes(base.parent, Path.home()) if not DEMO else (None, None)
IMAGES = {'.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'}
TEXT = {'.txt', '.md'}
DIGEST = re.compile('[0-9a-f]{64}')
BATCH = re.compile(r'(folio-\d{8}-\d{6,9}-\d+|\d{4}-\d{2}-\d{2}_\d{6,9}_\d+)(?:[-_]\d+)?', re.I)
DAY = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}')
SCAN_ID = re.compile(r'scan-([0-9a-f]{64})-([0-9]+)')
DATALESS = getattr(stat, 'SF_DATALESS', 0x40000000)
FIELDS = set('日期 商户 金额 币种 类型 分类 渠道 状态 备注'.split())


def _private_only():
    if DEMO:
        raise ValueError('演示模式不导入私人收件箱')


def _records():
    """Legacy records use the filename as a single source hash. New records list all sources."""
    for path in sorted(folder.glob('*.json')):
        data = json.loads(path.read_text(encoding='utf-8'))
        if isinstance(data, list):
            data = dict(sources=[dict(digest=path.stem, kind='image', batch='')], rows=data)
        yield path.stem, data


def entries():
    for _, data in _records():
        yield from data['rows']


def _processed():
    seen = {s['digest'] for _, data in _records() for s in data['sources']}
    # A note owns its sources, but never appears in entries(), lookup() or financial totals.
    for path in (folder.parent / '财务事项').glob('*.json'):
        data = json.loads(path.read_text(encoding='utf-8'))
        seen.update(s['digest'] for s in data['sources'])
    return seen


def lookup(selector, currency=None, amount=None):
    """Find IDs by source hash, batch, transaction ID, or date, currency and amount. Omit transaction details."""
    _private_only()
    if currency is not None:
        if (not DAY.fullmatch(selector) or not re.fullmatch('[A-Z]{3}', currency)
                or not re.fullmatch(r'[0-9]{1,12}(\.[0-9]{1,2})?', amount)):
            raise ValueError('精确查询须提供交易日期、币种、金额')
        amount = format(Decimal(amount), '.2f')
    elif not (SCAN_ID.fullmatch(selector) or BATCH.fullmatch(selector)
              or re.fullmatch('[0-9a-f]{10,64}', selector)):
        raise ValueError('请提供完整流水 ID、批次号、至少 10 位来源摘要，或交易日期、币种、金额')
    supplements = {}
    matched = []
    for stem, record in _records():
        if 'supplementOf' in record:
            target = record.get('transactionId')
            if target:
                supplements.setdefault(target, []).extend(s['digest'] for s in record['sources'])
            continue
        source_match = any(s.get('batch') == selector or s['digest'].startswith(selector)
                           for s in record['sources'])
        for i, row in enumerate(record['rows']):
            row_id = f'scan-{stem}-{i}'
            if currency is not None:
                if (row['日期'], row['币种'], row['金额']) != (selector, currency, amount):
                    continue
            elif not source_match and row_id != selector:
                continue
            matched.append(dict(transactionId=row_id, digest=stem))
    return [dict(item, supplements=supplements.get(item['transactionId'], [])) for item in matched]


def _metadata(path):
    # Skip pipes, symlinks and cloud placeholders before opening files to avoid blocking the scan.
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode):
        return None
    if not info.st_size or getattr(info, 'st_flags', 0) & DATALESS:
        raise OSError('空文件或尚未下载')
    sha = hashlib.sha256()
    with open(path, 'rb', opener=lambda p, flags: os.open(p, flags | os.O_NOFOLLOW)) as fp:
        for chunk in iter(lambda: fp.read(1024 * 1024), b''):
            sha.update(chunk)
        end = os.fstat(fp.fileno())
    if not os.path.samestat(info, end) or (info.st_size, info.st_mtime_ns) != (end.st_size, end.st_mtime_ns):
        raise OSError('文件仍在同步')
    group = BATCH.fullmatch(path.stem)
    # File timestamps are only for sorting receipts. Never infer payment dates or merge transactions from them.
    received = datetime.fromtimestamp(getattr(info, 'st_birthtime', info.st_mtime), ZONE)
    return dict(digest=sha.hexdigest(), path=str(path),
                day=path.parent.name if DAY.fullmatch(path.parent.name) else '',
                kind='image' if path.suffix.lower() in IMAGES else 'text',
                received=received.isoformat(timespec='seconds'), batch=group[1] if group else '')


def _paths():
    _private_only()
    # Scan the primary inbox first so hash deduplication favors files in their new location.
    readable = False
    for root in _inbox_roots(inbox, legacy_inbox, Path.home()):
        if root is None:
            continue
        try:
            if not stat.S_ISDIR(root.lstat().st_mode):
                print('收件位置不是普通目录，已跳过', file=sys.stderr)
                continue
            paths = sorted(root.iterdir())
        except FileNotFoundError:
            continue
        except OSError as error:
            print(f'无法读取收件目录，稍后重试（{error.strerror or error}）', file=sys.stderr)
            continue
        readable = True
        yield from _children(paths)
    if not readable:
        raise ValueError('未找到可读取的记账待导入目录，请检查 iCloud 同步和访问权限')


def _children(paths):
    for path in paths:
        if not DAY.fullmatch(path.name):
            yield path
            continue
        try:
            date.fromisoformat(path.name)
            if stat.S_ISDIR(path.lstat().st_mode):
                yield from sorted(path.iterdir())
        except ValueError:
            continue
        except OSError as error:
            print(f'跳过目录 {path.name!r}，稍后重试（{error.strerror or error}）', file=sys.stderr)


def _fetch_cloud_files():
    """Request iCloud downloads only on explicit inbox scans. Process local receipts even when offline."""
    _private_only()
    if sys.platform != 'darwin':
        return
    missing = []
    for path in _paths():
        if path.name.startswith('.') and path.suffix.lower() == '.icloud':
            if path.with_suffix('').suffix.lower() in IMAGES | TEXT:
                print(f'尚未下载 {path.name!r}，请在 iCloud 中保留下载', file=sys.stderr)
            continue
        if path.name.startswith('.') or path.suffix.lower() not in IMAGES | TEXT:
            continue
        try:
            info = path.lstat()
        except OSError:
            continue
        if stat.S_ISREG(info.st_mode) and getattr(info, 'st_flags', 0) & DATALESS:
            missing.append(str(path))
    if not missing:
        return
    # Read one byte to request each download under a shared timeout. The scan reports any remaining gaps.
    reader = """
import os, sys
for path in sys.argv[1:]:
    try:
        with open(path, 'rb', opener=lambda p, flags: os.open(p, flags | os.O_NOFOLLOW)) as source:
            source.read(1)
    except OSError:
        pass
"""
    try:
        subprocess.run([sys.executable, '-I', '-c', reader, *missing[:100]], timeout=15, check=True)
    except (OSError, subprocess.SubprocessError):
        print('部分收件尚未同步，将在下一次检查时重试。', file=sys.stderr)


def inbox_items():
    _private_only()
    seen = _processed()
    for path in _paths():
        if path.name.startswith('.') or path.suffix.lower() not in IMAGES | TEXT:
            continue
        try:
            info = _metadata(path)
        except OSError as error:
            print(f'跳过 {path.name!r}，稍后重试（{error.strerror or error}）', file=sys.stderr)
            continue
        if info and info['digest'] not in seen:
            seen.add(info['digest'])
            yield info


def pending():
    """Yield digest and path pairs for the legacy list command and its callers."""
    for item in inbox_items():
        yield item['digest'], Path(item['path'])


def key(r):
    # Legacy screenshots may store 70 or 70.0 while new imports always use 70.00.
    value = str(r['金额'])
    if re.fullmatch(r'[0-9]{1,12}(\.[0-9]{1,2})?', value):
        value = format(Decimal(value), '.2f')
    return r['日期'], r['币种'], value, r['类型']


def history_rows():
    """Duplicate candidates only. Never post the original and linked amounts twice."""
    links = ledger.reward_links()
    if not links:
        yield from ledger.history_rows(links)
        return
    baseline, effective = ledger.ledger_sources(links)
    # entries() covers raw screenshots. Keep each export's original key too,
    # then add the actual receipt key for rewards from either source.
    yield from baseline
    yield from (row for row in effective if row['id'] in links)


def _transactions(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError('缺少交易')
    seen = {key(r) for r in entries() if r['状态'] != '忽略'}
    seen.update(map(key, history_rows()))
    result = []
    for item in rows:
        if not isinstance(item, dict) or set(item) - {'时区', '时间戳', '用途标记'} != FIELDS or not all(
                isinstance(v, str) and len(v) <= 80 for v in item.values()):
            raise ValueError('请核对字段')
        r = item.copy()
        apply_purpose(r)
        if r['状态'] not in ('已入账', '待确认', '忽略'):
            raise ValueError('状态错误')
        if r['状态'] == '已入账':
            zone = ZoneInfo(r.get('时区') or ZONE.key)
            if r.get('时间戳'):
                instant = datetime.fromisoformat(r['时间戳'].replace('Z', '+00:00'))
                if instant.utcoffset() is None:
                    raise ValueError('时间戳应携带 UTC 偏移')
                r['日期'] = instant.astimezone(zone).date().isoformat()
            r['时区'] = zone.key
            if (date.fromisoformat(r['日期']).isoformat() != r['日期'] or
                    not re.fullmatch(r'[0-9]{1,12}(\.[0-9]{1,2})?', r['金额']) or Decimal(r['金额']) <= 0):
                raise ValueError('请核对日期和金额')
            if (not re.fullmatch('[A-Z]{3}', r['币种']) or
                    r['类型'] not in ('收入', '支出', '退款') or not r['商户'].strip()):
                raise ValueError('请核对币种、收支类型与商户')
            r['金额'] = format(Decimal(r['金额']), '.2f')
            if key(r) in seen:
                # Flag a possible duplicate for review and preserve any note supplied with the receipt.
                r.update(状态='待确认', 备注='同日同币种同额，核实是否重复' if not r['备注'] else r['备注'])
            seen.add(key(r))
        r.pop('时间戳', None)
        result.append(r)
    return result


def _save(digests, rows, supplement=None, note='', *, memo=None, image=None, reviewed_text=False):
    _private_only()
    keys = list(dict.fromkeys(digests))
    if not keys or not all(isinstance(k, str) and DIGEST.fullmatch(k) for k in keys):
        raise ValueError('请指定待处理来源 SHA256')
    folder.mkdir(parents=True, exist_ok=True)
    # Recheck under a lock so concurrent batches cannot record overlapping sources twice.
    with (folder / '.import.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if image is None:
            available = {s['digest']: s for s in inbox_items()}
        else:
            # One owner-supplied attachment can document an account update without
            # copying a screenshot to a synced folder or broadening payment imports.
            path = Path(image)
            if memo is None or rows or supplement is not None or len(keys) != 1 or path.suffix.lower() not in IMAGES:
                raise ValueError('直接提供的图片仅支持单张非收支事项')
            info = _metadata(path)
            if not info or info['digest'] != keys[0]:
                raise ValueError('图片与核对时不一致，请重新确认来源')
            available = {} if keys[0] in _processed() else {keys[0]: info}
        if not set(keys) <= available.keys():
            raise ValueError('已处理或无此来源，未写入记录')
        sources = [{k: v for k, v in available[d].items() if k != 'path'} for d in keys]
        destination = folder
        if memo is not None:
            destination = folder.parent / '财务事项'
            destination.mkdir(mode=0o700, exist_ok=True)
            payload = dict(version=1, processedAt=datetime.now(ZONE).isoformat(timespec='seconds'),
                           sources=sources, **memo)
        elif supplement is None:
            if reviewed_text:
                if any(s['kind'] != 'text' for s in sources):
                    raise ValueError('含图片的交易请用 add 一起导入')
            elif not any(s['kind'] == 'image' for s in sources):
                raise ValueError('add 需要图片，已核实的独立文字收支请用 add-text')
            payload = dict(version=2, sources=sources, rows=_transactions(rows))
            if reviewed_text:
                if any(r['状态'] != '已入账' or not r['分类'].strip() for r in payload['rows']):
                    raise ValueError('文字收支有缺项或可能重复，请先核对，原文仍在收件箱')
                payload['reviewedText'] = True
        else:
            matches = lookup(supplement)
            if len(matches) != 1:
                raise ValueError('补充说明需要定位唯一交易，请用 lookup 核对流水 ID')
            parent = matches[0]
            receipt = json.loads((folder / (parent['digest'] + '.json')).read_text(encoding='utf-8'))
            if (isinstance(receipt, dict) and receipt.get('reviewedText') is not True
                    and not any(s['kind'] == 'image' for s in receipt['sources'])):
                raise ValueError('补充提示需要关联已有图片或已核实文字的流水')
            original = supplement if DIGEST.fullmatch(supplement) else parent['digest']
            payload = dict(version=2, sources=sources, rows=[], supplementOf=original,
                           transactionId=parent['transactionId'])
            if note:
                if len(note) > 80 or re.search(r'[\x00-\x1f]|(?:\d[ -]?){9,}', note):
                    raise ValueError('请提供不含个人标识的简短用途说明')
                payload['note'] = note
        # Publish hashes and content atomically on the same volume without replacing existing records.
        with tempfile.NamedTemporaryFile(dir=destination, encoding='utf-8', mode='w', delete=False) as tmp:
            temp = Path(tmp.name)
            try:
                json.dump(payload, tmp, ensure_ascii=False, indent=2)
                tmp.write('\n')
                tmp.flush()
                os.fsync(tmp.fileno())
                os.link(temp, destination / (keys[0] + '.json'))
            finally:
                temp.unlink()


def add(digest, rows):
    """Import a batch of images with optional supporting notes."""
    _save([digest] if isinstance(digest, str) else digest, rows)


def attach(original, digests, note=''):
    """Link additional evidence to an existing transaction without recording another payment."""
    _save(digests, [], supplement=original, note=note)


def note(digests, item, *, image=None):
    """Archive a reviewed non-payment separately from ledger entries."""
    _private_only()
    if not isinstance(item, dict) or set(item) != {'分类', '摘要'}:
        raise ValueError('财务事项只接受分类和摘要')
    memo = {}
    for field, limit in [('分类', 20), ('摘要', 160)]:
        text = item[field]
        if not isinstance(text, str) or not 1 <= len(text.strip()) <= limit:
            raise ValueError(f'{field}须为 1 至 {limit} 字')
        if re.search(r'[\x00-\x1f\x7f<>@]|https?://|www\.|(?:\d[ .()+_-]*){9}|'
                     r'密码|验证码|卡号|账号|帐号|订单号|身份证|手机号|姓名|尾号|CVV|CVC|SSN', text, re.I):
            raise ValueError('请删除个人标识、长数字和链接后再归档')
        memo[field] = text.strip()
    _save([digests] if isinstance(digests, str) else digests, [], memo=memo, image=image)


def main(args):
    if args == ['rates']:
        exchange_rates.main()
    elif args == ['list']:
        for d, f in pending():
            print(json.dumps([d, str(f)], ensure_ascii=False))
    elif args == ['inbox']:
        _private_only()
        _fetch_cloud_files()
        print(json.dumps(list(inbox_items()), ensure_ascii=False, indent=2))
    elif args[:1] == ['add'] and len(args) > 1:
        add(args[1:], json.load(sys.stdin))
    elif args[:1] == ['add-text'] and len(args) > 1:
        _save(args[1:], json.load(sys.stdin), reviewed_text=True)
    elif args[:1] == ['note'] and len(args) > 1:
        _private_only()
        note(args[1:], json.load(sys.stdin))
    elif args[:1] == ['note-image'] and len(args) == 3:
        _private_only()
        note(args[1], json.load(sys.stdin), image=args[2])
    elif args[:1] == ['attach'] and len(args) > 2:
        if args[-1] == '--note':
            attach(args[1], args[2:-1], sys.stdin.read().strip())
        else:
            attach(args[1], args[2:])
    elif args[:1] in (['lookup'], ['status']) and len(args) in (2, 4):
        print(json.dumps(lookup(*args[1:]), ensure_ascii=False, indent=2))
    elif args in (['build'], ['sync']):
        if args[0] == 'sync':
            day = datetime.now(ZONE).date().isoformat()
            table = exchange_rates.update(day)
            current = table.get(day)
            if current:
                print('汇率参考', current['source'], current['date'], '1 USD =', current['rates']['CNY'], 'CNY')
        subprocess.run([sys.executable, str(base / 'build.py')], check=True)
    else:
        sys.exit('list | inbox | add SHA256 [...] < 交易数组.json | add-text SHA256 [...] < 交易数组.json | note SHA256 [...] < 财务事项.json | '
                 'note-image SHA256 PATH < 财务事项.json | attach 流水ID 补充SHA256 [...] [--note] | '
                 'lookup 流水ID或批次或来源摘要 | lookup YYYY-MM-DD CNY 金额 | status 流水ID | rates | sync | build')


if __name__ == '__main__':
    from activity import note as journal
    action = {'add':'add','add-text':'add','note':'archive','note-image':'archive','attach':'adjust','rates':'rates'}.get(
        sys.argv[1] if len(sys.argv) > 1 else '')
    try:
        main(sys.argv[1:])
        if action:
            journal('ledger', action)
    except (ValueError, OSError, ZoneInfoNotFoundError) as exc:
        if action:
            journal('ledger', action, 'error')
        sys.exit(str(exc))
