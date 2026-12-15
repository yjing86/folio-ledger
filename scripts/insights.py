"""Summarize local data for AI review and validate the resulting suggestions."""
from calendar import monthrange
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
import json
import re
import sys

from folio.config import DATA, ZONE
from folio import exchange_rates
from folio.ledger import ledger_rows, consolidated, INVESTMENTS
from folio.reconciliation import reporting_kind

FILE = DATA / '日常记账' / '建议.json'
START = '2026-01-01'
# Free-form labels can include identifying details. Never expose their raw text.
CATEGORIES = set(('餐饮 住房 住房押金 酒店 交通 旅行 机票 车 保险 医疗 通信 美容 娱乐 礼物 给对象 '
                  '礼品卡 预付充值 数码 居家 学习 学费 证件签证 服饰 快递 宠物 办公 虚拟 数字订阅 '
                  '工资 奖学金 红包 公积金 补贴 失业金 报销 退款回款 退税 赔偿理赔 银行奖励 '
                  '返现奖励 其他收入 理财 银行收益 投资收益 投资亏损 其它 其他').split())
KINDS = {'支出', '收入', '退款'}
MAX_LARGE_GROUPS = 12
MAX_RECURRING = 8


def amount(value):
    return format(Decimal(value).quantize(Decimal('.01'), rounding=ROUND_HALF_UP), 'f')


def totals(records):
    received = spent = refunded = invested = Decimal(0)
    for _, kind, category, value in records:
        if category in INVESTMENTS and kind != '退款':
            invested += value if kind == '收入' else -value
        elif kind == '收入':
            received += value
        elif kind == '支出':
            spent += value
        elif kind == '退款':
            refunded += value
    return dict(笔数=len(records), 普通收入=amount(received), 投资净收益=amount(invested), 净支出=amount(spent-refunded),
                结余=amount(received-spent+refunded+invested))


def groups(records, limit=None):
    slices = defaultdict(list)
    for _, kind, category, value in records:
        slices[kind, category].append(value)
    result = {}
    for kind in sorted(KINDS):
        data = [(category, values) for (k, category), values in slices.items() if k == kind]
        data.sort(key=lambda p: -sum(p[1]))
        if data:
            result[kind] = {k: [amount(sum(v)), len(v), amount(max(v))] for k, v in data[:limit]}
    return result


def valid_day(value):
    try:
        return date.fromisoformat(value).isoformat() == value
    except (ValueError, TypeError):
        return False


def large_expenses(records, today):
    """Rank day/category totals, matching the exact scope of the ledger link."""
    end = today.isoformat()
    start = (today - timedelta(days=59)).isoformat()
    daily = defaultdict(list)
    for day, kind, category, value in records:
        if (start <= day <= end and kind == '支出' and
                category in CATEGORIES and category not in INVESTMENTS and value > 0):
            daily[day, category].append(value)
    ranked = sorted(daily.items(), key=lambda pair: sum(pair[1]), reverse=True)
    return [dict(日期=day, 分类=category, 总额=amount(sum(values)),
                 笔数=len(values), 最大一笔=amount(max(values)))
            for (day, category), values in ranked[:MAX_LARGE_GROUPS]]


def recurring_candidates(records, months):
    """Surface possible recurring charges, without inferring a merchant or subscription."""
    charges = defaultdict(lambda: defaultdict(list))
    for day, kind, category, value in records:
        if (kind == '支出' and category in CATEGORIES and category not in INVESTMENTS
                and value > 0 and day[:7] in months):
            charges[category, value][day[:7]].append(day)

    candidates = []
    for (category, value), periods in charges.items():
        # Include only adjacent months. A missing month must break a potential streak.
        adjacent = set()
        for left, right in zip(months, months[1:]):
            if left in periods and right in periods:
                adjacent.update((left, right))
        if not adjacent:
            continue
        # Single occurrences around the same day are the easiest to verify.
        days = sorted(d for m in adjacent for d in periods[m])
        if len(set(days)) > 31:
            continue
        offsets = [int(d[-2:]) for d in days]
        rank = (len(days) != len(adjacent), -len(adjacent), max(offsets)-min(offsets), -value)
        candidates.append((rank, dict(分类=category, 每笔=amount(value), 笔数=len(days),
                                      日期=sorted(set(days)))))
    candidates.sort(key=lambda candidate: candidate[0])
    return [item for _, item in candidates[:MAX_RECURRING]]


