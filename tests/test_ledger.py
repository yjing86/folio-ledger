"""按当前数据源核对历史、明细、网页和年报。所有模拟写入均在临时目录。"""
import json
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
from folio.reconciliation import KEYS, reconcile, summarize
from folio import ledger as book
import transactions as scanner


def data(name):
    return json.loads((DATA/name).read_text(), parse_float=Decimal)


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
            raise AssertionError('不能把奖励挂到已移除的重复流水')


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
    # 测试有符号差额、缺失年份、跨期投资、合并旧期间与后续补录。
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


def test_scan():
    with tempfile.TemporaryDirectory() as d, patch.object(scanner,'inbox',Path(d)), \
            patch.object(scanner,'folder',Path(d)/'isolated'):
        (Path(d)/'mock.png').write_bytes(b'not a real receipt')
        if scanner.DEMO:
            try:
                list(scanner.pending())
            except ValueError as exc:
                assert '演示' in str(exc)
                return
            raise AssertionError('演示环境不应读取截图')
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


def test_data():
    original = data('日常记账/历史流水.json')
    source = list(book.history_rows())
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
    # 逐年度、逐科目核实补充，不拿补齐后的结果作为下一轮基准。
    for item in audit:
        group = [r for r in adjustments if r['日期'] == item['年份']]
        terms, _ = summarize(group)
        for k in KEYS:
            assert Decimal(item['明细'][k])+terms[k] == Decimal(item['年报'][k])
    doc = PAGE.read_text()
    payload = json.loads(re.search(r'<script id="finance-source" type="application/json">(.*?)</script>',doc,re.S).group(1))
    rows = list(book.ledger_rows())
    assert payload['rows'] == [[r.get(k,'') for k in payload['fields']] for r in rows]
    assert payload['adjustments'] == adjustments and payload['audit'] == audit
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
        assert annual[-1]['资产总计'] == sum(Decimal(r['金额']) * (-1 if r['类型'] in ('支出','收入冲减') else 1)
                                              for r in projected)
    print(f'{PAGE.name} 已核对 {len(rows)} 笔流水、{len(audit)} 期历史、{len(adjustments)} 项补充。')


if __name__ == '__main__':
    test_corrections()
    test_rewards()
    test_fx()
    test_reconciliation()
    test_scan()
    test_data()
    check = '演示隔离' if scanner.DEMO else '截图去重与时区'
    print(f'核对通过。已验证跨期对账、多币种退款、离线缓存、手填汇率、{check}和报表。')
