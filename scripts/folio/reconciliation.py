"""年度对账和收支口径。补充项源自原始导出与历史年报，后加流水不会反向冲销。"""
from collections import defaultdict
from decimal import Decimal
import re

INVESTMENTS = ['理财', '投资收益', '投资亏损', '银行收益']
# Keep cash direction in the source ledger. These labels only affect reporting.
TRANSFERS = ('家庭支持', '父母生活费', '公积金', '公积金提现', '公积金提取', '住房公积金提取',
             '押金', '住房押金', '押金退回', '退押金', '保证金', '保证金退回', '借出款', '借款收回',
             '代垫款', '代垫收回', '待报销', '报销', '报销到账', '账户转账', '内部转账',
             '预付充值', '礼品卡充值', '本人账户互转', '信用卡还款', '自己的账户转账',
             '投资本金', '投资转入', '投资转出', '理财本金', '基金申购', '基金买入',
             '股票买入', '理财申购', '银证转账', '赎回本金', '本金赎回', '换汇本金')
REFUND_RECEIPTS = ('退款回款', '购物退款')
KEYS = ('收入年度', '支出年度', '投资年度')
ZERO = Decimal(0)


def amount(value):
    return Decimal(str(value or 0))


def money(value):
    if value != value.quantize(Decimal('0.01')):
        raise ValueError('年报和历史记录的金额须精确到分')
    return format(value or ZERO, '.2f')


def year_key(label):
    """整段早期记录用截止年度归组，底稿中的原交易日期不变。"""
    match = re.fullmatch(r'(\d{4})\s*(年以前)?', str(label))
    if not match:
        raise ValueError(f'无效年报年度 {label}')
    return str(int(match[1]) - int(bool(match[2])))


def periods(references):
    refs = {year_key(r['年度']): r for r in references}
    if len(refs) != len(references):
        raise ValueError('历史年报年度重复')
    cutoff = next((year for year, r in refs.items() if '以前' in str(r['年度'])), '')
    if cutoff and min(refs) != cutoff:
        raise ValueError('历史年报期间重叠')
    return refs, cutoff


def contribution(row):
    """计算对当年结余的有符号贡献，金额本身总是非负数。"""
    value = amount(row['金额'])
    if row['类型'] == '退款':
        return '支出年度', value
    if row['类型'] == '收入冲减':
        return '收入年度', -value
    if row['分类'] in INVESTMENTS:
        return '投资年度', value if row['类型'] == '收入' else -value
    if row['类型'] == '收入':
        return '收入年度', value
    if row['类型'] == '支出':
        return '支出年度', -value
    raise ValueError('无法识别流水方向')


def reporting_kind(row):
    if row['分类'] in TRANSFERS:
        return '资金往来'
    if row['类型'] == '收入' and row['分类'] in REFUND_RECEIPTS:
        return '退款'
    return row['类型']


def summarize(group, *, original=False):
    totals = dict.fromkeys(KEYS, ZERO)
    investments = defaultdict(Decimal)
    for row in group:
        if not original:
            kind = reporting_kind(row)
            if kind == '资金往来':
                continue
            if kind != row['类型']:
                row = dict(row, 类型=kind)
        key, value = contribution(row)
        totals[key] += value
        if key == '投资年度':
            investments[row['分类']] += value
    return totals, dict(investments)


def supplement(year, label, key, delta, base, goal):
    code, direction, category = {
        '收入年度': ('income', '收入' if delta > 0 else '收入冲减', '历史补充'),
        '支出年度': ('expense', '退款' if delta > 0 else '支出', '历史补充'),
        '投资年度': ('investment', '收入' if delta > 0 else '支出', '投资收益' if delta > 0 else '投资亏损'),
    }[key]
    # 只保存年度。没有发生日的金额不进入任何月份或日常预算。
    return dict(id=f'adj-{year}-{code}', 年度=year, 日期=year, 项目=key, 差额=money(delta),
                币种='CNY', 金额=money(abs(delta)), 类型=direction, 分类=category,
                来源='历史补充', 状态='已入账', 备注=f'{key[:2]}补充 · 年报 {money(goal)} 减明细 {money(base)}',
                定位=f'年度数据 · {label} · {key}', 商户='', 渠道='', 汇率='', 原分类='', 时区='')


def reconcile(source, references):
    """只使用导出底稿，不含后续的手动数据、截图或上次生成的补充。"""
    refs, cutoff = periods(references)
    by_year = defaultdict(list)
    for r in source:
        if r['状态'] == '已入账' and r['币种'] == 'CNY' and r.get('来源') != '历史补充':
            by_year[max(cutoff, r['日期'][:4])].append(r)
    adjustments, audit = [], []
    for year, ref in sorted(refs.items()):
        group = by_year[year]
        # Always compare like with like. Excluding a transfer from just the
        # imported side would silently add it back as a historical adjustment.
        base, _ = summarize(group, original=True)
        # 未提供的字段沿用实际明细，不为未知值补零或强制冲销。
        goal = {k: amount(ref[k]) if ref.get(k) is not None else base[k] for k in KEYS}
        if '投资' in ref:
            goal['投资年度'] = sum(map(amount, ref['投资'].values()), ZERO)
        diff = {k: goal[k] - base[k] for k in KEYS}
        items = [supplement(year, ref['年度'], k, diff[k], base[k], goal[k]) for k in KEYS if diff[k]]
        if summarize(group + items, original=True)[0] != goal:
            raise ValueError(f'{year} 年补充项未能对齐年报')
        adjustments.extend(items)
        audit.append(dict(年度=ref['年度'], 年份=year, 笔数=len(group), 提示='',
                          明细={k: money(v) for k,v in base.items()},
                          年报={k: money(v) for k,v in goal.items()},
                          补充={k: money(v) for k,v in diff.items()}))
    # 上年缺少投资且次年年初有同额投资，仅提示可能跨期，不更改任何原始记录。
    index = {row['年份']: row for row in audit}
    for row in audit:
        gap = amount(row['补充']['投资年度'])
        if not gap:
            continue
        following = str(int(row['年份']) + 1)
        for r in by_year[following]:
            if r['日期'][5:] <= '01-07' and contribution(r) == ('投资年度', gap):
                note = (f"{r['日期']} 的投资记录 {money(gap)} 元与 {row['年份']} 年投资差额相同，"
                        "可能跨期重复。按原年报补齐，保留流水原日期，待核实。")
                row['提示'] = note
                if following in index:
                    index[following]['提示'] = note
                break
    return adjustments, audit
