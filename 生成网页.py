from decimal import Decimal
from pathlib import Path
from html import escape
import json
import re

from 数据路径 import ROOT as root, DATA, DEMO, PAGE, SETTINGS, ZONE
if not (DATA / '设置.json').is_file():
    raise SystemExit('请先运行 python3 演示.py 或检查本地数据/设置.json')
art_path = DATA.name + '/卡面/'
styles = SETTINGS.get('卡面裁切', {})
categories = ['中国信用卡', '美国信用卡', '美国借记卡', '香港信用卡', '香港借记卡', '信用账户']

def source(item):
    links = {'官方条款': item['url']} if 'url' in item else {}
    links.update(item.get('feeSources', {}))
    if 'artSource' in item:
        links['官方卡面'] = item['artSource']
    return ''.join(f'<a href="{escape(url)}" target="_blank" rel="noopener noreferrer">{escape(title)} ↗</a>'
                   for title, url in links.items())

def account(item):
    rules = ''.join(f'<li>{escape(rule)}</li>' for rule in item['rules'])
    return f"""<section><strong>{item['name']} · {item['last4']}</strong>
    <p>月费 ${item['fee']} · 满足以下任一条件可免</p>
    <ul>{rules}</ul><p>{item['note']}</p>{source(item)}</section>"""

def annual_fee(item):
    if item['annualFee'] is None:
        return '待确认'
    if item['annualFee'] == 0:
        return '免收'
    return f"{item['feeCurrency']}{item['annualFee']:,}"

def credit(item):
    title = '主卡标准年费' if item['annualFee'] else '年费'
    rule = escape(item.get('feeRule', ''))
    note = escape(item.get('feeNote', ''))
    return f"""<section class="fee-info">
    <div><span>{title}</span><strong>{annual_fee(item)}</strong></div>
    <p class="fee-rule">{rule}</p><p>{note}</p>
    <div class="fee-links">{source(item)}</div></section>"""

def panel(item, kind):
    if 'accounts' in item:
        art = item['accounts'][0]['art']
    else:
        art = item['art']
    style = 'portrait' if item.get('portrait') else ''
    style += ' ' + styles.get(Path(art).stem, '')
    if Path(art).suffix:
        face = f"""<span class="face {Path(art).stem} {style}" style="background-image:url('{art_path}{art}')"></span>"""
    else:
        face = f'<span class="face {art} {style}">{escape(item["name"])}</span>'
    if 'accounts' in item:
        title = item['name']
        label = '　'.join(f"{a['currency']} •• {a['last4']}" for a in item['accounts'])
        content = credit(item) + ''.join(
            f'<section>{a["currency"]} •• {a["last4"]}<img class="subcard" src="{art_path}{a["art"]}" alt="{a["currency"]}卡面"></section>'
            for a in item['accounts'])
    elif kind == '信用账户':
        title = item['name']
        label = '每月 6 日检查还款'
        content = f"<section>{item['note']}</section>"
    elif 'checking' in item:
        title = item['checking']['name']
        label = f"支票 •• {item['checking']['last4']}　储蓄 •• {item['savings']['last4']}"
        content = account(item['checking']) + account(item['savings'])
    else:
        title = item['name']
        label = f"{item['network']}　•• {item['last4']}"
        content = credit(item)
    if 'design' in item:
        title += ' · ' + item['design'].split(' · ')[-1]
    return f"""<article data-kind="{kind}">
    <button class="tile" aria-haspopup="dialog">
    <span class="stage">{face}</span>
    <span class="caption"><small>{item['bank']}</small><strong>{title}</strong>
    <span class="number">{label}</span></span><span class="arrow" aria-hidden="true">↗</span></button>
    <template>{content}</template></article>"""

