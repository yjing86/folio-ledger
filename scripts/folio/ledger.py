"""从同一份原币流水和独立的历史补充项生成明细与各年报表。"""
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
import json
import re

from .config import DATA, SETTINGS, ZONE
from .classification import CORRECTIONS, classify
from .reconciliation import (INVESTMENTS, TRANSFERS, REFUND_RECEIPTS, ZERO, amount,
                             contribution, periods, reconcile, reporting_kind, summarize)
from . import exchange_rates

BOOK = DATA / '日常记账'
FIELDS = 'id 日期 类型 分类 备注 金额 币种 渠道 商户 状态 来源 定位 原分类 原金额 汇率 时区 到期入账 奖励说明 用途标记'.split()


def apply_purpose(row, correction=None):
    """Apply explicit metadata to a working copy. Never infer a recipient from a gift or note."""
    if row['分类'] == '给对象':
        # Older records used the recipient as a gift subcategory.
        row['分类'] = '礼物'
        row.setdefault('用途标记', '给对象')
    if correction and '用途标记' in correction:
        row['用途标记'] = correction['用途标记']
    tag = row.get('用途标记', '')
    if tag not in ('', '给对象'):
        raise ValueError('用途标记只接受空字符串或给对象')
    if tag and (row['类型'] not in ('支出', '退款') or row['分类'] in TRANSFERS or row['分类'] in INVESTMENTS):
        raise ValueError('用途标记只适用于消费支出或退款')


def reward_links():
    path = DATA / '薅羊毛/银行奖励.json'
    receipts = json.loads(path.read_text()) if path.is_file() else []
    links = {}
    for item in receipts:
        key = item.get('关联流水')
        if not key or key in links:
            raise ValueError('每笔奖励须关联一个唯一的流水编号')
        links[key] = item
    return links


def _manual_rate(value):
    """Match the browser's validRate contract before projecting any receipt."""
    if value is None or value == '':
        return ''
    text = str(value)
    if not re.fullmatch(r'[0-9]{1,7}(?:\.[0-9]{1,12})?', text) or not 0 < Decimal(text) <= 10**6:
        raise ValueError('手填汇率须为正数、不超过 1000000，且最多保留 12 位小数')
    return text


def _apply_reward(row, reward):
    received = amount(reward['确认到账'])
    currency = reward['币种']
    if (row['类型'] != '收入' or row['分类'] not in ('银行奖励', '返现奖励') or
            not received.is_finite() or not 0 < received < 10**12 or
            received != received.quantize(Decimal('.01')) or currency not in ('USD', 'CNY', 'HKD')):
        raise ValueError('请核对奖励的收入分类、原币和到账金额')
    rate = _manual_rate(reward.get('汇率'))
    if currency == 'CNY' and rate:
        if Decimal(rate) != 1:
            raise ValueError('人民币奖励无需手填汇率')
        rate = ''
    row.update(币种=currency, 金额=format(received, '.2f'), 状态='已入账',
               日期=date.fromisoformat(reward['到账日期']).isoformat(),
               商户=' · '.join(filter(None, [reward['银行'], reward.get('项目')])),
               汇率=rate, 奖励说明=reward.get('奖励说明', ''))


