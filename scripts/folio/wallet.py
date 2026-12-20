"""Wallet presentation and stable account review identities, independent of the ledger."""
from html import escape
from pathlib import Path
import re
from urllib.parse import quote, urlsplit


def valid_url(value):
    if not isinstance(value, str) or re.search(r'[\s\\\x00-\x1f]', value):
        return False
    try:
        url = urlsplit(value)
        return (url.scheme in ('https', 'http') and bool(url.hostname) and
                url.username is None and url.password is None)
    except ValueError:
        return False


def art_file(name):
    if not re.fullmatch(r'[\w-]+(?:\.(?:png|jpe?g|webp|svg|avif))?', name, re.I):
        raise ValueError('卡面需使用本地图片名或样式标识')
    return quote(name, safe='-_.')


def source(item):
    links = {'官方条款': item['url']} if 'url' in item else {}
    links.update(item.get('feeSources', {}))
    if 'artSource' in item:
        links['官方卡面'] = item['artSource']
    return ''.join(f'<a href="{escape(url)}" target="_blank" rel="noopener noreferrer">{escape(title)} ↗</a>'
                   for title, url in links.items() if valid_url(url))


def account(item):
    rules = ''.join(f'<li>{escape(rule)}</li>' for rule in item['rules'])
    fee = item.get('fee')
    price = '月费待核实' if fee is None else '免月费' if fee == 0 else f"月费 ${escape(str(fee))}"
    if fee and rules:
        price += ' · 满足以下任一条件可免'
    return f"""<section><strong>{escape(item['name'])} · {escape(item['last4'])}</strong>
    <p>{price}</p><ul>{rules}</ul><p>{escape(item['note'])}</p>{source(item)}</section>"""


def billing_label(b):
    if b.get('dueDays'):
        day = int(b['statement'][-2:])
        return f"每月 {day} 日出账，{day+1} 日提醒 · 出账后第 {int(b['dueDays'])} 天还款"
    if b['statement'][:7] == b['due'][:7]:
        day = int(b['statement'][-2:])
        return f"每月 {day} 日出账，{day+1} 日提醒 · 当月 {int(b['due'][-2:])} 日还款"
    return (f"每月 {int(b['statement'][-2:])} 日出账，次日提醒 · "
            f"预计次月 {int(b['due'][-2:])} 日还款" + ('（港币日期待核实）' if b.get('estimated') else ''))


def debit_accounts(item):
    """A prepaid balance or standalone debit card has no companion savings account."""
    if 'checking' in item or 'savings' in item:
        if not {'checking', 'savings'} <= item.keys():
            raise ValueError('支票或储蓄账户不完整。独立借记卡请直接填写账户信息。')
        return (item['checking'], item['savings'])
    return (item,)


def valid_month(value):
    return isinstance(value, str) and bool(re.fullmatch(r'[1-9]\d{3}-(?:0[1-9]|1[0-2])', value))


def reward_selections(item):
    records = item.get('rewardSelections', {})
    if not isinstance(records, dict) or not all(
            valid_month(month) and isinstance(value, str) and value.strip() for month, value in records.items()):
        raise ValueError('借记卡奖励需按 YYYY-MM 填写月份和已选类别')
    return records


def debit_detail(item):
    records = reward_selections(item)
    selections = ''.join(f'<li>{month} · {escape(records[month])}</li>' for month in sorted(records, reverse=True))
    heading = f'<section><strong>已选返现类别</strong><ul>{selections}</ul></section>' if selections else ''
    return account(item) + heading


def link_wallet_debits(items, products, art_path):
    """Only explicit product references link a balance to a plan. Never match on name or suffix."""
    catalog = {p['id']: p for p in products}
    linked = {}
    for item in items:
        if 'productId' not in item:
            continue
        code, month = item['productId'], item.get('openedMonth')
        if not isinstance(code, str) or code in linked or catalog.get(code, {}).get('kind') != 'debit':
            raise ValueError('借记卡的 productId 必须唯一，并与开卡计划中的借记卡匹配')
        if not valid_month(month):
            raise ValueError('与开卡计划关联的借记卡必须填写 openedMonth 月份')
        linked[code] = month
        if Path(item['art']).suffix:
            catalog[code].setdefault('art', art_path + art_file(item['art']))
    return linked


