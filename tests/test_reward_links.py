"""Exercise receipt linking and both annual projections with synthetic data only."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
with patch.dict(os.environ, FOLIO_DEMO='1'):
    from folio import ledger
    import transactions as scanner


class RewardLinks(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.data = Path(stack.enter_context(TemporaryDirectory()))
        self.book = self.data / '日常记账'
        self.scans = self.book / '流水'
        self.scans.mkdir(parents=True)
        self.history = self.book / '历史流水.json'
        self.receipts = self.data / '薅羊毛' / '银行奖励.json'
        self.receipts.parent.mkdir()
        self.reports = self.data / '投资'
        self.reports.mkdir()
        stack.enter_context(patch.multiple(ledger, DATA=self.data, BOOK=self.book))
        stack.enter_context(patch.object(scanner, 'folder', self.scans))
        stack.enter_context(patch.dict(ledger.SETTINGS, {}, clear=True))
        stack.enter_context(patch.dict(ledger.CORRECTIONS, {}, clear=True))
        stack.enter_context(patch.object(ledger.exchange_rates, 'load', return_value={}))
        self.row = dict(id='export', 分类='银行奖励', 类型='收入', 币种='CNY', 金额='70.00',
                        日期='2023-12-31', 状态='已入账')
        self.link = dict(关联流水='export', 银行='Demo', 到账日期='2023-12-31',
                         币种='USD', 确认到账='10.00', 汇率='7')
        self.history.write_text(json.dumps([self.row]))
        self.receipts.write_text(json.dumps([self.link]))

    def report(self, name):
        return json.loads((self.reports / (name + '.json')).read_text())

    def build(self, income='70.00'):
        payload = json.loads(ledger.embed('/*source-rows*/', [dict(年度='2023', 收入年度=income)]))
        return [dict(zip(payload['fields'], values)) for values in payload['rows']]

    def test_page_only_build_does_not_write_reports(self):
        previous = self.reports / '重算结果.json'
        previous.write_text('old')
        files = set(self.reports.iterdir())
        payload = ledger.embed('/*source-rows*/', [dict(年度='2023', 收入年度='70.00')], write_reports=False)
        self.assertEqual(len(json.loads(payload)['rows']), 1)
        self.assertEqual(previous.read_text(), 'old')
        self.assertEqual(files, set(self.reports.iterdir()))

    def test_export_uses_original_cny_only_for_reconciliation(self):
        row, = self.build()
        self.assertEqual((row['币种'], row['金额']), ('USD', '10.00'))
        self.assertEqual(self.report('历史补充'), [])
        self.assertEqual(self.report('历史核对')[0]['明细']['收入年度'], '70.00')
        self.assertEqual(self.report('重算结果')[0]['收入年度'], 70)
        native = {r['币种']: r['收入年度'] for r in self.report('分币种年报')}
        self.assertEqual(native, {'CNY': 0, 'USD': 10})
        self.assertEqual(json.loads(self.history.read_text()), [self.row])

    def test_year_change_preserves_only_the_genuine_historical_gap(self):
        self.receipts.write_text(json.dumps([dict(self.link, 到账日期='2024-01-01', 汇率='7.25')]))
        self.build('75.00')
        self.assertEqual([r['金额'] for r in self.report('历史补充')], ['5.00'])
        totals = [(r['年份'], r['收入年度']) for r in self.report('重算结果')]
        self.assertEqual(totals, [('2023', 5), ('2024', 72.5)])

    def test_no_quote_does_not_revive_export_as_a_historical_adjustment(self):
        self.receipts.write_text(json.dumps([dict(self.link, 汇率='')]))
        self.build()
        self.assertEqual(self.report('历史补充'), [])
        self.assertEqual(self.report('重算结果')[0]['收入年度'], 0)
        self.assertEqual(self.report('待折算'), [dict(日期='2023-12-31', 币种='USD', 金额='10.00')])

    def test_scan_link_preserves_evidence_and_never_offsets_export(self):
        key = 'scan-first-0'
        item = dict(self.row, 分类='返现奖励', 备注='demo')
        del item['id']
        path = self.scans / 'first.json'
        path.write_text(json.dumps([item]))
        supplement = dict(supplementOf='first', transactionId=key, sources=[dict(kind='text')], note='memo')
        (self.scans / 'note.json').write_text(json.dumps(supplement))
        linked = dict(self.link, 关联流水=key, 确认到账='8.00', 币种='HKD', 汇率=0.9)
        self.receipts.write_text(json.dumps([self.link, linked]))
        rows = self.build()
        self.assertEqual([r['id'] for r in rows], ['export', key])
        self.assertEqual([r['id'] for r in ledger.history_rows()], ['export'])
        self.assertEqual([r['id'] for r in ledger.ledger_rows()], ['export', key])
        scan, = ledger.scan_rows()
        self.assertEqual((scan['来源'], scan['备注']), ('图文', 'demo · memo'))
        self.assertEqual((scan['币种'], scan['金额'], scan['汇率']), ('HKD', '8.00', '0.9'))
        self.assertEqual(self.report('历史补充'), [])
        self.assertEqual(self.report('重算结果')[0]['收入年度'], 77.2)
        self.assertEqual(json.loads(path.read_text()), [item])

    def test_unknown_removed_duplicate_and_wrong_kind_are_rejected(self):
        for links in ([dict(self.link, 关联流水='scan-missing-0')], [self.link, self.link]):
            self.receipts.write_text(json.dumps(links))
            with self.assertRaises(ValueError):
                self.build()
        self.receipts.write_text(json.dumps([self.link]))
        self.history.write_text(json.dumps([self.row, dict(self.row, id='kept')]))
        with patch.dict(ledger.CORRECTIONS, {'export': {'重复于': 'kept'}}):
            with self.assertRaises(ValueError):
                self.build()
        (self.scans / 'x.json').write_text(json.dumps([dict(self.row, 类型='支出')]))
        self.receipts.write_text(json.dumps([dict(self.link, 关联流水='scan-x-0')]))
        with self.assertRaises(ValueError):
            self.build()
        self.assertFalse(list(self.reports.iterdir()))

    def test_scan_reimport_compares_both_original_and_linked_reward_keys(self):
        self.history.write_text('[]')
        raw = dict(self.row, 金额='70', 商户='Demo', 渠道='', 备注='')
        del raw['id']
        path = self.scans / 'old.json'
        path.write_text(json.dumps([raw]))
        self.receipts.write_text(json.dumps([dict(self.link, 关联流水='scan-old-0')]))
        usd = dict(raw, 币种='USD', 金额='10', 备注='second screenshot')
        result = scanner._transactions([usd, dict(raw, 金额='70.00'), dict(usd, 类型='支出'),
                                        dict(usd, 日期='2024-01-01'), dict(usd, 金额='10.01')])
        self.assertEqual([r['状态'] for r in result], ['待确认', '待确认', '已入账', '已入账', '已入账'])
        self.assertEqual(result[0]['备注'], 'second screenshot')
        self.assertEqual(json.loads(path.read_text()), [raw])
        posted, = ledger.ledger_rows()
        self.assertEqual((posted['状态'], posted['币种'], posted['金额']), ('已入账', 'USD', '10.00'))

    def test_history_reimport_keeps_exact_receipt_and_export_dates_separate(self):
        self.receipts.write_text(json.dumps([dict(self.link, 到账日期='2024-01-02')]))
        raw = dict(self.row, 商户='Demo', 渠道='', 备注='')
        del raw['id']
        usd = dict(raw, 币种='USD', 金额='10', 日期='2024-01-02')
        result = scanner._transactions([raw, usd, dict(raw, 日期=usd['日期']), dict(usd, 日期=raw['日期'])])
        self.assertEqual([r['状态'] for r in result], ['待确认', '待确认', '已入账', '已入账'])
        self.assertEqual(json.loads(self.history.read_text()), [self.row])

    def test_invalid_manual_rate_cannot_silently_fall_back_to_cached_rate(self):
        quotes = {'2023-12-31': {'rates': {'USD': '1', 'CNY': '7'}}}
        for bad in ('-2', 0, '0', 'NaN', 'Infinity', '1000000.1', '1.0000000000001', '1e2'):
            with self.subTest(rate=bad):
                self.receipts.write_text(json.dumps([dict(self.link, 汇率=bad)]))
                with self.assertRaisesRegex(ValueError, '汇率'):
                    self.build()
                row = dict(self.row, 币种='USD', 汇率=bad)
                with self.assertRaisesRegex(ValueError, '汇率'):
                    ledger.consolidated([row], quotes, '2023-12-31')
        self.assertFalse(list(self.reports.iterdir()))


if __name__ == '__main__':
    unittest.main()
