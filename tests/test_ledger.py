"""Verify history, transactions, web output and annual reports. Isolate test writes in temporary directories."""
import io
from html.parser import HTMLParser
import json
from contextlib import redirect_stdout, redirect_stderr
from hashlib import sha256
import re
import sys
import tempfile
from datetime import datetime, timedelta
from unittest.mock import patch
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from folio.config import DATA, PAGE, ZONE
from folio.reconciliation import KEYS, REFUND_RECEIPTS, TRANSFERS, reconcile, summarize
from folio import classification, ledger as book
import transactions as scanner


def data(name):
    return json.loads((DATA/name).read_text(), parse_float=Decimal)


def test_internal_movements():
    base = dict(日期='2026-01-01', 备注='', 分类='其它', 金额='75', 类型='支出')
    for text, purpose in [('买入基金', '投资本金'), ('内部转账', '账户转账'), ('还信用卡', '信用卡还款')]:
        assert classification.classify(dict(base, 备注=text)) == purpose
    for desc in ('转账付饭费', '基金申购手续费', '理财利息', '信用卡还款利息'):
        assert classification.classify(dict(base, 备注=desc)) not in TRANSFERS
    records = [dict(base, 分类=c, 类型=d) for c in ('账户转账', '投资本金', '信用卡还款')
               for d in ('收入', '支出')]
    for sample in (records[:1], records):
        assert not any(summarize(sample)[0].values())
    assert summarize(records + [dict(base, 分类='交易手续费', 金额='3')])[0]['支出年度'] == -3


def test_corrections():
    base = dict(日期='2020-01-01', 类型='收入', 分类='理财', 备注='', 金额='1.00', 状态='已入账')
    rows = [dict(base, id=k) for k in ('bonus', 'other', 'investment')]
    edits = {'bonus': {'分类': '银行奖励', '商户': '示例银行'}, 'other': {'分类': '其他收入'}}
    with tempfile.TemporaryDirectory() as folder, patch.object(book, 'BOOK', Path(folder)), \
            patch.dict(book.CORRECTIONS, edits, clear=True):
        original = Path(folder) / '历史流水.json'
        original.write_text(json.dumps(rows))
        fixed = list(book.history_rows({}))
        assert json.loads(original.read_text()) == rows
    assert [r['分类'] for r in fixed] == ['银行奖励', '其他收入', '理财']
    assert fixed[0]['商户'] == '示例银行' and fixed[1]['原分类'] == '理财'
    totals, _ = summarize(fixed)
    assert totals['收入年度'] == 2 and totals['投资年度'] == 1


def test_corrected_purchase_amount():
    row = dict(id='receipt', 日期='2023-05-01', 类型='支出', 分类='购物', 备注='', 金额='1.00', 币种='CNY', 状态='已入账')
    changes = {'receipt': {'金额': '45.25'}}
    with tempfile.TemporaryDirectory() as folder, patch.object(book, 'BOOK', Path(folder)), \
            patch.dict(book.CORRECTIONS, changes, clear=True):
        original = book.BOOK / '历史流水.json'
        original.write_text(json.dumps([row]))
        fixed, = book.history_rows({})
        assert fixed['金额'] == '45.25' and fixed['原金额'] == '1.00'
        assert json.loads(original.read_text()) == [row]
        extras, audit = reconcile([fixed], [{'年度': '2023', '支出年度': '-40.00'}])
        assert audit[0]['补充']['支出年度'] == '5.25'
        assert summarize([fixed] + extras)[0]['支出年度'] == Decimal('-40')
        for bad in ['0', '-1', '1.222', 'NaN']:
            changes['receipt']['金额'] = bad
            try:
                list(book.history_rows({}))
            except ValueError:
                continue
            raise AssertionError('Invalid correction accepted')


def test_purpose_tags():
    sample = dict(日期='2020-01-01', 商户='示例', 金额='25.00', 币种='CNY', 类型='支出',
                  分类='礼物', 渠道='', 状态='已入账', 备注='')
    history = [dict(sample, id='ordinary'), dict(sample, id='explicit', 分类='餐饮'),
               dict(sample, id='legacy', 分类='给对象')]
    with tempfile.TemporaryDirectory() as d, patch.object(book, 'BOOK', Path(d)), \
            patch.dict(book.CORRECTIONS, {'explicit': {'用途标记': '给对象'}}, clear=True), \
            patch.object(scanner, 'folder', Path(d)/'流水'), patch.object(scanner, 'history_rows', return_value=[]):
        original = book.BOOK/'历史流水.json'
        original.write_text(json.dumps(history))
        rows = list(book.history_rows({}))
        assert [(r['分类'], r.get('用途标记', '')) for r in rows] == [
            ('礼物', ''), ('餐饮', '给对象'), ('礼物', '给对象')]
        assert summarize(rows) == summarize(history) and json.loads(original.read_text()) == history
        for bad in [dict(sample, 用途标记='未知'), dict(sample, 类型='收入', 用途标记='给对象'),
                    dict(sample, 分类='住房押金', 用途标记='给对象')]:
            try:
                scanner._transactions([bad])
            except ValueError:
                continue
            raise AssertionError('Invalid recipient tag was accepted')
        receipt = scanner._transactions([sample, dict(sample, 类型='退款', 用途标记='给对象')])
        scanner.folder.mkdir()
        path = scanner.folder/'receipt.json'
        path.write_text(json.dumps(receipt))
        book.CORRECTIONS.update({'scan-receipt-0': {'用途标记': '给对象'}, 'scan-receipt-1': {'用途标记': ''}})
        fixed = list(book.scan_rows())
        assert [r['用途标记'] for r in fixed] == ['给对象', '']
        assert summarize(fixed) == summarize(receipt) and json.loads(path.read_text()) == receipt