def _history_pairs(linked, scan_ids=None):
    """Yield the effective ledger row and its pre-receipt reconciliation basis."""
    cutoff = SETTINGS.get('导出日期')
    source = json.loads((BOOK / '历史流水.json').read_text())
    ids = {r['id'] for r in source}
    duplicates = {key: edit['重复于'] for key,edit in CORRECTIONS.items() if edit.get('重复于')}
    kept = ids - duplicates.keys()
    unresolved = linked.keys() - kept
    if unresolved and scan_ids is None:
        scan_ids = {r['id'] for r in scan_rows(linked)}
    if (not set(duplicates) <= ids or not set(duplicates.values()) <= kept or
            not unresolved <= (scan_ids or set())):
        raise ValueError('重复项或奖励关联的流水不存在，请核对流水编号')
    if scan_ids and ids & scan_ids:
        raise ValueError('流水编号重复')
    for r in source:
        if r['id'] in duplicates:
            continue
        edit = CORRECTIONS.get(r['id'], {})
        suggestion = classify(r)
        if suggestion != r['分类']:
            r.update(原分类=r['分类'], 分类=suggestion)
        merchant = edit.get('商户')
        if merchant:
            r['商户'] = merchant
        reward = linked.get(r['id'])
        if '金额' in edit:
            value = amount(edit['金额'])
            if (reward is not None or not value.is_finite() or not 0 < value < 10**12 or
                    value != value.quantize(Decimal('.01'))):
                raise ValueError('修正金额应为正数且精确到分，银行奖励请在奖励记录中修正')
            r.update(原金额=r['金额'], 金额=format(value, '.2f'))
        basis = r
        if reward is not None:
            # Replacing a CNY export with a foreign receipt must not create a second
            # payment via a historical gap, even if the receipt changes the year.
            basis = r.copy()
            _apply_reward(r, reward)
        elif edit.get('到期入账') and r['类型'] == '收入':
            # 汇总使用交易日期做截止，未来收入仅到期后纳入。
            r.update(到期入账='是', 状态='已入账')
        elif cutoff and r['日期'] > cutoff and r['状态'] == '已入账':
            r['状态'] = '预记'
        apply_purpose(r, edit)
        yield r, basis


def history_rows(rewards=None):
    """Return effective export rows only, after duplicate and receipt checks."""
    for r, _ in _history_pairs(reward_links() if rewards is None else rewards):
        yield r


def scan_rows(rewards=None):
    """Keep the original transaction ID even when later evidence arrives."""
    rewards = reward_links() if rewards is None else rewards
    receipts = []
    linked = defaultdict(list)
    for source in sorted((BOOK / '流水').glob('*.json')):
        data = json.loads(source.read_text(encoding='utf-8'))
        if isinstance(data, list):
            data = dict(rows=data, sources=[dict(kind='image')])
        if data.get('supplementOf'):
            linked[data['transactionId']].append(data)
        else:
            receipts.append((source.stem, data))
    for stem, data in receipts:
        for i, item in enumerate(data['rows']):
            key = f'scan-{stem}-{i}'
            extra = linked[key]
            evidence = [s for record in [data, *extra] for s in record['sources']]
            pictures = sum(s['kind'] == 'image' for s in evidence)
            texts = len(evidence) - pictures
            label = '图文' if pictures and texts else '截图' if pictures else '文字'
            counts = [name for number, name in ((pictures, f'{pictures} 张图'), (texts, f'{texts} 条文字')) if number]
            batches = dict.fromkeys(s.get('batch') or s.get('day') or s.get('received', '')[:10]
                                    for s in evidence)
            received = '、'.join(filter(None, batches))
            origin = '收件 ' + received if received else stem[:10]
            provenance = ' · '.join([*counts, f'第 {i+1} 笔', origin])[:500]
            notes = list(dict.fromkeys(s['note'] for s in extra if s.get('note')))
            if notes:
                item['备注'] = ' · '.join(filter(None, [item.get('备注'), *notes]))[:500]
            if key in rewards:
                _apply_reward(item, rewards[key])
            apply_purpose(item, CORRECTIONS.get(key))
            yield dict(item, id=key, 来源=label, 定位=provenance)


def ledger_sources(rewards):
    scans = list(scan_rows(rewards))
    baseline, rows = [], []
    for row, basis in _history_pairs(rewards, {r['id'] for r in scans}):
        baseline.append(basis)
        rows.append(row)
    rows.extend(scans)
    return baseline, rows


def ledger_rows():
    _, rows = ledger_sources(reward_links())
    yield from rows


