"""供每日 Codex 任务使用。只生成可核对的本地统计，建议正文由 AI 撰写。"""
from collections import defaultdict
from datetime import datetime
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

FILE = DATA / '日常记账' / '建议.json'
START = '2026-01-01'
# 自定义分类可能包含姓名和账号。按白名单展示，其余合并，绝不输出原始文本。
CATEGORIES = set(('餐饮 住房 住房押金 酒店 交通 旅行 机票 车 保险 医疗 通信 美容 娱乐 礼物 '
                  '礼品卡 数码 居家 学习 学费 证件签证 服饰 快递 宠物 办公 虚拟 数字订阅 '
                  '工资 奖学金 红包 公积金 补贴 失业金 报销 退款回款 退税 赔偿理赔 银行奖励 '
                  '返现奖励 其他收入 理财 银行收益 投资收益 投资亏损 其它 其他').split())
SPECIAL = {'学费', '住房押金'}
KINDS = {'支出', '收入', '退款'}


def amount(value):
    return format(Decimal(value).quantize(Decimal('.01'), rounding=ROUND_HALF_UP), 'f')


def totals(records):
    received = spent = refunded = special = invested = Decimal(0)
    for _, kind, category, value in records:
        if category in INVESTMENTS and kind != '退款':
            invested += value if kind == '收入' else -value
        elif kind == '收入':
            received += value
        elif kind == '支出':
            spent += value
        elif kind == '退款':
            refunded += value
        if category in SPECIAL and kind != '收入':
            special += value if kind == '支出' else -value
    return dict(笔数=len(records), 普通收入=amount(received), 投资净收益=amount(invested), 净支出=amount(spent-refunded),
                结余=amount(received-spent+refunded+invested), 学费和押金净额=amount(special),
                剔除两项后净支出=amount(spent-refunded-special))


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


def report(now):
    day = now.date().isoformat()
    rows = (r for r in ledger_rows() if r['状态']=='已入账' and START <= r['日期'] <= day)
    converted, pending = consolidated(rows, exchange_rates.load(), day)
    records = sorted((r['日期'], r['类型'], r['分类'] if r['分类'] in CATEGORIES else '未列分类',
                      Decimal(r['金额'])) for r in converted if r['类型'] in KINDS)
    # 不因时间戳或备注变更重写建议。月份变化和汇率引起的折算金额变化会触发重算。
    signature = json.dumps([str(ZONE), day[:7], records, len(pending)], default=str)
    fingerprint = sha256(signature.encode()).hexdigest()
    meta = dict(asOf=day, through=records[-1][0] if records else '', timezone=str(ZONE),
                currency='CNY', booked=len(records), missing=len(pending), fingerprint=fingerprint)
    return meta, records


def brief(meta, rows):
    try:
        previous = json.loads(FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        previous = {}
    if not isinstance(previous, dict):
        previous = {}
    day = meta['asOf']
    month = day[:7]
    by_month = defaultdict(list)
    for r in rows:
        by_month[r[0][:7]].append(r)
    # 用自然月定位，不能把一月和三月误当相邻月份。
    n = int(day[:4])*12 + int(day[5:7])-1
    months = ['%04d-%02d' % (i//12, i%12+1) for i in range(n-6, n)]
    full = {m: totals(by_month[m]) if by_month[m] else None for m in months}
    recent = [r for m in months[-3:] for r in by_month[m]]
    year = [r for r in rows if r[0].startswith(day[:4])]
    change = {}
    if all(full.values()):
        for key in ('普通收入','投资净收益','净支出','剔除两项后净支出','结余'):
            prior = sum(Decimal(full[m][key]) for m in months[:3])/3
            latest = sum(Decimal(full[m][key]) for m in months[3:])/3
            change[key] = dict(前三月均=amount(prior), 近三月均=amount(latest), 月均变化=amount(latest-prior))
    return dict(**meta, needsUpdate=bool(rows) and previous.get('fingerprint') != meta['fingerprint'],
                口径='仅文件账本，按交易日折人民币，普通收入含银行奖励、投资净收益单列。分类数组依次为总额、笔数、最大一笔。空月未知，不能假设流水齐全；缺价未计入。未列分类不可用于筛选。',
                本年累计=totals(year), 年内分类=groups(year), 本月至今=totals(by_month[month]),
                本月分类=groups(by_month[month]), 最近六个已结束自然月=full,
                上月分类=groups(by_month[months[-1]],8), 近三月分类=groups(recent,10),
                两个三个月区间对比=change)


def validate(payload, meta, records):
    if not isinstance(payload, dict) or payload.get('fingerprint') != meta['fingerprint']:
        raise ValueError('请用最新汇总中的 fingerprint，账本可能已变化。')
    items = payload.get('items')
    if not isinstance(items, list) or not 2 <= len(items) <= 3:
        raise ValueError('每期需要 2 至 3 条建议。')
    titles = set()
    for item in items:
        if not isinstance(item, dict) or set(item) != {'title', 'body', 'filter'}:
            raise ValueError('每条仅含 title、body、filter。')
        for key, limit in [('title',24), ('body',130)]:
            text = item[key]
            if not isinstance(text, str) or not text.strip() or len(text)>limit or re.search(
                    r'[<>@\x00-\x1f]|https?://|\d{9,}|尾号|卡号|账号|验证码|订单号', text):
                raise ValueError('请精简文字并去除链接和个人信息。')
        if item['title'] in titles or not re.search(r'\d',item['body']):
            raise ValueError('标题不能重复，正文须含数字依据。')
        titles.add(item['title'])
        f = item['filter']
        if not isinstance(f,dict) or set(f)-{'year','month','type','category','status'} or not all(
                isinstance(v,str) and v for v in f.values()):
            raise ValueError('不支持的追溯条件。')
        if f.get('status') != '已入账' or not re.fullmatch(r'\d{4}', f.get('year','')) or (
                'category' in f and f['category'] not in CATEGORIES):
            raise ValueError('需填写已入账状态和年份，分类仅支持汇总中的通用项。')
        if not any(d[:4]==f['year'] and d[5:7]==f.get('month',d[5:7]) and
                   k==f.get('type',k) and c==f.get('category',c) for d,k,c,_ in records):
            raise ValueError('当前筛选条件没有可核对的交易。')
    return items


def main():
    if sys.argv[1:] not in ([], ['save']):
        raise ValueError('用法为 python3 scripts/insights.py [save]')
    now = datetime.now(ZONE)
    meta, records = report(now)
    if len(sys.argv)==1:
        print(json.dumps(brief(meta, records), ensure_ascii=False, indent=2))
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