def report(now):
    day = now.date().isoformat()
    # The first live year can still compare against dated imports from the previous year.
    start = min(START, f'{now.year-1:04d}-{now.month:02d}-01')
    rows = (r for r in ledger_rows() if r['状态']=='已入账'
            and valid_day(r['日期']) and start <= r['日期'] <= day and reporting_kind(r) != '资金往来')
    converted, pending = consolidated(rows, exchange_rates.load(), day)
    records = sorted((r['日期'], reporting_kind(r), r['分类'] if r['分类'] in CATEGORIES else '未列分类',
                      Decimal(r['金额'])) for r in converted if r['类型'] in KINDS)
    # Revisit advice on ledger, FX valuation or month changes, not on note edits.
    missing = sorted({r['日期'][:7] for r in pending if r['日期'][-2:] <= day[-2:]})
    signature = json.dumps([str(ZONE), day[:7], records, len(pending), missing], default=str)
    fingerprint = sha256(signature.encode()).hexdigest()
    meta = dict(asOf=day, through=records[-1][0] if records else '', timezone=str(ZONE),
                currency='CNY', booked=len(records), missing=len(pending), unpricedPeriods=missing,
                fingerprint=fingerprint)
    return meta, records


def needs_update(meta, rows):
    try:
        previous = json.loads(FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    if not isinstance(previous, dict):
        previous = {}
    return bool(rows) and (previous.get('fingerprint') != meta['fingerprint'] or not isinstance(previous.get('items'), list))


def month_baseline(meta, rows):
    """Use the same elapsed days and completeness rule as the interactive monthly report."""
    day = date.fromisoformat(meta['asOf'])
    index = day.year*12 + day.month-1
    months = {f'{i//12:04d}-{i%12+1:02d}': [] for i in range(index-12, index+1)}
    for row in rows:
        if row[0][:7] in months and int(row[0][-2:]) <= day.day:
            months[row[0][:7]].append(row)
    current = meta['asOf'][:7]
    gaps = [key for key, records in months.items() if not records or key in meta.get('unpricedPeriods', ())]
    result = dict(起始月=next(iter(months)), 当月=current, 同期截至日=day.day, 资料不足月份=gaps)
    if not gaps:
        prior = [totals(items) for key,items in months.items() if key != current]
        result['前十二月同期均值'] = {
            key:amount(sum(Decimal(item[key]) for item in prior)/12)
            for key in ('普通收入','净支出','投资净收益','结余')
        }
    return result


def daily(meta, rows):
    """Return a small status when unchanged and only actionable evidence otherwise."""
    needs = needs_update(meta, rows)
    month = meta['asOf'][:7]
    current = [r for r in rows if r[0][:7] == month]
    result = dict(asOf=meta['asOf'], through=meta['through'], currency='CNY', needsUpdate=needs,
                  missing=meta['missing'], 本月至今=totals(current) if current else None,
                  同期比较=month_baseline(meta, rows))
    if needs:
        full = brief(meta, rows)
        for key in ('fingerprint','口径','本年累计','本月分类','上月分类','本月剩余天数','近60日大额支出','相邻月同额候选','核对提示'):
            result[key] = full[key]
    return result


def brief(meta, rows):
    day = meta['asOf']
    today = date.fromisoformat(day)
    month = day[:7]
    by_month = defaultdict(list)
    for r in rows:
        by_month[r[0][:7]].append(r)
    # Preserve gaps and the year boundary when indexing the last six calendar months.
    n = int(day[:4])*12 + int(day[5:7])-1
    months = ['%04d-%02d' % (i//12, i%12+1) for i in range(n-6, n)]
    full = {m: totals(by_month[m]) if by_month[m] else None for m in months}
    recent = [r for m in months[-3:] for r in by_month[m]]
    per_month = {m: groups(by_month[m]) or None for m in months[-3:]}
    same_period = {m: groups(r for r in by_month[m] if int(r[0][-2:]) <= today.day) or None
                   for m in months[-3:]}
    year = [r for r in rows if r[0].startswith(day[:4])]
    change = {}
    if all(full.values()):
        for key in ('普通收入','投资净收益','净支出','结余'):
            prior = sum(Decimal(full[m][key]) for m in months[:3])/3
            latest = sum(Decimal(full[m][key]) for m in months[3:])/3
            change[key] = dict(前三月均=amount(prior), 近三月均=amount(latest), 月均变化=amount(latest-prior))
    return dict(**meta, needsUpdate=needs_update(meta, rows),
                口径='仅文件账本，按交易日折人民币，普通收入含银行奖励，投资净收益单列。资金往来不计收支，退款冲减支出。分类数组依次为总额、笔数、最大一笔。空月未知，不保证流水齐全。缺价未计入，未列分类不可筛选。同期从每月初至本日对应日期，最晚到当月末。剩余天数不含今天。',
                本年累计=totals(year), 年内分类=groups(year), 本月至今=totals(by_month[month]),
                本月分类=groups(by_month[month]), 最近六个已结束自然月=full,
                上月分类=groups(by_month[months[-1]],8), 近三月分类=groups(recent,10),
                两个三个月区间对比=change,
                本月剩余天数=monthrange(today.year, today.month)[1]-today.day,
                最近三个完整月分类=per_month, 前三月同期分类=same_period,
                近60日大额支出=large_expenses(rows, today),
                相邻月同额候选=recurring_candidates(recent, months[-3:]),
                核对提示='大额支出按日期和分类合并，取金额最高的 12 组。最近三个完整月中，列出至多 8 组相邻月同类别同额支出，需核对原始账单，无法据此认定订阅、重复扣款或可节省金额。')


def validate_filter(f, records):
    scalar = {'year', 'month', 'type', 'category', 'status'}
    arrays = {'days': 31, 'months': 12, 'categories': len(CATEGORIES)}
    if (not isinstance(f, dict) or set(f)-scalar-arrays.keys() or
            not all(isinstance(f[k], str) and f[k] for k in scalar & f.keys())):
        raise ValueError('不支持的追溯条件。')
    if (f.get('status') != '已入账' or not re.fullmatch(r'[0-9]{4}', f.get('year',''))
            or ('type' in f and f['type'] not in KINDS)):
        raise ValueError('请核实入账状态、年份和交易类型。')
    if len({'days','months','month'} & f.keys()) > 1 or 'categories' in f and 'category' in f:
        raise ValueError('请只选一种时间范围和一种分类筛选方式。')
    for key, limit in arrays.items():
        if key not in f:
            continue
        values = f[key]
        if (not isinstance(values, list) or not 1 <= len(values) <= limit
                or not all(isinstance(v, str) and v for v in values) or len(set(values)) != len(values)):
            raise ValueError(f'{key} 需包含 1 至 {limit} 个不重复的字符串。')
    days = set(f.get('days', []))
    months = set(f.get('months', [])) if 'month' not in f else {f['month']}
    categories = set(f.get('categories', [])) if 'category' not in f else {f['category']}
    if not categories <= CATEGORIES:
        raise ValueError('仅支持汇总中的通用分类。')
    if (any(not valid_day(d) or d[:4]!=f['year'] for d in days)
            or any(not re.fullmatch(r'0[1-9]|1[0-2]', m) for m in months)):
        raise ValueError('月份为两位数字，日期需为所选年份的 YYYY-MM-DD。')
    matched = {d for d, k, c, _ in records if d[:4] == f['year']
               and (not months or d[5:7] in months) and k == f.get('type', k)
               and (not categories or c in categories)}
    if not matched or not days <= matched:
        raise ValueError('筛选结果不可为空，所选每一天都需有符合条件的交易。')


def validate(payload, meta, records):
    if not isinstance(payload, dict) or payload.get('fingerprint') != meta['fingerprint']:
        raise ValueError('请用最新汇总中的 fingerprint，账本可能已变化。')
    items = payload.get('items')
    if not isinstance(items, list) or len(items) > 3:
        raise ValueError('每期最多 3 条建议，可以留空。')
    titles = set()
    for item in items:
        required = {'title', 'body', 'filter'}
        if not isinstance(item, dict) or not required <= item.keys() <= required | {'metric','action'}:
            raise ValueError('每条须有 title、body、filter，可加 metric 和 action。')
        for key, limit in [('title',24), ('body',130), ('metric',24), ('action',16)]:
            if key not in item:
                continue
            text = item[key]
            if not isinstance(text, str) or not text.strip() or len(text)>limit or re.search(
                    r'[<>@\x00-\x1f]|https?://|\d{9,}|尾号|卡号|账号|验证码|订单号', text):
                raise ValueError('请精简文字并去除链接和个人信息。')
        if item['title'] in titles or not re.search(r'\d',item['body']):
            raise ValueError('标题不能重复，正文须含数字依据。')
        if 'metric' in item and not re.search(r'\d', item['metric']):
            raise ValueError('指标需含数字。')
        if 'action' in item and not re.search(r'[\u3400-\u9fff]', item['action']):
            raise ValueError('请填写中文按钮文案。')
        titles.add(item['title'])
        validate_filter(item['filter'], records)
    return items


def main():
    if sys.argv[1:] not in ([], ['save'], ['--daily']):
        raise ValueError('用法为 python3 scripts/insights.py [--daily | save]')
    now = datetime.now(ZONE)
    meta, records = report(now)
    if sys.argv[1:] != ['save']:
        read = daily if '--daily' in sys.argv else brief
        print(json.dumps(read(meta, records), ensure_ascii=False, separators=(',', ':')))
        return
    items = validate(json.load(sys.stdin), meta, records)
    data = dict(**meta, updatedAt=now.isoformat(timespec='seconds'), items=items)
    FILE.parent.mkdir(parents=True, exist_ok=True)
    stream = NamedTemporaryFile('w', dir=FILE.parent, encoding='utf-8', delete=False)
    tmp = Path(stream.name)
    try:
        with stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.write('\n')
        tmp.replace(FILE)
    finally:
        tmp.unlink(missing_ok=True)
    print('已保存', len(items), '条建议，资料截至', meta['through'])


if __name__=='__main__':
    try:
        main()
    except (ValueError, OSError) as e:
        raise SystemExit(str(e))
