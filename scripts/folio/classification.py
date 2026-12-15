"""Suggest categories from source labels and notes without modifying the original ledger."""
import json
import re
from collections import Counter
from decimal import Decimal

from .config import DATA, SETTINGS

BASE = DATA / '日常记账'
OVERRIDES = SETTINGS.get('分类修正', {})
CORRECTIONS = SETTINGS.get('单笔修正', {})


def classify(r):
    """Return a category only. Keep all transaction details and source evidence intact."""
    explicit = CORRECTIONS.get(r.get('id'), {}).get('分类')
    if explicit:
        return explicit
    old = r['分类']
    note = re.sub(r'\s+', '', r.get('备注', '')).casefold()
    # Only exact descriptions identify internal movements. A generic transfer
    # can pay for goods, and a redemption can include realized earnings.
    if old in ('其他', '其它', '转账', '理财', '投资', '其他收入', '其他支出'):
        if note in ('本人账户互转', '本人账户间转账', '自己账户互转', '内部转账', '换汇本金'):
            return '账户转账'
        if note in ('信用卡还款', '还信用卡', '偿还本人信用卡'):
            return '信用卡还款'
        if note in ('投资本金', '理财本金', '基金申购', '基金买入', '股票买入', '理财申购',
                    '银证转账', '买入基金', '买入股票', '买入理财', '赎回本金', '本金赎回'):
            return '投资本金'
    if not note or old == '投资亏损':
        return old
    if old == '理财':
        if r['类型']=='收入' and r['日期'].startswith('2026-'):
            return OVERRIDES.get(old,{}).get(note,old)
        return old
    if note in OVERRIDES.get(old,{}):
        return OVERRIDES[old][note]
    if r['类型'] == '收入':
        if re.fullmatch('押金|退押金|押金退回|退还押金', note):
            return '押金退回'
        if re.fullmatch('父母生活费|父母给的生活费|家庭支持', note):
            return '家庭支持'
        if old == '公积金' or re.fullmatch('公积金|(?:提取|提现)公积金|公积金(?:提取|提现)', note):
            return '公积金提取'
        for pattern, label in [
            ('报销', '报销'), ('公积金', '公积金'), ('失业金', '失业金'),
            ('补贴|^房补$|^餐补$', '补贴'), ('红包', '红包'),
            ('返现|返利', '返现奖励'), ('退款|退费|退货|退卡|回款', '退款回款'),
            ('^退税$', '退税'), ('奖学金', '奖学金'), ('理赔|赔偿', '赔偿理赔'),
        ]:
            if re.search(pattern, note):
                return label
        return old
    if r['类型'] != '支出':
        return old
    if '签证费' in note or (old == '学习' and re.search('签证|逗留签|护照', note)):
        return '证件签证'
    if old == '学习' and '学费' in note:
        return '学费'
    if old == '住房':
        if '押金' in note:
            return '住房押金'
        if re.search('酒店|民宿|汉庭|锦江之星|如家|喜来登|亚朵|全季|万豪|格林豪泰|^万怡$|^美居$', note):
            return '酒店'
    if old == '医疗' and re.search('保险|医保|重疾险|意外险|医疗险|重大疾病', note):
        return '保险'
    if old == '交通' and '机票' in note:
        return '机票'
    if old in {'居家', '虚拟'} and re.search('giftcard|礼品卡|京东e卡|天猫超市卡', note):
        return '礼品卡'
    # A stored-value top-up does not establish what was bought later.
    if old in {'餐饮', '交通', '虚拟'} and re.fullmatch(r'(?:uber|lyft|星巴克|瑞幸|滴滴)(?:钱包|余额)?充值', note):
        return '预付充值'
    if old == '虚拟':
        if re.fullmatch(r'(?:chatgpt|gpt|claude|icloud|spotify|netflix|youtube|applemusic)(?:plus|pro|会员|订阅)?', note):
            return '数字订阅'
        if note in {'hkid','护照','签证费'}:
            return '证件签证'
        if re.search('话费|电话卡|网费|宽带|^流量$', note):
            return '通信'
        if re.search('音乐会员|视频会员|云盘会员|数字订阅',note):
            return '数字订阅'
    return old


def report(rows):
    report_counts, report_amounts = Counter(), Counter()
    by_year = Counter()
    for row in rows:
        category = classify(row)
        if category == row['分类']:
            continue
        by_year[row['日期'][:4]] += 1
        key = row['类型'], row['分类'], category
        report_counts[key] += 1
        report_amounts[key] += Decimal(row['金额'])
    return {
        '范围': '全部鲨鱼记账原始明细，含未来日期。按原收支方向汇总，未应用网页手动修改。',
        '币种': 'CNY', '总笔数': len(rows), '建议调整笔数': sum(by_year.values()),
        '逐年调整笔数': dict(sorted(by_year.items())),
        '逐类调整': [
            dict(类型=k[0], 原分类=k[1], 建议分类=k[2], 笔数=report_counts[k], 金额=format(report_amounts[k], '.2f'))
            for k in sorted(report_counts)
        ]
    }


if __name__ == '__main__':
    history = json.loads((BASE / '历史流水.json').read_text(encoding='utf-8'))
    summary = report(history)
    (BASE / '分类核对.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('已核对', summary['总笔数'], '笔，建议重分类', summary['建议调整笔数'], '笔。')
