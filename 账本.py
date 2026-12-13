"""从同一份原币流水和独立的历史补充项生成明细与各年报表。"""
from collections import defaultdict
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
from pathlib import Path
import json

from 数据路径 import DATA, SETTINGS, ZONE
from 日常记账.分类 import CORRECTIONS, classify
from 日常记账.对账 import INVESTMENTS, ZERO, amount, periods, reconcile, summarize
from 日常记账 import 汇率

ROOT = Path(__file__).resolve().parent
BOOK = DATA / '日常记账'
UI = ROOT / '日常记账'
FIELDS = 'id 日期 类型 分类 备注 金额 币种 渠道 商户 状态 来源 定位 原分类 汇率 时区'.split()


def history_rows():
    """只取导出底稿。导出时的未来款项须人工确认，不按日期自动记为实付。"""
    cutoff = SETTINGS.get('导出日期')
    for r in json.loads((BOOK / '历史流水.json').read_text()):
        suggestion = classify(r)
        if suggestion != r['分类']:
            r.update(原分类=r['分类'], 分类=suggestion)
        merchant = CORRECTIONS.get(r['id'], {}).get('商户')
        if merchant:
            r['商户'] = merchant
        if cutoff and r['日期'] > cutoff and r['状态'] == '已入账':
            r['状态'] = '预记'
        yield r


def scan_rows():
    for source in sorted((BOOK / '流水').glob('*.json')):
        for i, item in enumerate(json.loads(source.read_text())):
            yield dict(item, id=f'scan-{source.stem}-{i}', 来源='截图', 定位=f'{source.stem[:10]} · 第 {i+1} 笔')


def ledger_rows():
    yield from history_rows()
    yield from scan_rows()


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
                      当年结余=net, 笔数=len(group)-count, 补充项数=count)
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
            if r.get('汇率'):
                value = Decimal(r['金额']) * Decimal(r['汇率'])
            elif rates.get(r['币种']) and rates.get('CNY'):
                value = Decimal(r['金额']) * Decimal(rates['CNY']) / Decimal(rates[r['币种']])
            else:
                pending.append({k: r[k] for k in ('日期', '币种', '金额')})
                continue
            value = value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            converted.append(dict(r, 币种='CNY', 金额=str(value)))
    return converted, pending


def embed(template, historical):
    source = list(history_rows())
    rows = source + list(scan_rows())
    adjustments, audit = reconcile(source, historical)
    all_rows = rows + adjustments
    if len({r['id'] for r in all_rows}) != len(all_rows):
        raise ValueError('流水编号重复')
    day = datetime.now(ZONE).date().isoformat()
    quotes = 汇率.load()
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
    bundle = dict(fields=FIELDS, rows=[[r.get(k,'') for k in FIELDS] for r in rows], investment=INVESTMENTS, fx=quotes,
                  adjustments=adjustments, audit=audit, advice=json.loads(advice.read_text()) if advice.is_file() else {},
                  rewards=json.loads((DATA/'薅羊毛/银行奖励.json').read_text()))
    compact = json.dumps(bundle,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    css = '\n'.join((UI / name).read_text() for name in ('总览.css','明细.css'))
    js = (UI / '账本.js').read_text()
    for marker, name in [('ledger-ui','明细.js'), ('rate-service','汇率.js'), ('insights-ui','洞察.js')]:
        slot = f'/*{marker}*/'
        if slot in js:
            js = js.replace(slot, (UI / name).read_text())
    return template.replace('/*finance-css*/',css).replace('/*finance-js*/',js).replace('/*source-rows*/',compact)