def test_rewards():
    original = dict(日期='2026-01-10', 类型='收入', 分类='银行奖励', 备注='sample', 金额='50.00',
                    币种='CNY', 状态='已入账')
    rows = [dict(original, id=k) for k in ('old','payment','scheduled','unconfirmed')]
    edits = {'old': {'重复于':'payment'}, 'scheduled': {'到期入账':True}}
    link = dict(银行='示例', 到账日期='2026-01-02', 币种='USD', 确认到账='10.25')
    with tempfile.TemporaryDirectory() as folder, patch.object(book, 'BOOK', Path(folder)), \
            patch.dict(book.CORRECTIONS, edits, clear=True), patch.dict(book.SETTINGS, {'导出日期':'2026-01-01'}):
        (book.BOOK/'历史流水.json').write_text(json.dumps(rows))
        fixed = list(book.history_rows({'payment':link}))
        assert [r['id'] for r in fixed] == ['payment','scheduled','unconfirmed']
        assert fixed[-1]['状态'] == '预记'
        rates = {'2026-01-02':{'rates':{'USD':'1','CNY':'6.50'}}}
        before, pending = book.consolidated(fixed,rates,'2026-01-09')
        assert not pending and [r['金额'] for r in before] == ['66.63']
        after, _ = book.consolidated(fixed,rates,'2026-01-10')
        assert [r['金额'] for r in after] == ['66.63','50.00']
        try:
            list(book.history_rows({'old':link}))
        except ValueError:
            pass
        else:
            raise AssertionError('A reward cannot reference a duplicate transaction that was removed')


def test_fx():
    service = book.exchange_rates
    start = service.START
    day = (start + timedelta(days=4)).isoformat()
    prior = (start + timedelta(days=3)).isoformat()
    first = (start + timedelta(days=1)).isoformat()

    def feed(url):
        if url == service.LIVE:
            return day, {'CNY':'7.000','HKD':'8'}, 100
        assert url == service.HISTORY
        return None, {first:{'CNY':'6','HKD':'8'}}, 100

    with tempfile.TemporaryDirectory() as folder, patch.object(service,'CACHE',Path(folder)/'rates.json'):
        with patch.object(service, '_fetch', side_effect=feed):
            rates = service.update(day)
        assert rates == service.load()
        assert rates[prior]['date'] == first and start.isoformat() not in rates
        assert rates[day]['source'] == 'Coinbase'
        with patch.object(service,'_fetch',side_effect=OSError('offline')), patch.object(service,'sys'):
            assert service.update(day) == rates

    r = dict(日期=day,金额='10.00',币种='USD',类型='支出',分类='餐饮',状态='已入账')
    rows = [r,dict(r,币种='CNY',金额='100.00',类型='收入'),
            dict(r,币种='HKD',金额='8.00',日期=prior,类型='退款'),
            dict(r,币种='ZZZ',汇率='0.5505'),dict(r,币种='XXX'),
            dict(r,状态='待确认'),dict(r,日期=(start+timedelta(days=5)).isoformat())]
    converted, pending = book.consolidated(rows, rates, day)
    assert [x['金额'] for x in converted] == ['70.00','100.00','6.00','5.51']
    assert r['币种'] == 'USD' and r['金额'] == '10.00'
    assert pending == [dict(日期=day,金额='10.00',币种='XXX')]
    report, = book.annual(converted, [], day)
    assert report['当年结余'] == Decimal('30.49')


def test_reconciliation():
    # Cover signed adjustments, missing years, investment carryovers, grouped periods and late entries.
    row = dict(日期='2001-02-03', 金额='10.00', 币种='CNY', 类型='收入', 分类='工资', 状态='已入账')
    samples = [row, dict(row,日期='1996-05-01',类型='支出',分类='餐饮'),
               dict(row,日期='2002-01-02',分类='理财')]
    refs = [dict(年度='2000 年以前', 支出年度=-9),
            dict(年度='2001', 收入年度=8, 支出年度=-7, 投资年度=10),
            dict(年度='2002', 投资年度=0)]
    fixes, audit = reconcile(samples, refs)
    assert audit[0]['年份'] == '1999' and samples[1]['日期'] == '1996-05-01'
    assert audit[1]['提示'] and audit[2]['提示']
    assert {r['类型'] for r in fixes} == {'收入','支出','退款','收入冲减'}
    assert all(len(r['日期']) == 4 and Decimal(r['金额']) > 0 for r in fixes)
    assert reconcile(samples + fixes, refs) == (fixes, audit)
    years = list(book.annual(samples+fixes, refs, '2003-06-01'))
    assert [r['当年结余'] for r in years] == [-9, 11, 0]
    assert years[-1]['资产总计'] == 2
    extra = dict(row,金额='2.00',来源='截图')
    assert list(book.annual(samples+fixes+[extra], refs, '2003-06-01'))[-1]['资产总计'] == 4
    assert reconcile([], []) == ([], [])