def annual_fee(item):
    if item['annualFee'] is None:
        return '待确认'
    if item['annualFee'] == 0:
        return '免收'
    return f"{item['feeCurrency']}{item['annualFee']:,}"


def annual_check(item):
    # A product waiver can cover the current card even when its tariff is nonzero.
    if item.get('feeWaiver') == 'card-term':
        return '卡片有效期内免年费 · 到期续卡时重新核对', True
    if item['annualFee'] == 0:
        return '免收年费', True
    return annual_fee(item) + ' / 年 · ' + item.get('feeRule', '核对减免条件'), False


def credit(item):
    title = '主卡标准年费' if item['annualFee'] else '年费'
    amount = escape(annual_fee(item))
    rule = escape(item.get('feeRule', ''))
    note = escape(item.get('feeNote', ''))
    if item.get('feeWaiver') == 'card-term':
        if item['annualFee']:
            note = f'主卡标准年费 {amount}。' + note
        title, amount = '本卡年费', '有效期内免收'
    return f"""<section class="fee-info">
    <div><span>{title}</span><strong>{amount}</strong></div>
    <p class="fee-rule">{rule}</p><p>{note}</p>
    <div class="fee-links">{source(item)}</div></section>"""


def panel(item, kind, art_path, styles):
    if 'accounts' in item:
        art = item['accounts'][0]['art']
    else:
        art = item['art']
    style = 'portrait' if item.get('portrait') else ''
    style += ' ' + styles.get(Path(art).stem, '')
    if not re.fullmatch(r'[\w -]*', style):
        raise ValueError('卡面样式须为 CSS 类名')
    image = art_file(art)
    if Path(art).suffix:
        face = f"""<span class="face {Path(art).stem} {style}" style="background-image:url('{art_path}{image}')"></span>"""
    else:
        face = f'<span class="face {art} {style}">{escape(item["name"])}</span>'
    if 'accounts' in item:
        title = item['name']
        label = '　'.join(f"{a['currency']} •• {a['last4']}" for a in item['accounts'])
        content = credit(item) + ''.join(
            f'<section>{escape(a["currency"])} •• {escape(a["last4"])}<img class="subcard" src="{art_path}{art_file(a["art"])}" alt="{escape(a["currency"])}卡面"></section>'
            + (f"<section>{escape(billing_label(a['billing']))}</section>" if a.get("billing") else "")
            for a in item['accounts'])
    elif kind == '信用账户':
        title = item['name']
        label = billing_label(item['billing']) if item.get('billing') else '每月 6 日检查还款'
        content = '' if item.get("billing") else f"<section>{escape(item['note'])}</section>"
    elif 'checking' in item:
        title = item['checking']['name']
        label = f"支票 •• {item['checking']['last4']}　储蓄 •• {item['savings']['last4']}"
        content = account(item['checking']) + account(item['savings'])
    else:
        title = item['name']
        label = f"{item['network']}　•• {item['last4']}"
        content = debit_detail(item) if kind == '美国借记卡' else credit(item)
    if item.get('billing'):
        content += f"<section>{escape(billing_label(item['billing']))}</section>"
    if 'design' in item:
        title += ' · ' + item['design'].split(' · ')[-1]
    return f"""<article data-kind="{escape(kind)}">
    <button class="tile" aria-haspopup="dialog">
    <span class="stage">{face}</span>
    <span class="caption"><small>{escape(item['bank'])}</small><strong>{escape(title)}</strong>
    <span class="number">{escape(label)}</span></span><span class="arrow" aria-hidden="true">↗</span></button>
    <template>{content}</template></article>"""



def reminder_id(row, fallback):
    """Leave historical keys intact. Use an explicit identity for new collisions only."""
    if 'reminderId' not in row:
        return fallback
    key = row['reminderId']
    if not isinstance(key, str) or not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,47}', key):
        raise ValueError('reminderId 需为小写字母或数字开头的 1 至 48 个英文小写字母、数字、连字符或下划线')
    return 'orbit-' + key


