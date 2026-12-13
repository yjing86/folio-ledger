"""Use a temporary equipment store and synthetic ledger entries only."""
from copy import deepcopy
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import assets
from folio import ledger


class AssetIntakeTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / 'inventory' / 'items.json'
        base = dict(日期='2021-06-01', 分类='数码', 状态='已入账', 类型='支出', 币种='USD', 金额='780.25')
        self.rows = [dict(base, id='order'), dict(base, id='warranty', 币种='HKD', 金额='590'),
                     dict(base, id='repair', 日期='2022-01-04', 币种='CNY', 金额='82.90'),
                     dict(base, id='resale', 日期='2023-12-05', 类型='收入', 分类='二手', 金额='429.99')]
        overrides = patch.multiple(assets, DEMO=False, FILE=self.file, ledger_rows=lambda: iter(self.rows))
        overrides.start()
        self.addCleanup(overrides.stop)
        self.order = ['purchase', 'order', '--name', '示例相机', '--category', '影像', '--warranty', '2023-05-31']

    def read(self):
        return json.loads(self.file.read_text())

    def test_lifecycle_preserves_each_original_currency_without_extra_postings(self):
        before = deepcopy(self.rows)
        ident = assets.main(self.order)['asset']
        self.assertFalse(assets.main(self.order)['changed'])
        for event in (['extra', 'warranty', '--name', '延保', '--included'],
                      ['extra', 'repair', '--name', '维修'], ['sale', 'resale']):
            params = event + ['--asset', ident]
            self.assertTrue(assets.main(params)['changed'])
            self.assertFalse(assets.main(params)['changed'])
        item, = self.read()
        self.assertEqual((item['price'], item['currency'], item['warranty']), (780.25, 'USD', '2023-05-31'))
        self.assertEqual(item['links'], ['order'])
        self.assertEqual([(e['date'], e['amount'], e['currency'], e['included'], e['links']) for e in item['extras']],
                         [('2021-06-01', 590, 'HKD', True, ['warranty']),
                          ('2022-01-04', 82.90, 'CNY', False, ['repair'])])
        self.assertEqual((item['end'], item['sale'], item['saleCurrency'], item['saleLinks']),
                         ('2023-12-05', 429.99, 'USD', ['resale']))
        self.assertTrue(item['sync'] and item['saleSync'] and all(e['sync'] for e in item['extras']))
        self.assertEqual(len(list((self.file.parent / '备份').glob('*.json'))), 3)
        self.assertEqual(self.rows, before)

    def test_rejects_unknown_ambiguous_or_ineligible_rows(self):
        original = self.rows[0]
        for change in (dict(id='missing'), dict(状态='忽略'), dict(状态='待确认'), dict(类型='收入'),
                       dict(类型='退款'), dict(分类='礼物'), dict(用途标记='给对象'), dict(分类='账户转账'),
                       dict(备注='分期首付'), dict(币种='usd'), dict(金额='0.00'), dict(金额='1.255'),
                       dict(日期='2999-01-01'), dict(来源='历史补充')):
            self.rows[0] = dict(original, **change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                assets.main(self.order)
        self.rows = [original, original]
        with self.assertRaisesRegex(ValueError, '不唯一'):
            assets.main(self.order)
        self.assertFalse(self.file.exists())

    def test_additional_receipt_evidence_keeps_one_charge(self):
        folder = self.file.parent.parent / 'book' / '流水'
        folder.mkdir(parents=True)
        payment = dict(self.rows[0], 时区='America/Los_Angeles', 汇率='6.55')
        del payment['id']
        evidence = [
            ('first', dict(sources=[dict(kind='image'), dict(kind='image')], rows=[payment])),
            ('later', dict(supplementOf='first', transactionId='scan-first-0', sources=[dict(kind='text')],
                           note='同一台设备', rows=[])),
        ]
        for name, record in evidence:
            (folder / (name + '.json')).write_text(json.dumps(record))
        with patch.object(ledger, 'BOOK', folder.parent), patch.object(assets, 'ledger_rows', ledger.scan_rows):
            command = ['purchase', 'scan-first-0', *self.order[2:]]
            self.assertTrue(assets.main(command)['changed'])
            self.assertFalse(assets.main(command)['changed'])
            rows = list(ledger.scan_rows())
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['汇率'], '6.55')
        item, = self.read()
        self.assertEqual((item['currency'], item['price'], item['links']), ('USD', 780.25, ['scan-first-0']))

    def test_conflicts_leave_existing_inventory_unchanged(self):
        ident = assets.main(self.order)['asset']
        assets.main(['extra', 'repair', '--asset', ident, '--name', '维修'])
        self.rows.append(dict(self.rows[-1], id='early', 日期='2021-12-01'))
        before = self.file.read_bytes()
        for event in (['extra', 'order', '--asset', ident, '--name', '重复'],
                      ['extra', 'repair', '--asset', 'other', '--name', '用错设备'],
                      ['extra', 'warranty', '--asset', 'missing', '--name', '未登记设备'],
                      ['sale', 'warranty', '--asset', ident], ['sale', 'early', '--asset', ident]):
            with self.subTest(event=event), self.assertRaises(ValueError):
                assets.main(event)
        self.assertEqual(self.file.read_bytes(), before)

    def test_retry_after_interruption_preserves_private_snapshot(self):
        ident = assets.main(self.order)['asset']
        before = self.file.read_bytes()
        event = ['extra', 'repair', '--asset', ident, '--name', '维修']
        with patch.object(assets.os, 'replace', side_effect=OSError('unavailable')), self.assertRaises(OSError):
            assets.main(event)
        self.assertEqual(self.file.read_bytes(), before)
        backup, = (self.file.parent / '备份').glob('*.json')
        self.assertEqual(backup.read_bytes(), before)
        self.assertEqual(backup.stat().st_mode & 0o077, 0)
        self.assertTrue(assets.main(event)['changed'])
        self.assertEqual(len(self.read()[0]['extras']), 1)

    def test_demo_cannot_read_or_write(self):
        with patch.object(assets, 'DEMO', True), patch.object(assets, 'ledger_rows') as rows:
            with self.assertRaisesRegex(ValueError, '演示'):
                assets.main(self.order)
            rows.assert_not_called()
        self.assertFalse(self.file.parent.exists())


if __name__ == '__main__':
    unittest.main()