def test_transfers():
    def tx(label, amount, kind='收入'):
        return dict(日期='2021-05-12', 类型=kind, 分类=label, 金额=str(amount), 币种='CNY', 状态='已入账')

    rows = [tx('工资', 100), tx('家庭支持', '31.50'), tx('公积金提取', 20),
            tx('住房押金', '2.50', '支出'), tx('押金退回', '2.50'), tx('预付充值', 6, '支出'),
            tx('餐饮', 30, '支出'), tx('退款回款', 5), tx('报销', 10)]
    original = [dict(r) for r in rows]
    # The old statement counted every cash inflow as income. Reclassifying a
    # row must never create a compensating adjustment to ordinary income.
    refs = [dict(年度='2021', 收入年度=169, 支出年度='-38.50')]
    fixes, audit = reconcile(rows, refs)
    assert not fixes and audit[0]['明细']['收入年度'] == '169.00'
    annual, = book.annual(rows, refs, '2021-12-31')
    assert annual['收入年度'] == 100 and annual['支出年度'] == -25
    assert annual['当年结余'] == 75 and annual['资金往来净额'] == Decimal('55.50')
    # A genuine statement discrepancy still contributes exactly once.
    refs[0]['收入年度'] += 1
    fixes, _ = reconcile(rows, refs)
    assert len(fixes) == 1 and fixes[0]['金额'] == '1.00'
    updated, = book.annual(rows + fixes, refs, '2021-12-31')
    assert updated['收入年度'] == 101 and updated['资金往来净额'] == annual['资金往来净额']
    assert rows == original

    with patch.dict(classification.OVERRIDES, clear=True):
        for note, label in [('父母给的生活费', '家庭支持'), ('公积金提现', '公积金提取'), ('退押金', '押金退回')]:
            assert book.classify(dict(tx('其他', 1), 备注=note)) == label


def test_scan():
    with tempfile.TemporaryDirectory() as d, patch.object(scanner,'inbox',Path(d)), \
            patch.object(scanner, 'legacy_inbox', None), \
            patch.object(scanner,'folder',Path(d)/'isolated'):
        (Path(d)/'mock.png').write_bytes(b'not a real receipt')
        if scanner.DEMO:
            try:
                list(scanner.pending())
            except ValueError as exc:
                assert '演示' in str(exc)
                return
            raise AssertionError('Demo mode must not read private screenshots')
        digest, _ = next(scanner.pending())
        day = book.exchange_rates.START.isoformat()
        sample = dict(日期=day,商户='测试',金额='25.00',币种='CNY',类型='支出',分类='餐饮',渠道='',状态='已入账',备注='')
        with patch.object(scanner, 'history_rows', return_value=[sample.copy()]):
            scanner.add(digest, [
                sample, dict(sample,币种='USD'), dict(sample,币种='USD',类型='退款',金额='1.50'),
                dict(sample,币种='EUR',时区='America/Los_Angeles',时间戳='2001-01-03T07:30:00Z'),
                dict(sample,币种='EUR',时区='America/Los_Angeles',时间戳='2001-07-03T07:30:00Z'),
            ])
        rows = list(scanner.entries())
        assert rows[0]['状态'] == '待确认' and not list(scanner.pending())
        assert [r['日期'] for r in rows[-2:]] == ['2001-01-02','2001-07-03']
        assert all('时间戳' not in r for r in rows)
        usd, = book.annual(rows[:3], [], day)
        assert usd['当年结余'] == Decimal('-23.50') and usd['币种'] == 'USD'