def annual(rows, historical, today):
    """从首笔开始逐年核算。年度数据只提供对照和投资细分，不重复加历史余额。"""
    refs, cutoff = periods(historical)
    groups = defaultdict(list)
    for r in rows:
        if r['状态'] == '已入账' and r['日期'] <= today:
            groups[r['币种'], max(cutoff, r['日期'][:4])].append(r)
    for year in refs:
        if year <= today[:4]:
            groups.setdefault(('CNY', year), [])
    cumulative = defaultdict(Decimal)
    portfolio = defaultdict(Decimal)
    for (currency, year), group in sorted(groups.items()):
        totals, invest = summarize(group)
        transfers = sum((contribution(r)[1] for r in group if reporting_kind(r) == '资金往来'), ZERO)
        ref = refs.get(year, {}) if currency == 'CNY' else {}
        gain = totals['投资年度']
        net = sum(totals.values(), ZERO)
        portfolio[currency] += gain
        cumulative[currency] += net
        if '投资' in ref and sum(map(amount, ref['投资'].values()), ZERO) == gain:
            invest = ref['投资']
        count = sum(r.get('来源') == '历史补充' for r in group)
        record = dict(年度=ref.get('年度', year), 年份=year, 币种=currency, **totals,
                      投资总计=portfolio[currency], 投资=invest, 资产总计=cumulative[currency],
                      当年结余=net, 资金往来净额=transfers, 笔数=len(group)-count, 补充项数=count)
        if ref:
            record['原始资产总计'] = ref.get('原始资产总计', ref.get('资产总计'))
        yield record


def consolidated(rows, quotes, today):
    """按每笔的原币金额换算成人民币，不改原始账本。"""
    converted, pending = [], []
    for r in rows:
        if r['状态'] != '已入账' or r['日期'] > today:
            continue
        if r['币种'] == 'CNY':
            converted.append(r)
            continue
        rates = quotes.get(r['日期'], {}).get('rates', {})
        with localcontext() as ctx:
            ctx.prec = 50
            manual = _manual_rate(r.get('汇率'))
            if manual:
                value = Decimal(r['金额']) * Decimal(manual)
            elif rates.get(r['币种']) and rates.get('CNY'):
                value = Decimal(r['金额']) * Decimal(rates['CNY']) / Decimal(rates[r['币种']])
            else:
                pending.append({k: r[k] for k in ('日期', '币种', '金额')})
                continue
            value = value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            converted.append(dict(r, 币种='CNY', 金额=str(value)))
    return converted, pending


def embed(template, historical):
    rewards = reward_links()
    source, rows = ledger_sources(rewards)
    adjustments, audit = reconcile(source, historical)
    all_rows = rows + adjustments
    if len({r['id'] for r in all_rows}) != len(all_rows):
        raise ValueError('流水编号重复')
    day = datetime.now(ZONE).date().isoformat()
    quotes = exchange_rates.load()
    projected, pending = consolidated(all_rows, quotes, day)
    if pending:
        print(f'注意，{len(pending)} 笔缺汇率，暂未计入人民币合计。请查看投资/待折算.json。')
    reports = {
        '重算结果': list(annual(projected, historical, day)),
        '分币种年报': list(annual(all_rows, historical, day)),
        '待折算': pending,
        '历史补充': adjustments,
        '历史核对': audit,
    }
    for name, data in reports.items():
        path = DATA / '投资' / (name + '.json')
        tmp = path.with_suffix('.tmp')
        tmp.write_text(json.dumps(data, ensure_ascii=False, default=float, indent=2)+'\n')
        tmp.replace(path)
    advice = BOOK / '建议.json'
    # An absent tag preserves older browser edits. An explicit empty string clears it.
    packed = [[r.get(k, None if k == '用途标记' else '') for k in FIELDS] for r in rows]
    bundle = dict(fields=FIELDS, rows=packed, investment=INVESTMENTS, fx=quotes,
                  transfers=TRANSFERS, refundReceipts=REFUND_RECEIPTS,
                  adjustments=adjustments, audit=audit, advice=json.loads(advice.read_text()) if advice.is_file() else {},
                  retired=[k for k,v in CORRECTIONS.items() if v.get('重复于')], rewards=rewards)
    compact = json.dumps(bundle,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    return template.replace('/*source-rows*/',compact)