def build_checks(groups):
    tasks = []
    for kind, group in groups.items():
        for item in group:
            hk = kind.startswith('香港')
            art = Path(item['art']).stem if 'art' in item else Path(item['accounts'][0]['art']).stem
            if kind == '美国借记卡':
                for key in ('checking', 'savings'):
                    acct = item[key]
                    tasks.append(['月费', acct['last4'], item['bank'] + ' · ' + acct['name'] + ' ' + acct['last4'], ' 或 '.join(acct['rules']), False, acct.get('defaultChecked', False), '美国账户月费', art])
            elif kind == '香港借记卡':
                tasks.append(['年费', item['last4'], item['bank'] + ' · ' + item['name'] + ' ' + item['last4'], '借记卡 · 当前免年费', True, item['annualFee'] == 0, '香港年费', art])
            elif kind == '信用账户':
                tasks.append(['还款', item['art'], item['name'], item['note'], False, False, '信用账户', art])
            elif kind.endswith('信用卡'):
                title = item['bank'] + ' · ' + item['name']
                accounts = item.get('accounts', [item])
                for acct in accounts:
                    label = f"{title} · {acct['currency']} {acct['last4']}" if 'currency' in acct else f"{title} {acct['last4']}"
                    region = '内地信用卡' if kind == '中国信用卡' else kind
                    tasks.append(['还款', acct['last4'], label, '确认已还清或本期无需还款', hk, False, region, Path(acct['art']).stem])
                if kind != '美国信用卡':
                    suffix = ' / '.join(a['last4'] for a in accounts)
                    hint = '免收年费' if item['annualFee'] == 0 else annual_fee(item) + ' / 年 · ' + item.get('feeRule', '核对减免条件')
                    tasks.append(['年费', suffix, title + ' ' + suffix, hint, hk, item['annualFee'] == 0, '香港年费' if hk else '内地信用卡年费', art])
    for task in tasks:
        task.append(SETTINGS.get('美国时区','America/Los_Angeles') if task[6].startswith('美国') else
                    'Asia/Hong_Kong' if task[4] else 'Asia/Shanghai')
    return tasks


groups = {kind: json.loads((DATA / kind / '卡片.json').read_text()) for kind in categories}
cards = ''.join(panel(item, kind) for kind, group in groups.items() for item in group)
counts = {'全部': sum(map(len, groups.values())), **{kind: len(group) for kind, group in groups.items()}}
buttons = ''.join(f'<button data-kind="{kind}">{kind} <span>{count}</span></button>' for kind,count in counts.items())
template = (root / '模板.html').read_text()
template = template.replace('/*motion-css*/', (root / '动效.css').read_text())
template = template.replace('/*motion-js*/', (root / '动效.js').read_text())
template = template.replace('/*gallery-css*/', (root / '展台.css').read_text())
template = template.replace('/*gallery-js*/', (root / '展台.js').read_text())
template = template.replace('/*product-css*/', (root/'产品.css').read_text()+'\n'+(root/'导航.css').read_text())
config = dict(book=ZONE.key,us=SETTINGS.get('美国时区','America/Los_Angeles'),
              hkStart=SETTINGS.get('香港年费开始',''), demo=DEMO, pointsDate=SETTINGS.get('积分核对',SETTINGS.get('导出日期','')),
              planDate=SETTINGS.get('产品核对',''),cardDate=SETTINGS.get('卡费核对',''),art=art_path)
template = template.replace('/*app-config*/',json.dumps(config,ensure_ascii=False).replace('<',r'\u003c'))
template = template.replace('/*time-js*/',(root/'时间.js').read_text())