def test_mixed_inbox():
    # Exercise file I/O using a temporary inbox and ledger.
    with tempfile.TemporaryDirectory() as d, patch.object(scanner, 'inbox', Path(d)), \
            patch.object(scanner, 'legacy_inbox', None), \
            patch.object(scanner, 'folder', Path(d)/'流水'), patch.object(book, 'BOOK', Path(d)), \
            patch.object(scanner, 'DEMO', False), patch.object(scanner, 'history_rows', return_value=[]):
        root = Path(d)
        sample = dict(日期='2026-12-01', 商户='示例商户', 金额='50.00', 币种='USD',
                      类型='支出', 分类='餐饮', 渠道='', 状态='已入账', 备注='')
        scanner.folder.mkdir()
        original = b'old image'
        old_hash = sha256(original).hexdigest()
        (root/'old.png').write_bytes(original)
        old = scanner.folder/(old_hash + '.json')
        old.write_text(json.dumps([sample]))
        batch = 'folio-20261213-213500123-123456'
        names = [f'{batch}-1.HEIF', f'{batch}-2.png', f'{batch}-3.txt', 'another.MD', 'recent.heic']
        photos = [b'image one', b'image two', b'private note', b'new day', b'another payment']
        hashes = [sha256(p).hexdigest() for p in photos]
        for name, contents in zip(names, photos):
            (root/name).write_bytes(contents)
        (root/'same.jpeg').write_bytes(photos[0])
        (root/'link.jpg').symlink_to(root/names[1])
        (root/'syncing.webp').touch()
        (root/'.hidden.png.icloud').write_bytes(b'not yet downloaded')
        (root/'not-supported.doc').write_bytes(b'unknown')
        (root/'blocked.jpg').write_bytes(b'not readable')
        original_meta = scanner._metadata

        def mock_file(path):
            if path.name == 'blocked.jpg':
                raise PermissionError('no read')
            return original_meta(path)

        with redirect_stdout(io.StringIO()) as output, redirect_stderr(io.StringIO()) as warnings, \
                patch.object(scanner, '_metadata', side_effect=mock_file):
            scanner.main(['inbox'])
        items = json.loads(output.getvalue())
        assert 'private note' not in output.getvalue()
        assert 'blocked.jpg' in warnings.getvalue() and 'syncing.webp' in warnings.getvalue()
        assert len(items) == len(hashes) and {i['digest'] for i in items} == set(hashes)
        assert all(datetime.fromisoformat(i['received']).utcoffset() is not None for i in items)
        assert [i['kind'] for i in items if i['batch'] == batch] == ['image', 'image', 'text']
        (root/'blocked.jpg').unlink()
        (root/'syncing.webp').unlink()
        with redirect_stdout(io.StringIO()) as output:
            scanner.main(['list'])
        assert sorted(tuple(json.loads(line)) for line in output.getvalue().splitlines()) == sorted(
            (i['digest'], i['path']) for i in items)

        # Validate all rows before consuming any source. Failed imports must leave the entire batch pending.
        try:
            scanner.add(hashes[:3], [sample, dict(sample, 金额='-1')])
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid amounts must be rejected')
        assert {k for k, _ in scanner.pending()} == set(hashes)
        with patch.object(scanner.os, 'link', side_effect=OSError('模拟发布失败')):
            try:
                scanner.add(hashes[:3], [sample])
            except OSError:
                pass
            else:
                raise AssertionError('Write failures must propagate to the caller')
        assert list(scanner.folder.glob('*.json')) == [old]

        # Two images and one note describe a single payment. An equal amount on the next day is independent.
        with patch.object(sys, 'stdin', io.StringIO(json.dumps([dict(sample, 日期='2026-12-02', 用途标记='给对象')]))):
            scanner.main(['add', *hashes[:3]])
        saved = json.loads((scanner.folder/(hashes[0]+'.json')).read_text())
        assert [s['digest'] for s in saved['sources']] == hashes[:3]
        assert all('path' not in s for s in saved['sources'])
        assert len(saved['rows']) == 1 and saved['rows'][0]['状态'] == '已入账'
        assert {k for k, _ in scanner.pending()} == set(hashes[3:])
        try:
            scanner.add([hashes[3], hashes[1]], [sample])
        except ValueError:
            pass
        else:
            raise AssertionError('A partially overlapping batch must leave new sources pending')
        # Two sources may describe multiple payments. Proximity in time alone cannot justify merging them.
        scanner.add(hashes[3:], [dict(sample, 日期='2026-12-03'),
                                 dict(sample, 日期='2026-12-03', 金额='4'),
                                 dict(sample, 备注='保留原始说明')])
        assert not list(scanner.pending())
        payments = list(scanner.entries())
        assert len(payments) == 5 and sum(r['状态'] == '已入账' for r in payments) == 4
        assert next(r for r in payments if r['状态']=='待确认')['备注'] == '保留原始说明'
        (root/'supplement.txt').write_text('补充说明')
        note, = list(scanner.inbox_items())
        with patch.object(sys, 'stdin', io.StringIO('用于通勤')):
            scanner.main(['attach', hashes[1], note['digest'], '--note'])
        assert not list(scanner.pending()) and list(scanner.entries()) == payments
        attachment = json.loads((scanner.folder/(note['digest']+'.json')).read_text())
        assert attachment['rows'] == [] and attachment['supplementOf'] == hashes[1]
        assert [p.read_bytes() for p in map(root.joinpath,names)] == photos
        assert json.loads(old.read_text()) == [sample]
        exact, = scanner.lookup('2026-12-02', 'USD', '50')
        assert scanner.lookup(batch) == scanner.lookup(hashes[0][:10]) == [exact]
        assert scanner.lookup(exact['transactionId'])[0]['supplements'] == [note['digest']]
        assert scanner.lookup('2026-12-04', 'USD', '50') == []
        assert scanner.lookup(old_hash)[0]['transactionId'] == 'scan-'+old_hash+'-0'
        with redirect_stdout(io.StringIO()) as output:
            scanner.main(['status', exact['transactionId']])
        assert json.loads(output.getvalue()) == [exact]
        assert '示例商户' not in output.getvalue()

        # Scan only the inbox and its immediate dated directories. Skip symlinks and deeper paths.
        day = root/'2026-12-13'
        day.mkdir()
        other = root/'extra'
        other.mkdir()
        (other/'skip.png').write_bytes(b'not in the inbox')
        (day/'nested').mkdir()
        (day/'nested'/'skip.png').write_bytes(b'not a date')
        (root/'2026-12-19').symlink_to(other, target_is_directory=True)
        (root/'2026-11-31').mkdir()
        (root/'2026-11-31'/'skip.txt').write_text('invalid date')
        new_batch = '2026-12-13_213500123_123456'
        (day/(new_batch+'_1.txt')).write_text('2026-12-13T21:35:00+08:00 extra note')
        (day/(new_batch+'_2.png')).write_bytes(b'new picture')
        (day/(new_batch+'_3.jpg')).write_bytes(photos[0])
        first, second = scanner.inbox_items()
        assert first['batch'] == second['batch'] == new_batch
        assert first['day'] == second['day'] == day.name
        assert first['kind'] == 'text' and second['kind'] == 'image'
        try:
            scanner.attach(hashes[3], [first['digest']])
        except ValueError:
            pass
        else:
            raise AssertionError('A batch with multiple payments requires a specific transaction ID')
        target, = scanner.lookup('2026-12-03', 'USD', '4')
        scanner.attach(target['transactionId'], [first['digest'], second['digest']])
        assert not list(scanner.pending()) and list(scanner.entries()) == payments
        assert scanner.lookup(target['transactionId'])[0]['supplements'] == [first['digest'], second['digest']]
        # Text must await an image even if the proposed entry is pending or ignored.
        hint = '原始提示仅供识别，消费发生于前一日'
        (day/'folio-20261213-213500123-123456-1.txt').write_text(hint)
        entry, = list(scanner.inbox_items())
        assert entry['batch'] == batch and entry['kind'] == 'text'
        for status in ('已入账', '待确认', '忽略'):
            try:
                scanner.add(entry['digest'], [dict(sample, 日期='2026-12-12', 状态=status)])
            except ValueError:
                pass
            else:
                raise AssertionError('Text alone must never create a transaction')
            assert list(scanner.inbox_items()) == [entry] and list(scanner.entries()) == payments
        assert not scanner.lookup('2026-12-12', 'USD', '50.00')

        # An image arriving the next day may still be linked. The receipt determines the payment date.
        tomorrow = root/'2026-12-14'
        tomorrow.mkdir()
        (tomorrow/'2026-12-14_094501003_675435_1.png').write_bytes(b'late receipt')
        image, = [s for s in scanner.inbox_items() if s['kind'] == 'image']
        assert image['day'] != entry['day']
        scanner.add([image['digest'], entry['digest']], [dict(sample, 日期='2026-12-12')])
        assert not list(scanner.pending()) and len(list(scanner.entries())) == 6
        added, = scanner.lookup('2026-12-12', 'USD', '50.00')
        assert added['digest'] == image['digest']

        # Deduplicate notes across folders. Additional evidence must leave transaction amounts unchanged.
        before = list(book.scan_rows())
        (tomorrow/'retry.txt').write_text(hint)
        assert not list(scanner.pending())
        for i in (1, 2):
            (tomorrow/f'follow-{i}.md').write_text(f'未脱敏原文 {i}')
            extra, = scanner.inbox_items()
            scanner.attach(added['transactionId'], [extra['digest']], note='工作餐')
            assert not list(scanner.pending())
            assert len(scanner.lookup(added['transactionId'])[0]['supplements']) == i
        projected = {r['id']:r for r in book.scan_rows()}
        assert len(projected) == len(before) == 6
        assert {k:scanner.key(r) for k,r in projected.items()} == {r['id']:scanner.key(r) for r in before}
        assert not any(raw in str(projected) for raw in (hint,'未脱敏原文','private note','extra note'))
        combined = projected[added['transactionId']]
        assert combined['来源'] == '图文' and '1 张图 · 3 条文字' in combined['定位']
        assert combined['备注'] == '工作餐' and combined['状态'] == '已入账'
        merged = projected[exact['transactionId']]
        assert merged['用途标记'] == '给对象' and merged['分类'] == '餐饮'
        assert new_batch in projected[target['transactionId']]['定位']
        assert merged['来源'] == '图文' and '2 张图 · 2 条文字' in merged['定位']
        assert merged['备注'] == '用于通勤' and 'private note' not in str(merged)
        assert projected['scan-'+old_hash+'-0']['来源'] == '截图'
        assert all(r['来源'] != '文字' for r in projected.values())

        # Legacy records without images must not consume new text attachments.
        unsupported = sha256(b'legacy plain text').hexdigest()
        record = dict(version=2, sources=[dict(digest=unsupported, kind='text')], rows=[sample])
        (scanner.folder/(unsupported+'.json')).write_text(json.dumps(record))
        (tomorrow/'more.txt').write_text('提示一')
        (tomorrow/'more.md').write_text('提示二')
        notes = [i['digest'] for i in scanner.inbox_items()]
        assert len(notes) == 2
        for action in (lambda: scanner.add(notes, [sample]), lambda: scanner.attach(unsupported, notes)):
            try:
                action()
            except ValueError:
                pass
            else:
                raise AssertionError('Multiple notes cannot replace an image receipt')
            assert [i['digest'] for i in scanner.inbox_items()] == notes


