from decimal import Decimal
from pathlib import Path
import argparse
import json
import os
import re
import sys

args = argparse.ArgumentParser(description='Build a standalone Orbit dashboard.')
args.add_argument('--demo', action='store_true', help='Use only the synthetic dataset.')
args.add_argument('--page-only', action='store_true', help='Rebuild the page without replacing saved reports.')
args.add_argument('--snapshot', action='store_true', help='Pipe the local model to a trusted local process. No page or reports.')
options = args.parse_args()
if options.snapshot and (options.page_only or sys.stdout.isatty()):
    args.error('--snapshot is for a local pipe only and cannot be combined with --page-only')
if options.demo:
    os.environ['FOLIO_DEMO'] = '1'

from folio.assets import asset_data
from folio.wallet import panel, build_checks, valid_url, reminder_id, link_wallet_debits
from folio.render import render, script_data, write_private
from folio.config import ROOT as root, SRC, DATA, DEMO, PAGE, SETTINGS, ZONE
if DEMO and not (DATA / '设置.json').exists():
    from seed_demo import generate
    generate(DATA)
if not (DATA / '设置.json').is_file():
    raise SystemExit('无法找到本地设置。使用 --demo 体验演示版。')
art_path = DATA.relative_to(root).as_posix() + '/卡面/'
styles = SETTINGS.get('卡面裁切', {})
categories = ['中国信用卡', '美国信用卡', '美国借记卡', '香港信用卡', '香港借记卡', '信用账户']

groups = {kind: json.loads((DATA / kind / '卡片.json').read_text()) for kind in categories}
cards = ''.join(panel(item, kind, art_path, styles) for kind, group in groups.items() for item in group)
counts = {'全部': sum(map(len, groups.values())), **{kind: len(group) for kind, group in groups.items()}}
buttons = ''.join(f'<button data-kind="{kind}">{kind} <span>{count}</span></button>' for kind,count in counts.items())
# Expand only files under src/. Data values are injected afterwards.
INCLUDE = re.compile(r"(?:/\*|<!--) @include ([a-z0-9./_-]+) (?:\*/|-->)")


def component(name, parents=()):
    path = (SRC / name).resolve()
    if (not path.is_relative_to(SRC) or path in parents or
            path.suffix not in {'.js', '.css', '.html'}):
        raise ValueError(f'Invalid component path or cycle: {name}')
    return INCLUDE.sub(lambda match: component(match[1], (*parents, path)),
                       path.read_text(encoding='utf-8').rstrip('\n'))


template = component('index.html') + '\n'
config = dict(book=ZONE.key,us=SETTINGS.get('美国时区','America/Los_Angeles'),
              hkStart=SETTINGS.get('香港年费开始',''), demo=DEMO, pointsDate=SETTINGS.get('积分核对',SETTINGS.get('导出日期','')),
              planDate=SETTINGS.get('产品核对',''),cardDate=SETTINGS.get('卡费核对',''),art=art_path)


def plan_catalog():
    directory = DATA / '待办卡'
    ids = set()
    products = []
    shared = root / 'catalog' / 'us-debit.json'
    local_ids = set()
    for file in [*sorted(directory.glob('[0-9]*.json')), shared]:
        if file == shared:
            # A local product can override a shared definition without changing saved plans.
            local_ids = ids.copy()
        for row in json.loads(file.read_text()):
            key = row['id']
            if key in local_ids:
                continue
            if key in ids or not re.fullmatch(r'[a-z0-9-]+', key):
                raise ValueError(f"产品编号重复或无效 {key}")
            ids.add(key)
            if row['kind'] not in ('credit', 'debit', 'business') or not isinstance(row['fee'], (int, float)):
                raise ValueError(f"产品类型或费用无效 {key}")
            if not all(row[k] for k in ('name','issuer','category','earn','pitch','benefits','watch','fit')):
                raise ValueError(f"产品介绍不完整 {key}")
            if not all(valid_url(url) and url.startswith('https://') for url in [row['url'], *row.get('sources', {}).values()]):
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
                  len(priority) + {'credit':0, 'debit':3, 'business':6}[p['kind']] +
                  (0 if p['id'] not in local_ids else 1 if p['issuer'] == 'Chase' else 2))
    held = [{'id':'held-'+reminder_id(card, card['last4']), 'label':card['bank']+' · '+card['name']+' '+card['last4']}
            for card in groups['美国信用卡']]
    debit_months = link_wallet_debits(groups['美国借记卡'], products, art_path)
    return dict(products=products, priority=priority, held=held, walletDebits=debit_months)


accounts = json.loads((DATA / '积分' / '账户.json').read_text())
for item in accounts:
    if not re.fullmatch(r'[\w-]+', item['id']):
        raise ValueError('积分账户标识无效')
    policy = json.loads((DATA / '积分' / (item['id'] + '.json')).read_text())
    if item['id'] != policy['id'] or not all(policy.get(k) for k in ('validity', 'spend', 'sources')):
        raise ValueError(f"积分规则不完整 {item['id']}")
    if not all(valid_url(url) for url in policy['sources'].values()):
        raise ValueError('积分条款链接无效')
    item.update(policy)

def recalculate(rows):
    assets = Decimal(0)
    gains = Decimal(0)
    for row in rows:
        annual = sum(row['投资'].values(), Decimal(0)) if '投资' in row else row['投资年度']
        gains += annual or 0
        assets += (row['收入年度'] or 0) + row['支出年度'] + (annual or 0)
        yield {**row, '投资年度': annual, '投资总计': gains if annual is not None else None,
               '原始资产总计': row['资产总计'], '资产总计': assets}


from folio.ledger import embed
original = json.loads((DATA / '投资/年度数据.json').read_text(), parse_float=Decimal)
history = list(recalculate(original))
if options.snapshot:
    from contextlib import redirect_stdout
    with redirect_stdout(sys.stderr):
        ledger = json.loads(embed('/*source-rows*/', history, write_reports=False))
    sys.stdout.write(script_data(dict(
        schema=1, config=config, ledger=ledger, groups=groups, history=history,
        assets=json.loads(asset_data(root, DATA, DEMO))['items'],
        catalog=plan_catalog(), tasks=build_checks(groups, config['us']), points=accounts)))
    raise SystemExit(0)
page = render(template, {
    '/*app-config*/null': script_data(config),
    '/*catalog*/null': script_data(plan_catalog()),
    '/*asset-data*/null': asset_data(root, DATA, DEMO),
    '/*pointdata*/null': script_data(accounts),
    '/*checks*/null': script_data(build_checks(groups, config['us'])),
    '<!--buttons-->': buttons,
    '<!--cards-->': cards,
    '/*history*/null': script_data(history),
    '/*source-rows*/': embed('/*source-rows*/', history, write_reports=not options.page_only),
})
write_private(PAGE, page)
print('已构建', PAGE.name, '·', DATA.name)