def plan_catalog():
    directory = DATA / '待办卡'
    ids = set()
    products = []
    for file in sorted(directory.glob('[0-9]*.json')):
        for row in json.loads(file.read_text()):
            key = row['id']
            if key in ids or not re.fullmatch(r'[a-z0-9-]+', key):
                raise ValueError(f"产品编号重复或无效 {key}")
            ids.add(key)
            if row['kind'] not in ('credit', 'debit', 'business') or not isinstance(row['fee'], (int, float)):
                raise ValueError(f"产品类型或费用无效 {key}")
            if not all(row[k] for k in ('name','issuer','category','earn','pitch','benefits','watch','fit')):
                raise ValueError(f"产品介绍不完整 {key}")
            if not all(url.startswith('https://') for url in [row['url'], *row.get('sources', {}).values()]):
                raise ValueError(f"产品链接无效 {key}")
            product = {k: v for k, v in row.items() if k != 'imageUrl'}
            for ext in ('png', 'webp', 'jpg'):
                art = directory / '卡面' / f'{key}.{ext}'
                if art.is_file():
                    product['art'] = art.relative_to(root).as_posix()
                    break
            products.append(product)
    priority = SETTINGS.get('开卡清单', [p['id'] for p in products[:2]] if DEMO else [])
    missing = set(priority) - ids
    if missing:
        raise ValueError(f"重点卡缺失 {missing}")
    products.sort(key=lambda p: priority.index(p['id']) if p['id'] in priority else
                  10 + (0 if p['issuer'] == 'Chase' else 1) + {'credit':0, 'debit':2, 'business':4}[p['kind']])
    held = [{'id':'held-'+card['last4'], 'label':card['bank']+' · '+card['name']+' '+card['last4']}
            for card in groups['美国信用卡']]
    return json.dumps(dict(products=products, priority=priority, held=held),
                      ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')

plan_dir = root / '待办卡'
template = template.replace('<!--plan-panel-->', (plan_dir / '页面.html').read_text())
template = template.replace('/*plan-css*/', (plan_dir / '样式.css').read_text())
template = template.replace('/*plan-js*/', (plan_dir / '规划.js').read_text().replace('/*catalog*/', plan_catalog()))

points_dir = root / '积分'
accounts = json.loads((DATA / '积分' / '账户.json').read_text())
for item in accounts:
    policy = json.loads((DATA / '积分' / (item['id'] + '.json')).read_text())
    if item['id'] != policy['id'] or not all(policy.get(k) for k in ('validity', 'spend', 'sources')):
        raise ValueError(f"积分规则不完整 {item['id']}")
    item.update(policy)
points_data = json.dumps(accounts, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
template = template.replace('<!--points-panel-->', (points_dir / '页面.html').read_text())
template = template.replace('/*points-css*/', (points_dir / '样式.css').read_text())
template = template.replace('/*points-js*/', (points_dir / '积分.js').read_text().replace('/*pointdata*/', points_data))


def recalculate(rows):
    assets = Decimal(0)
    gains = Decimal(0)
    for row in rows:
        annual = sum(row['投资'].values(), Decimal(0)) if '投资' in row else row['投资年度']
        gains += annual or 0
        assets += (row['收入年度'] or 0) + row['支出年度'] + (annual or 0)
        yield {**row, '投资年度': annual, '投资总计': gains if annual is not None else None,
               '原始资产总计': row['资产总计'], '资产总计': assets}


def reward_summary():
    rewards = json.loads((DATA / '薅羊毛/银行奖励.json').read_text(), parse_float=Decimal)
    estimated = confirmed = withheld = Decimal(0)
    rows = []
    for reward in rewards:
        gross = reward.get('税前', reward.get('预计税前'))
        rate = reward['扣税百分比']
        received = reward['确认到账']
        tax = None
        note = '税前金额与扣税情况未提供'
        if gross is not None and rate is not None:
            tax = (Decimal(gross) * rate / 100).quantize(Decimal('0.01'))
            withheld += tax
            note = f'税前 ${gross:,.2f} · 扣税 {rate}%（${tax:,.2f}）'
        if received is None:
            if tax is None:
                raise ValueError(f"{reward['银行']} 缺少推算到账所需的数据")
            amount = gross - tax
            estimated += amount
            status = '推算到账'
        else:
            amount = received
            confirmed += amount
            status = '确认到账'
        if reward.get('预扣税状态'):
            note += ' · ' + escape(reward['预扣税状态'])
        date = escape(reward.get('到账日期', ''))
        rows.append(f'<div class="bonusRow" data-amount="{amount}" data-confirmed="{str(received is not None).lower()}"><div><strong>{escape(reward["银行"])}</strong><p>{date}</p><p>{note}</p></div>'
                    f'<div><b class="gain">${amount:,.2f}</b><small>{status}</small></div></div>')
    totals = [('已到账合计', confirmed), ('已知预扣税', withheld)]
    if estimated:
        totals.append(('推算到账', estimated))
    boxes = ''.join(f'<div class="box"><small>{name}</small><b>${value:,.2f}</b></div>' for name,value in totals)
    return '<div class="stats" style="grid-template-columns:1fr 1fr">' + boxes + '</div><div class="box">' + ''.join(rows) + '</div>'


from 账本 import embed
template = template.replace('<!--rewards-->', reward_summary())
original = json.loads((DATA / '投资/年度数据.json').read_text(), parse_float=Decimal)
history = list(recalculate(original))
data = json.dumps(history, ensure_ascii=False, default=float, indent=2)
template = embed(template, history)
template = template.replace('/*checks*/', json.dumps(build_checks(groups), ensure_ascii=False).replace('<', r'\u003c'))
page = template.replace('<!--buttons-->', buttons).replace('<!--cards-->', cards)
page = page.replace('/*history*/', data.replace('<', r'\u003c'))
tmp = PAGE.with_suffix('.html.tmp')
tmp.write_text(page,encoding='utf-8')
tmp.chmod(0o600)
tmp.replace(PAGE)
print('已构建', PAGE.name, '·', DATA.name)