def test_inbox_migration():
    with tempfile.TemporaryDirectory() as d:
        home = Path(d).resolve()
        project = home/'Desktop'/'Finance'/'Folio'
        app = home/'Desktop'/'Orbit'/'app'
        incoming, shortcuts = scanner._inboxes(app, home)
        assert incoming == app.parent/'记账待导入'
        assert list(scanner._inbox_roots(incoming, shortcuts, home)) == [
            incoming, project.parent/'记账待导入', shortcuts]
        assert not project.parent.exists()
        primary, old = scanner._inboxes(project, home)
        assert primary == project.parent/'记账待导入'
        assert old == home/'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/记账待导入'
        assert scanner._inboxes(home/'scratch'/'Folio', home) == (old, None)
        with patch.object(scanner, 'inbox', primary), patch.object(scanner, 'legacy_inbox', old), \
                patch.object(scanner, 'DEMO', False), patch.object(scanner, 'folder', home/'ledger'), \
                patch.object(scanner, 'history_rows', return_value=[]):
            previous = old/'2025-09-01'
            previous.mkdir(parents=True)
            old_file = previous/'before.jpg'
            old_file.write_bytes(b'migrated image')
            assert [p for _,p in scanner.pending()] == [old_file]

            newer = primary/'2026-12-14'
            newer.mkdir(parents=True)
            fresh_file = newer/'after.png'
            fresh_file.write_bytes(old_file.read_bytes())
            (old/'note.txt').write_text('迁移前的提示')
            (previous/'second.png').write_bytes(b'older image')
            (primary/'latest.png').write_bytes(b'new image')
            items = {Path(i['path']).name:i for i in scanner.inbox_items()}
            assert set(items) == {'after.png', 'second.png', 'latest.png', 'note.txt'}
            assert items['after.png']['day'] == newer.name
            assert items['second.png']['day'] == previous.name
            assert items['latest.png']['day'] == items['note.txt']['day'] == ''
            row = dict(日期='2025-09-01', 商户='测试', 金额='1.20', 币种='CNY',
                       类型='支出', 分类='餐饮', 渠道='', 状态='已入账', 备注='')
            scanner.add([items['after.png']['digest'], items['note.txt']['digest']], [row])
            assert {p.name for _,p in scanner.pending()} == {'second.png', 'latest.png'}
            assert len(list(scanner.entries())) == 1
            assert fresh_file.read_bytes() == old_file.read_bytes()
            # A missing or symlinked legacy directory must not interrupt the primary scan or redirect it.
            old.rename(home/'archive')
            assert [p.name for _,p in scanner.pending()] == ['latest.png']
            old.symlink_to(home/'archive', target_is_directory=True)
            with redirect_stderr(io.StringIO()):
                assert [p.name for _,p in scanner.pending()] == ['latest.png']
            with patch.object(scanner, 'DEMO', True), patch.object(Path, 'lstat', side_effect=AssertionError):
                try:
                    scanner.main(['inbox'])
                except ValueError as e:
                    assert '演示' in str(e)
                else:
                    raise AssertionError('Demo mode must not access either inbox')