def build_checks(groups, us_zone):
    """Keep the legacy tuple prefix, plus the original filename for secondary art."""
    tasks, identities = [], set()
    for kind, group in groups.items():
        hk = kind.startswith('香港')
        zone = us_zone if kind.startswith('美国') else 'Asia/Hong_Kong' if hk else 'Asia/Shanghai'
        for item in group:
            accounts = item.get('accounts', [item])
            main_art = item.get('art') or accounts[0]['art']

            def add(task_type, row, default_id, label, hint, region, free=False):
                key = reminder_id(row, default_id)
                if (task_type, key) in identities:
                    raise ValueError(f'{task_type}提醒编号重复。保留旧账户编号，仅为新增账户指定唯一 reminderId。')
                identities.add((task_type, key))
                image = row.get('art', main_art)
                art_file(image)
                task = [task_type, key, label, hint, kind == '香港信用卡', free,
                        region, Path(image).stem, zone, image]
                opened = row.get('openedMonth', item.get('openedMonth'))
                if opened is not None:
                    if not valid_month(opened):
                        raise ValueError('openedMonth 需按 YYYY-MM 填写')
                    task.append(opened)
                if task_type == '返现选类':
                    if not opened:
                        raise ValueError('每月返现选类需要开户月份 openedMonth')
                    task.append(reward_selections(row))
                if task_type == '月费' and 'monthlyReviewDay' in row:
                    day = row['monthlyReviewDay']
                    if type(day) is not int or not 1 <= day <= 28:
                        raise ValueError('monthlyReviewDay 需为 1 至 28 的整数')
                    task[3] = f'每月 {day} 日核对 · {hint}'
                    task.extend([None] * (12-len(task)) + [dict(monthlyDay=day)])
                if task_type == '还款' and row.get('billing'):
                    b = row['billing']
                    task[3] = billing_label(b)
                    task.extend([None] * (12-len(task)) + [b])
                if task_type == '年费' and item.get('annualReview'):
                    task.extend([None] * (12-len(task)) + [dict(annual=item['annualReview'])])
                elif task_type == '年费' and item.get('waiverDate'):
                    task.extend([None] * (12-len(task)) + [dict(waiver=item['waiverDate'])])
                tasks.append(task)

            if kind == '美国借记卡':
                for acct in debit_accounts(item):
                    label = f"{item['bank']} · {acct['name']} {acct['last4']}"
                    hint = ' 或 '.join(acct['rules']) or ('免月费' if acct.get('fee') == 0 else '核对月费条件')
                    add('月费', acct, acct['last4'], label, hint,
                        '美国账户月费', acct.get('defaultChecked', False))
                    if acct.get('monthlyCategory') is True:
                        add('返现选类', acct, acct['last4'], f"{item['bank']} · 选择返现类别",
                            '请在发卡方应用内选好类别后勾选', '每月权益')
            elif kind == '香港借记卡':
                hint, exempt = annual_check(item)
                label = f"{item['bank']} · {item['name']} {item['last4']}"
                add('年费', item, item['last4'], label, '借记卡 · ' + hint, '香港年费', exempt)
            elif kind == '信用账户':
                add('还款', item, item['art'], item['name'], item['note'], '信用账户')
            elif kind.endswith('信用卡'):
                title = f"{item['bank']} · {item['name']}"
                region = '内地信用卡' if kind == '中国信用卡' else kind
                for acct in accounts:
                    currency = ' · ' + acct['currency'] if 'currency' in acct else ''
                    add('还款', acct, acct['last4'], f"{title}{currency} {acct['last4']}",
                        '确认已还清或本期无需还款', region)
                if kind != '美国信用卡':
                    suffix = ' / '.join(a['last4'] for a in accounts)
                    hint, exempt = annual_check(item)
                    add('年费', item, suffix, title + ' ' + suffix, hint,
                        '香港年费' if hk else '内地信用卡年费', exempt)
    return tasks
