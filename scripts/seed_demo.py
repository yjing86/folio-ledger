"""从零生成虚构账本。脚本只写入新的空目录，不读取其他账本或网络数据。"""
import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from random import Random
from zoneinfo import ZoneInfo


def save(directory, name, value):
    path = directory / name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('x', encoding='utf-8') as fp:
        if path.suffix == '.json':
            json.dump(value, fp, ensure_ascii=False, indent=2)
            fp.write('\n')
        else:
            fp.write(value)


def face(title, color, glow, suffix):
    """原创示意图。没有卡号、真实银行商标或第三方字体。"""
    curves = ''.join(
        f'<path d="M-10 {305+i*5} Q180 {401-i*7} 322 {207-i*3} T680 {106+i*8}"/>'
        for i in range(24)
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="634" height="400" viewBox="0 0 634 400">
<defs>
  <radialGradient id="light" cx="95%" cy="8%" r="92%">
    <stop stop-color="{glow}"/><stop offset="1" stop-color="{color}"/>
  </radialGradient>
  <linearGradient id="metal" x2="1" y2="1">
    <stop stop-color="#fef8da"/><stop offset=".45" stop-color="#c4aa83"/>
    <stop offset="1" stop-color="#fff4b8"/>
  </linearGradient>
</defs>
<rect width="634" height="400" rx="30" fill="url(#light)"/>
<g stroke="#fff" stroke-opacity=".24" fill="none">{curves}</g>
<rect x="45" y="150" width="76" height="61" rx="12" fill="url(#metal)"/>
<path d="M45 170h24v-20m28 0v20h24m0 20H97v21m-28 0v-21H45" fill="none" stroke="#5e523b" opacity=".6"/>
<g fill="white" font-family="sans-serif">
  <text x="45" y="73" font-weight="600" font-size="34">{title}</text>
  <text x="591" y="69" text-anchor="end" letter-spacing="5" font-size="18">DEMO</text>
  <text x="45" y="350" letter-spacing="2" font-size="23">Example Bank</text>
  <text x="591" y="350" text-anchor="end" letter-spacing="5" font-size="24">•• {suffix}</text>
</g>
</svg>'''


def wallet(directory):
    # 一个账户示范一种操作情况。所有金额及规则均为虚构。
    cards = [
        ('中国信用卡', 'Dawn', '晨光卡', '#532358', '#e7958e', 60, '¥'),
        ('美国信用卡', 'Wave', '波澜卡', '#102968', '#42b8f3', 0, '$'),
        ('美国借记卡', 'Pine', '青松借记卡', '#073d47', '#52caa8', 0, '$'),
        ('香港信用卡', 'Orbit', '环游卡', '#3d2c80', '#aa99f6', 80, 'HK$'),
        ('香港借记卡', 'Sand', '沙丘借记卡', '#69321c', '#f8b15d', 0, 'HK$'),
        ('信用账户', 'Slate', '月结账户', '#212637', '#7283a1', 0, '¥'),
    ]
    for i, (kind, title, name, color, glow, fee, unit) in enumerate(cards):
        suffix = f'{i:04d}'
        art = f'sample-{title.lower()}.svg'
        save(directory, f'卡面/{art}', face(title, color, glow, suffix))
        item = dict(bank='Example Bank', name=name, art=art, last4=suffix, network='Demo',
                    annualFee=fee, feeCurrency=unit, feeNote='虚构卡片，仅演示费用核对。',
                    feeRule='每年消费 6 次可免年费' if fee else '免年费')
        if kind == '美国借记卡':
            item['checking'] = dict(name='示例支票账户', last4=suffix, fee=5,
                                    rules=['本月入账一笔工资', '月均余额达到 $300'],
                                    note='按账单周期查看入账记录。')
            item['savings'] = dict(name='示例储蓄账户', last4='0006', fee=0,
                                   rules=['自动免月费'], note='无需手动核对。', defaultChecked=True)
        elif kind == '信用账户':
            item['note'] = '确认上期账单已结清。'
        save(directory, f'{kind}/卡片.json', [item])


def catalog(directory):
    offers = [
        ('sample-first', '日常卡', 'credit', '日常返现', 0, '每月前 $400 的餐饮消费返现 2%。',
         ['其余消费返现 1%', '返现可抵扣账单'], '适合希望简化餐饮记账的人。'),
        ('sample-second', '远行卡', 'credit', '旅行积分', 75, '每消费 $1 获得 1 积分，旅行消费获得 3 积分。',
         ['每年 $40 旅行额度', '外币消费不收附加费'], '适合有规律出行且能用完旅行额度的人。'),
        ('sample-third', '自在支票账户', 'debit', '日常支付', 5, '每月收到一笔工资可免当月账户费。',
         ['电子对账单', '可设置自动储蓄'], '适合按月接收工资的人。'),
        ('sample-fourth', '工作室卡', 'business', '经营支出', 125, '办公用品消费每 $1 获得 2 积分。',
         ['按部门归集费用', '可导出月度报告'], '适合管理团队支出的工作室。'),
    ]
    products = [
        dict(id=code, name=name, kind=kind, category=category, issuer='Example Bank', fee=fee,
             pitch='虚构示例 · '+benefits[0], earn=earn, benefits=benefits, fit=fit,
             watch='仅供体验对比与规划功能，产品及条款均为虚构。', url='https://example.org/')
        for code, name, kind, category, fee, earn, benefits, fit in offers
    ]
    save(directory, '待办卡/01-样例.json', products)


def programs(directory, today):
    accounts = []
    examples = [
        ('sampleair', '航空', '晴空航空', '飞行里程', 'AIR', '#345be2', '里程', 6200, 30),
        ('sampleinn', '酒店', '林间旅馆', '常住礼遇', 'INN', '#078579', '积分', 12500, 160),
        ('sampleclub', '银行', 'Example Bank', '消费奖励', 'EB', '#8154ce', '积分', 980, None),
    ]
    for code, kind, name, program, tag, color, unit, amount, days in examples:
        lots = []
        if days:
            lots.append(dict(date=(today + timedelta(days=days)).isoformat(), amount=amount,
                             estimate=False, done=False, source='演示批次'))
        accounts.append(dict(id=code, type=kind, name=name, program=program, code=tag, color=color,
                             unit=unit, balance=amount, lots=lots, updated=today.isoformat(),
                             note='本账户及兑换规则为虚构示例。'))
        save(directory, f'积分/{code}.json', dict(
            id=code, term='逐批到期', rule='按批次登记到期日。', tip='可试算相同商品的现金价与兑换成本。',
            validity=['在到期提醒中核对每批数量与使用日期。'],
            spend=['比较兑换时需另付的费用，再决定是否使用积分。'],
            sources={'虚构计划 · 示例域名': 'https://example.org/'}))
    save(directory, '积分/账户.json', accounts)


def transactions(directory, today):
    rows = []
    rng = Random(42)
    zones = {'CNY': 'Asia/Shanghai', 'USD': 'America/Los_Angeles', 'HKD': 'Asia/Hong_Kong'}
    latest = {key: datetime.now(ZoneInfo(zone)).date() for key, zone in zones.items()}
    # 模拟外币交易手填结算汇率，无需联网即可展示人民币合计。
    rates = {'USD': '7', 'HKD': '0.9'}

    def add(day, category, cents, merchant, kind='支出', currency='CNY', status='已入账', note=''):
        if day > latest[currency] and status == '已入账':
            return
        rows.append(dict(id=f'demo-{len(rows)+1}', 日期=day.isoformat(), 类型=kind, 分类=category,
                         金额=f'{cents//100}.{cents%100:02d}', 币种=currency, 汇率=rates.get(currency, ''),
                         状态=status, 商户=merchant, 渠道='示例账户', 来源='演示', 定位='虚构流水',
                         时区=zones[currency], 备注=note))

    history = []
    cumulative = 0
    gains = 0
    for year in range(2024, today.year + 1):
        for month in range(1, 13):
            first = date(year, month, 1)
            if first > today:
                break
            add(first, '工资', (8700 + 350*(year-2024))*100, '示例工作室', '收入')
            add(first, '住房', 325000, '公寓租金')
            add(first.replace(day=2), '交通', 13500, '通勤月票')
            add(first.replace(day=5), '数字订阅', 2900, '云端空间')
            for d in (3, 6, 10, 13, 16, 20, 24, 27):
                add(first.replace(day=d), '餐饮', rng.randrange(5300, 17600), '邻里餐厅')
            add(first.replace(day=9), '日用品', rng.randrange(12800, 28900), '社区超市')
            add(first.replace(day=15), '娱乐', rng.randrange(3900, 14800), '周末剧场')
            add(first.replace(day=22), '理财', rng.randrange(1500, 9800), '模拟基金', '收入')
            if month % 3 == 0:
                add(first.replace(day=12), '旅行', rng.randrange(55000, 195000), '周边短途游')
            if year >= 2026:
                add(first.replace(day=7), '数字订阅', 695, '声音杂志', currency='USD')
                add(first.replace(day=11), '餐饮', 6500, '港湾茶室', currency='HKD')
        if year >= 2026:
            continue
        period = [r for r in rows if r['日期'].startswith(str(year))]
        income = sum(Decimal(r['金额']) for r in period if r['分类'] == '工资')
        expense = -sum(Decimal(r['金额']) for r in period if r['类型'] == '支出')
        gain = sum(Decimal(r['金额']) for r in period if r['分类'] == '理财')
        if year == 2025:
            expense -= Decimal('12.50')  # 展示原始年度统计与流水不一致时的历史补充项。
        gains += gain
        cumulative += income + expense + gain
        history.append(dict(年度=str(year), 收入年度=float(income), 支出年度=float(expense),
                            投资年度=float(gain), 投资={'模拟基金': float(gain)},
                            投资总计=float(gains), 资产总计=float(cumulative)))

    add(latest['USD'], '银行奖励', 10000, 'Example Bank', '收入', currency='USD')
    reward_id=rows[-1]['id']
    add(latest['USD'], '餐饮', 825, '路口咖啡', currency='USD')
    add(today, '日用品', 3400, '社区超市')
    add(today, '日用品', 650, '社区超市', '退款')
    add(today, '交通', 1200, '示例停车场', status='待确认')
    add(today+timedelta(days=9), '通信', 4500, '月度话费', status='预记')
    save(directory, '投资/年度数据.json', history)
    save(directory, '日常记账/历史流水.json', rows)
    save(directory, '薅羊毛/银行奖励.json', [
        dict(银行='Example Bank', 项目='开户奖励', 到账日期=latest['USD'].isoformat(), 币种='USD', 税前=100,
             扣税百分比=0, 确认到账=100, 关联流水=reward_id, 汇率='7')
    ])


def generate(directory):
    """初始化空目录，重复运行不会改动已有数据。"""
    directory = Path(directory)
    if directory.is_symlink() or (directory.exists() and (not directory.is_dir() or any(directory.iterdir()))):
        raise FileExistsError('目标目录非空或不可用，为保护现有数据，未生成演示文件。')
    directory.mkdir(parents=True, exist_ok=True)
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date()
    wallet(directory)
    catalog(directory)
    programs(directory, today)
    transactions(directory, today)
    save(directory, '设置.json', {'导出日期': today.isoformat(), '账本时区': 'Asia/Shanghai', '演示': True})
    return directory


if __name__ == '__main__':
    try:
        from folio.config import DEMO_DATA
        print('已生成虚构数据', generate(DEMO_DATA))
    except FileExistsError as exc:
        raise SystemExit(str(exc))
