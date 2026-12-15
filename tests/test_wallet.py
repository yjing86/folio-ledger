"""Exercise account identity, local card art, and fee semantics on fictitious rows."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from folio.wallet import account, build_checks, link_wallet_debits, panel, reminder_id, valid_url


CARD = dict(bank='Sample', name='Silver', network='Example', art='sample.webp',
            last4='0001', annualFee=50, feeCurrency='$', feeRule='Spend once')
US = 'America/New_York'


class WalletTests(unittest.TestCase):
    def test_existing_ids_and_distinct_monthly_and_annual_keys(self):
        tasks = build_checks({'中国信用卡': [CARD]}, US)
        self.assertEqual([(t[0], t[1], t[4], t[5], t[8]) for t in tasks],
                         [('还款', '0001', False, False, 'Asia/Shanghai'),
                          ('年费', '0001', False, False, 'Asia/Shanghai')])
        self.assertEqual(build_checks({'信用账户': [dict(CARD, note='')]}, US)[0][1], 'sample.webp')

    def test_same_suffix_is_rejected_until_a_new_key_is_given(self):
        with self.assertRaisesRegex(ValueError, 'reminderId'):
            build_checks({'中国信用卡': [CARD], '美国信用卡': [CARD]}, US)
        newer = dict(CARD, reminderId='travel_2')
        tasks = build_checks({'中国信用卡': [CARD], '美国信用卡': [newer]}, US)
        self.assertEqual([t[1] for t in tasks], ['0001', '0001', 'orbit-travel_2'])
        self.assertEqual(tasks[-1][8], US)
        for key in ['', None, 0, 'a/b', 'a:b', 'a' * 49]:
            with self.assertRaises(ValueError):
                reminder_id({'reminderId': key}, '0001')

    def test_hk_credit_defers_fees_only_and_keeps_both_payment_keys(self):
        dual = dict(CARD, accounts=[dict(last4='0001', currency='A', art='sample.webp'),
                                    dict(last4='0002', currency='B', art='secondary.jpg')])
        tasks = build_checks({'香港信用卡': [dual]}, US)
        self.assertEqual([task[1] for task in tasks], ['0001', '0002', '0001 / 0002'])
        self.assertEqual(tasks[1][7:], ['secondary', 'Asia/Hong_Kong', 'secondary.jpg'])
        self.assertEqual(tasks[-1][4:6], [True, False])
        self.assertEqual([t[0] for t in tasks], ['还款', '还款', '年费'])

    def test_debit_has_no_credit_grace_period_or_assumed_waiver(self):
        for amount, free in [(0, True), (50, False), (None, False)]:
            row, = build_checks({'香港借记卡': [dict(CARD, annualFee=amount)]}, US)
            self.assertEqual(row[4:6], [False, free])
            self.assertEqual(row[8], 'Asia/Hong_Kong')
            self.assertEqual('免收年费' in row[3], free)
        _, annual = build_checks({'中国信用卡': [dict(CARD, feeWaiver='card-term')]}, US)
        self.assertTrue(annual[5])

    def test_us_fee_defaults_are_per_account(self):
        checking = dict(name='A', rules=[], fee=0, note='', last4='0001')
        savings = dict(checking, name='B', last4='0002', defaultChecked=True)
        rows = build_checks({'美国借记卡': [dict(CARD, checking=checking, savings=savings)]}, US)
        self.assertEqual([(r[1], r[5], r[8]) for r in rows], [('0001', False, US), ('0002', True, US)])
        self.assertNotIn('满足以下', account(checking))
        self.assertIn('待核实', account(dict(checking, fee=None)))

    def test_standalone_debit_links_one_fee_with_no_credit_or_savings(self):
        row = dict(CARD, productId='sample', fee=0, rules=[], note='Balance',
                   openedMonth='2028-11', defaultChecked=True,
                   rewardSelections={'2028-11': 'Travel & food'})
        product = dict(id='sample', kind='debit')
        plans = link_wallet_debits([row], [product], 'cards/')
        self.assertEqual(plans, {'sample': '2028-11'})
        self.assertEqual(product['art'], 'cards/sample.webp')
        fee, = build_checks({'美国借记卡': [row]}, US)
        self.assertEqual(fee[:2], ['月费', '0001'])
        self.assertTrue(fee[5])
        self.assertEqual(fee[10], '2028-11')
        html = panel(row, '美国借记卡', 'cards/', {})
        self.assertIn('免月费', html)
        self.assertIn('2028-11 · Travel &amp; food', html)
        self.assertNotIn('储蓄', html)
        self.assertNotIn('年费', html)

    def test_category_reminder_is_independent_of_a_free_debit(self):
        row = dict(CARD, fee=0, defaultChecked=True, rules=[], monthlyCategory=True, reminderId='everyday',
                   rewardSelections={'2028-12': 'Groceries'}, openedMonth='2028-12')
        fee, choose = build_checks({'美国借记卡': [row]}, US)
        self.assertTrue(fee[5])
        self.assertEqual(choose[:2], ['返现选类', 'orbit-everyday'])
        self.assertFalse(choose[5])
        self.assertEqual(choose[8:], [US, 'sample.webp', '2028-12', {'2028-12': 'Groceries'}])
        for bad in [dict(row, openedMonth=None), dict(row, rewardSelections={'2028-00': 'x'}),
                    dict(row, rewardSelections={'2028-12': ' '})]:
            with self.assertRaises(ValueError):
                build_checks({'美国借记卡': [bad]}, US)

    def test_wallet_links_refuse_ambiguous_ids_credit_and_malformed_dates(self):
        row = dict(CARD, productId='sample', openedMonth='2028-11')
        sku = dict(id='sample', kind='debit')
        for items, products in [([row, row], [sku]), ([row], []), ([row], [dict(sku, kind='credit')]),
                                ([dict(row, openedMonth='2028-13')], [sku])]:
            with self.assertRaises(ValueError):
                link_wallet_debits(items, products, 'cards/')
        with self.assertRaises(ValueError):
            build_checks({'美国借记卡': [dict(CARD, checking={})]}, US)

    def test_markup_and_untrusted_links_stay_out_of_card_templates(self):
        card = dict(CARD, name='A & B <img>', feeRule='<script>bad()</script>',
                    url='javascript:alert(1)', artSource='https://example.test/a?x=1&y=2')
        html = panel(card, '信用卡', 'cards/', {})
        self.assertIn('A &amp; B &lt;img&gt;', html)
        self.assertIn('x=1&amp;y=2', html)
        self.assertNotIn('javascript:', html)
        self.assertNotIn('<script>', html)
        for link in ('https:example.test', 'https://u:p@example.test', 'data:text/html,', 'https://[', None):
            self.assertFalse(valid_url(link))
        with self.assertRaises(ValueError):
            panel(dict(CARD, art='../other/sample.jpg'), '信用卡', 'cards/', {})
        with self.assertRaises(ValueError):
            panel(CARD, '信用卡', 'cards/', {'sample': 'bad" onclick="bad()'})


if __name__ == '__main__':
    unittest.main()