class PageIds(HTMLParser):
    def __init__(self):
        super().__init__()
        self.seen = set()

    def handle_starttag(self, tag, attrs):
        key = dict(attrs).get('id')
        if key:
            assert key not in self.seen, f'Duplicate page ID: {key}'
            self.seen.add(key)


def test_data():
    original = data('日常记账/历史流水.json')
    source, _ = book.ledger_sources(book.reward_links())
    excluded = {k for k,v in book.CORRECTIONS.items() if v.get('重复于')}
    assert len(source) == len({r['id'] for r in source}) == len(original)-len(excluded)
    assert {r['id'] for r in source} == {r['id'] for r in original}-excluded
    if (DATA/'日常记账/导入核对.json').is_file():
        raw = data('日常记账/导入核对.json')['导入合计']
        assert len(original) == raw['笔数']
        for kind in ('收入','支出'):
            assert sum(Decimal(r['金额']) for r in original if r['类型'] == kind) == Decimal(raw[kind])
    refs = data('投资/年度数据.json')
    adjustments, audit = reconcile(source,refs)
    assert data('投资/历史补充.json') == adjustments
    assert data('投资/历史核对.json') == audit
    # Check adjustments by year and category against the original, unadjusted totals.
    for item in audit:
        group = [r for r in adjustments if r['日期'] == item['年份']]
        terms, _ = summarize(group)
        for k in KEYS:
            assert Decimal(item['明细'][k])+terms[k] == Decimal(item['年报'][k])
    doc = PAGE.read_text()
    ids = PageIds()
    ids.feed(doc)
    ids.close()
    assert {'assets', 'cash', 'annual-balance', 'year-rows'} <= ids.seen
    payload = json.loads(re.search(r'<script id="finance-source" type="application/json">(.*?)</script>',doc,re.S).group(1))
    rows = list(book.ledger_rows())
    assert payload['rows'] == [[r.get(k) if k == '用途标记' else r.get(k,'') for k in payload['fields']] for r in rows]
    assert payload['adjustments'] == adjustments and payload['audit'] == audit
    assert set(payload['transfers']) == set(TRANSFERS)
    assert set(payload['refundReceipts']) == set(REFUND_RECEIPTS)
    assert payload['rewards'] == book.reward_links() and set(payload['retired']) == excluded
    indexed = {r['id']:r for r in rows}
    for key,receipt in payload['rewards'].items():
        linked = indexed[key]
        assert linked['日期']==receipt['到账日期'] and linked['币种']==receipt['币种']
        assert linked['状态']=='已入账' and Decimal(linked['金额'])==Decimal(str(receipt['确认到账']))
    assert payload['fx'] == book.exchange_rates.load()
    today = datetime.now(ZONE).date().isoformat()
    projected, pending = book.consolidated(rows + adjustments, payload['fx'], today)
    assert data('投资/待折算.json') == pending
    annual = list(book.annual(projected, refs, today))
    assert data('投资/重算结果.json') == annual
    assert data('投资/分币种年报.json') == list(book.annual(rows+adjustments, refs, today))
    if annual:
        cash = sum(Decimal(r['金额']) * (-1 if r['类型'] in ('支出','收入冲减') else 1) for r in projected)
        assert annual[-1]['资产总计'] + sum(r['资金往来净额'] for r in annual) == cash
    print(f'{PAGE.name} 已核对 {len(rows)} 笔流水、{len(audit)} 期历史、{len(adjustments)} 项补充。')


