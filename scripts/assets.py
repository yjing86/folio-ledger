"""Link a confirmed ledger entry to private equipment without posting more cash flow."""
import argparse
from datetime import date, datetime
from decimal import Decimal
import fcntl
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from folio.config import DATA, DEMO, ZONE
from folio.ledger import ledger_rows
from folio.reconciliation import INVESTMENTS, reporting_kind


FILE = DATA / '设备资产' / '设备.json'
CATEGORIES = ('手机', '电脑与平板', '影像', '穿戴与音频', '外设与存储', '智能家居', '交通', '其他')


def transaction(key, role):
    if not re.fullmatch('[A-Za-z0-9_-]{1,120}', key):
        raise ValueError('流水编号格式错误')
    found = [r for r in ledger_rows() if r['id'] == key]
    if len(found) != 1:
        raise ValueError('流水不存在或编号不唯一')
    row = found[0]
    direction = '收入' if role == 'sale' else '支出'
    if (row.get('状态') != '已入账' or reporting_kind(row) != direction or
            row.get('来源') == '历史补充' or row['分类'] in INVESTMENTS):
        raise ValueError(f'须选择一笔已入账的{direction}流水，不能使用退款、转账、投资或补充项')
    text = ' '.join(row.get(k) or '' for k in ('分类', '备注'))
    if (row.get('用途标记') or row['分类'] in ('银行奖励', '返现奖励') or
            re.search('礼物|给对象|送给|赠送|订金|定金|首付|尾款|分期|部分付款|押金|预付|退款|退货', text)):
        raise ValueError('疑似赠礼、奖励、拆分付款或退款，请先核对实际用途和价格')
    zone = ZoneInfo(row.get('时区') or ZONE.key)
    day = date.fromisoformat(row['日期'])
    if day.isoformat() != row['日期'] or not date(1900, 1, 1) <= day <= datetime.now(zone).date():
        raise ValueError('请核对流水日期')
    if (not re.fullmatch('[A-Z]{3}', row.get('币种', '')) or
            not re.fullmatch(r'[0-9]{1,12}(\.[0-9]{1,2})?', str(row.get('金额', ''))) or
            Decimal(str(row['金额'])) <= 0):
        raise ValueError('请核对流水原币和金额')
    return row


def apply(items, args, row):
    if not isinstance(items, list) or len({a['id'] for a in items}) != len(items):
        raise ValueError('设备清单格式错误或设备编号重复')
    key = row['id']
    day, code, value = row['日期'], row['币种'], float(row['金额'])
    if args.role != 'sale':
        args.name = args.name.strip()
        if not 1 <= len(args.name) <= 80 or re.search(r'[\x00-\x1f<>]', args.name):
            raise ValueError('请填写简短的设备或费用名')

    # A transaction may appear in one role on one device. Replays never replace edits.
    matches = []
    for item in items:
        for role, event in [('purchase', item), ('sale', item), *[('extra', e) for e in item.get('extras', [])]]:
            if key in event.get('saleLinks' if role == 'sale' else 'links', []):
                matches.append((item['id'], role))
            if key in event.get('saleCandidates' if role == 'sale' else 'candidates', []):
                raise ValueError('此流水已有候选关联，请在设备页核对')
    if matches:
        owner, role = matches[0]
        if len(matches) != 1 or role != args.role or (role != 'purchase' and owner != args.asset):
            raise ValueError('此流水已关联其他设备或事件')
        return owner, False

    if args.role == 'purchase':
        if args.warranty and (date.fromisoformat(args.warranty).isoformat() != args.warranty or args.warranty < day):
            raise ValueError('保修截止日期应不早于购买日期')
        ident = 'd-' + sha256(key.encode()).hexdigest()[:20]
        if any(a['id'] == ident or (a['date'] == day and a['name'].casefold() == args.name.casefold())
               for a in items):
            raise ValueError('已有同日同名设备或相同编号，请先确认是否已收录')
        items.append(dict(id=ident, name=args.name, category=args.category, date=day, price=value,
                          currency=code, end='', sale=0, saleCurrency='', warranty=args.warranty,
                          note='', favorite=False, target=0, extras=[], links=[key], saleLinks=[],
                          candidates=[], saleCandidates=[], reason='', source='账本', sync=True, saleSync=True))
        return ident, True

    item = next((a for a in items if a['id'] == args.asset), None)
    if not item:
        raise ValueError('找不到设备，请先核对设备编号')
    if day < item['date'] or (item.get('end') and day > item['end']):
        raise ValueError('流水日期在设备使用期之外，请核对设备和日期')
    if args.role == 'extra':
        item.setdefault('extras', []).append(dict(name=args.name, date=day, currency=code, amount=value,
                                                  included=args.included, links=[key], sync=True))
    else:
        if item.get('end') or item.get('sale') or item.get('saleLinks'):
            raise ValueError('此设备已有退役或出售记录')
        if any((e.get('date') or '') > day for e in item.get('extras', [])):
            raise ValueError('出售日期早于已有设备费用，请核对日期')
        item.update(end=day, sale=value, saleCurrency=code, saleLinks=[key], saleSync=True)
    return item['id'], True


def save(items, previous):
    output = (json.dumps(items, ensure_ascii=False, allow_nan=False, indent=2) + '\n').encode()
    if previous is not None:
        backups = FILE.parent / '备份'
        backups.mkdir(mode=0o700, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=backups, prefix=datetime.now(ZONE).strftime('设备-%Y%m%d-%H%M%S-'),
                                         suffix='.json', delete=False) as backup:
            backup.write(previous)
            backup.flush()
            os.fsync(backup.fileno())
    with tempfile.NamedTemporaryFile(dir=FILE.parent, delete=False) as temp:
        pending = Path(temp.name)
        try:
            temp.write(output)
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(pending, FILE)
        finally:
            pending.unlink(missing_ok=True)


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='role', required=True)
    for role in ('purchase', 'extra', 'sale'):
        command = commands.add_parser(role)
        command.add_argument('transaction')
        if role != 'purchase':
            command.add_argument('--asset', required=True)
        if role != 'sale':
            command.add_argument('--name', required=True)
        if role == 'purchase':
            command.add_argument('--category', required=True, choices=CATEGORIES)
            command.add_argument('--warranty', default='', metavar='YYYY-MM-DD')
        if role == 'extra':
            command.add_argument('--included', action='store_true', help='Already included in the purchase total')
    args = parser.parse_args(argv)
    if DEMO:
        raise ValueError('演示模式不写入私人设备')
    row = transaction(args.transaction, args.role)
    FILE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (FILE.parent / '.assets.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        previous = FILE.read_bytes() if FILE.exists() else None
        items = json.loads(previous) if previous is not None else []
        ident, changed = apply(items, args, row)
        if changed:
            save(items, previous)
            from activity import note
            note('devices', 'add' if args.role == 'purchase' else 'adjust')
    return dict(asset=ident, action=args.role, changed=changed)


if __name__ == '__main__':
    try:
        print(json.dumps(main(sys.argv[1:])))
    except (ValueError, TypeError, KeyError, OSError, ZoneInfoNotFoundError) as exc:
        sys.exit(str(exc))