def test_insights():
    """Use fictional transactions only; no input or saved insights are needed."""
    import insights as ai
    now = datetime(2028, 2, 13, tzinfo=ZONE)

    def tx(day, category, value, kind='支出'):
        return dict(日期=day, 类型=kind, 分类=category, 金额=str(value), 币种='CNY', 状态='已入账',
                    id='hidden-id', 备注='hidden-note', 账号='hidden-account', 商户='hidden-shop')

    sample = [
        tx('2027-11-05', '通信', 20), tx('2027-12-05', '通信', 20), tx('2028-01-06', '通信', 20),
        tx('2027-11-11', '数字订阅', 40), tx('2028-01-11', '数字订阅', 40),
        tx('2027-12-15', '餐饮', 880), tx('2027-12-16', '酒店', 600),
        tx('2028-01-13', '餐饮', 45), tx('2028-01-14', '餐饮', 25),
        tx('2028-02-01', '数码', 60), tx('2028-02-01', '数码', 40),
        tx('2028-02-02', '数码', 10, '退款'), tx('2028-02-03', '投资亏损', 55),
        tx('2028-02-02', '退款回款', 5, '收入'), tx('2028-02-03', '家庭支持', 250, '收入'),
        tx('2028-02-03', '公积金', 400, '收入'), tx('2028-02-04', '预付充值', 800),
        tx('2028-02-04', '住房押金', 2000),
        tx('2028-02-04', 'hidden-label', 20), tx('2028-02-05-hidden', '交通', 1000),
        tx('2028-02-14', '酒店', 800), dict(tx('2028-02-06', '餐饮', 99), 状态='待确认'),
    ]
    with tempfile.TemporaryDirectory() as folder, patch.object(ai, 'FILE', Path(folder)/'mock.json'), \
            patch.object(ai, 'ledger_rows', return_value=sample), patch.object(ai.exchange_rates, 'load', return_value={}):
        meta, records = ai.report(now)
        summary = ai.brief(meta, records)
        assert not ai.FILE.exists()
        first = ai.daily(meta, records)
        assert first['needsUpdate'] and first['fingerprint'] == meta['fingerprint']
        assert '前十二月同期均值' not in first['同期比较']
        assert 'hidden-' not in json.dumps(first, ensure_ascii=False)
        ai.FILE.write_text(json.dumps(dict(fingerprint=meta['fingerprint'], items=[{}])))
        assert not ai.daily(meta, records)['needsUpdate']
        ai.FILE.write_text(json.dumps(dict(fingerprint=meta['fingerprint'], items=[])))
        quiet = ai.daily(meta, records)
        assert not quiet['needsUpdate'] and '近60日大额支出' not in quiet
        assert quiet['本月至今'] == summary['本月至今']
        assert ai.daily(meta, [])['本月至今'] is None
        # A short February and the year boundary still form a twelve-month basis.
        period = dict(asOf='2026-03-30')
        compared = [('2025-%02d-01'%m,'支出','餐饮',Decimal('12.00')) for m in range(3,13)]
        compared += [('2026-01-30','支出','餐饮',Decimal('12.00')),
                     ('2026-01-31','支出','交通',Decimal('400')),
                     ('2026-02-28','支出','交通',Decimal('12.06')),
                     ('2026-03-01','收入','工资',Decimal('100'))]
        complete = ai.month_baseline(period, compared)
        assert complete['起始月']=='2025-03' and complete['资料不足月份']==[]
        assert complete['前十二月同期均值']['净支出']=='12.01'
        assert complete['前十二月同期均值']['结余']=='-12.01'
        gap = ai.month_baseline(dict(period, unpricedPeriods=['2026-01']), compared[1:])
        assert gap['资料不足月份']==['2025-03','2026-01'] and '前十二月同期均值' not in gap
    assert meta['booked'] == 15 and 'hidden-' not in json.dumps(summary, ensure_ascii=False)
    assert summary['本月至今']['普通收入'] == '0.00'
    assert summary['本月分类']['退款']['退款回款'] == ['5.00', 1, '5.00']
    assert not any(category in TRANSFERS for _, _, category, _ in records)
    assert summary['本月剩余天数'] == 16 and summary['本月至今']['净支出'] == '105.00'
    assert summary['最近三个完整月分类']['2028-01']['支出']['餐饮'] == ['70.00', 2, '45.00']
    assert summary['前三月同期分类']['2028-01']['支出']['餐饮'] == ['45.00', 1, '45.00']
    assert summary['相邻月同额候选'] == [dict(分类='通信', 每笔='20.00', 笔数=3,
                                         日期=['2027-11-05','2027-12-05','2028-01-06'])]
    # The 60-day window includes today, and same-day groups expose both sum and largest.
    large = summary['近60日大额支出']
    assert large[0]['日期'] == '2027-12-16'
    assert large[1] == dict(日期='2028-02-01', 分类='数码', 总额='100.00', 笔数=2, 最大一笔='60.00')
    assert all(x['分类'] not in ('未列分类', '投资亏损') for x in large)

    base = dict(year='2028', type='支出', status='已入账')
    legacy = dict(title='查看通信费用', body='账本有 1 笔。', filter=dict(base, month='01', category='通信'))
    item = dict(title='查看两日开销', body='核对这 2 天。', metric='¥145', action='核对明细',
                filter=dict(base, days=['2028-01-13','2028-02-01'], categories=['数码','餐饮']))

    def validate(second):
        return ai.validate(dict(fingerprint=meta['fingerprint'], items=[legacy,second]), meta, records)

    for optional in ([], [item]):
        assert ai.validate(dict(fingerprint=meta['fingerprint'], items=optional), meta, records) == optional
    assert validate(item) == [legacy, item]
    assert validate(dict(item, filter=dict(base, months=['01','02'], categories=['餐饮','数码'])))
    invalid = [
        dict(days=['2028-01-13','2028-02-02']), dict(days=['2028-01-13','2028-01-06'], category='餐饮'),
        dict(days=['2028-01-13','2027-12-15']), dict(days=['2028-01-13','2028-02-30']),
        dict(days=['2028-01-13']*2), dict(days=['2028-01-13'], month='01'),
        dict(days=['2028-01-13'], months=['01']), dict(month='01', months=['01']),
        dict(days=['2028-01-%02d' % i for i in range(1,32)] + ['2028-02-01']),
        dict(months=['1']), dict(months=['01','13']), dict(months=[]), dict(months='01'),
        dict(categories=['餐饮','hidden-label']), dict(category='餐饮', categories=['餐饮']),
        dict(categories=[[]]), dict(categories=[]), dict(days=[]), dict(days=[None]),
    ]
    bad_items = [dict(item,filter=dict(base,**bad)) for bad in invalid] + [
        dict(item,metric='无金额'), dict(item,metric='1'+'字'*24), dict(item,action='View'),
        dict(item,action='字'*17), dict(item,action='查看账号'), dict(item,extra='unsupported'),
    ]
    for bad in bad_items:
        try:
            validate(bad)
        except ValueError:
            continue
        raise AssertionError(f'Unexpectedly accepted insight: {bad}')


if __name__ == '__main__':
    test_internal_movements()
    test_corrections()
    test_corrected_purchase_amount()
    test_purpose_tags()
    test_rewards()
    test_fx()
    test_reconciliation()
    test_transfers()
    test_scan()
    test_mixed_inbox()
    test_inbox_migration()
    test_insights()
    test_data()
    check = '演示隔离' if scanner.DEMO else '截图去重与时区'
    print(f'核对通过。已验证跨期对账、多币种退款、离线缓存、手填汇率、{check}和报表。')
