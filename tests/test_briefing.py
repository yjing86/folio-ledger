"""Exercise the local briefing with synthetic inputs and isolated storage."""
from contextlib import redirect_stderr
from datetime import datetime, timedelta
import io
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import briefing


class BriefingTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.directory = root / 'personal' / 'briefings'
        self.project = root / 'project'
        (self.project / 'data' / 'local').mkdir(parents=True)
        self.now = datetime(2028, 3, 1, 8, 59, tzinfo=ZoneInfo('Asia/Shanghai'))
        self.item = dict(area='health', title='确认一条导入记录', body='昨天有一条记录需要复核来源。', source='演示记录',
                         action='查看餐食', href='#health/meals')
        self.payload = dict(date='2028-03-01', items=[self.item])
        self.trend = dict(type='trend', area='finance', title='周均变化', body='首周和第三周相差十元。',
                          source='演示账本', rows=[dict(label='首周', value=0), dict(label='次周', value=-2.5),
                                               dict(label='第三周', value=10)], unit='元')
        self.order = ['health', 'assets', 'finance']
        env = patch.dict(os.environ, FOLIO_DEMO='0', FOLIO_BRIEF_DIR=str(self.directory))
        env.start()
        self.addCleanup(env.stop)
        settings = patch.multiple(briefing, ROOT=self.project, clock=lambda: self.now)
        settings.start()
        self.addCleanup(settings.stop)

    def test_sections_roundtrip_and_keep_existing_action_keys(self):
        saved = briefing.save(self.payload)
        self.now += timedelta(minutes=10)
        data = dict(self.payload, blocks=[self.trend], sections=[
            dict(title='午饭前', cards=['item:0', 'meals'], wide='meals'),
            dict(title='最近几周', cards=['block:0', 'finance'])],
            notes=dict(meals=dict(source='昨日记录', body='午餐前先核对上一餐。', beforeMeal='午餐')),
            moments=[dict(at='2028-02-29T20:00-08:00', label='核对记录'),
                     dict(at='2028-03-01T14:30+08:00', label='准备出门')],
            expires={'item:0': '2028-03-01T18:00+08:00'})
        revised = briefing.save(data)
        self.assertEqual(revised['generatedAt'], saved['generatedAt'])
        self.assertNotEqual(revised['updatedAt'], saved['generatedAt'])
        self.assertEqual(briefing.load_today(), revised)
        self.now += timedelta(minutes=4)
        replaced = briefing.save(dict(data, items=[dict(self.item, title='核对其他记录')]))
        self.assertNotEqual(replaced['generatedAt'], revised['generatedAt'])

    def test_daily_choices_contain_actions_only_and_require_an_explicit_slot(self):
        note = dict(body='今晚按实际时间选一种活动。', source='近期安排',
                    options=[dict(label='有空', body='吃完饭出门走走。'), dict(label='忙', body='在家收拾一下。')])
        panels = [dict(title='今天的安排', cards=['wellbeing', 'item:0'])]
        def payload(n):
            return dict(self.payload, sections=panels, notes={'wellbeing': n})
        simple = dict(body='今晚顺路走一段。', source='近期安排')
        self.assertEqual(briefing.save(payload(simple))['notes']['wellbeing'], simple)
        for basis in ('activity', 'sleep'):
            self.assertEqual(briefing.save(payload(dict(simple, basis=basis)))['notes']['wellbeing']['basis'], basis)
        saved = briefing.save(payload(note))
        options = note['options']
        for data in [dict(self.payload, sections=panels), dict(self.payload, notes={'wellbeing': note}),
                     *[payload(dict(note, basis=v)) for v in ('', 'medical', 'activity ', None, [], 3)],
                     payload(dict(note, body='最近测得一百斤。')), payload(dict(note, source='步数 8800')),
                     payload(dict(note, options=[options[0], dict(options[1], body='<b>')])),
                     payload(dict(note, options=[options[0], dict(options[1], body='计划 12 kg')])),
                     payload(dict(note, options=[options[0], dict(options[1], label='有空')])),
                     payload(dict(note, options=[options[0], dict(options[1], href='#today')])),
                     *[payload(dict(note, options=v)) for v in ([], None, 'test', [None, None], options[:1], options * 2)]]:
            with self.assertRaises(ValueError):
                briefing.save(data)
        self.assertEqual(briefing.load_today(), saved)

    def test_invalid_layout_cannot_inject_markup_hide_decisions_or_repeat_a_live_panel(self):
        saved = briefing.save(self.payload)
        for section in [{'title': '<button>', 'cards': ['item:0']}, {'title': '安排', 'cards': []},
                        {'title': '安排', 'cards': ['item:0', 'item:0']},
                        {'title': '安排', 'cards': ['item:0', 'block:0']},
                        {'title': '安排', 'cards': ['item:0'], 'wide': 'item:0'},
                        {'title': '安排', 'cards': ['finance', 'meals']},
                        {'title': '安排', 'cards': ['item:0'], 'onload': 'go()'},
                        {'title': '安排', 'cards': ['item:0', {}]}]:
            with self.assertRaises(ValueError):
                briefing.save(dict(self.payload, sections=[section]))
        for timing in [dict(notes={'meals': dict(body='测试', source='记录', beforeMeal='其他')}),
                       dict(notes={'finance': dict(body='测试', source='记录', beforeMeal='晚餐')}),
                       dict(notes={'unknown': {}}), dict(notes={'meals': {'body': '<b>', 'source': '记录'}}),
                       dict(expires={'summary': '2028-03-01T17:55+08:00'}),
                       dict(expires={'item:0': '2028-03-01T17:55'}),
                       dict(moments=[dict(at='2028-02-01T07:00+08:00', label='准备')]),
                       dict(moments=[dict(at='2028-03-01T08:00+08:00', label='原始体重')]),
                       dict(moments=[dict(at='2028-03-01T08:00-08:00', label='核对'),
                                     dict(at='2028-03-01T16:00+08:00', label='更早')])]:
            with self.assertRaises(ValueError):
                briefing.save(dict(self.payload, **timing))
        self.assertEqual(briefing.load_today(), saved)

    def test_headlines_for_local_wellbeing_and_meal_decisions(self):
        def note(title):
            return dict(title=title, body='用餐时再决定是否添加。', source='近几次记录')
        data = dict(self.payload, notes=dict(wellbeing=note('顺路散步'), meals=note('调料单放')),
                    sections=[dict(title='今日安排', cards=['wellbeing', 'meals', 'item:0'])])
        saved = briefing.save(data)
        self.assertEqual(saved['notes'], data['notes'])
        for key in ('meals', 'wellbeing'):
            for bad in ('', None, '体脂率', '测量 ８０ 斤', '7 kcal', '<strong>标签', '长' * 23):
                with self.assertRaises(ValueError):
                    briefing.save(dict(data, notes={**data['notes'], key: note(bad)}))
        self.assertEqual(briefing.load_today(), saved)

    def test_life_summary_has_no_outcome_and_preserves_the_day(self):
        saved = briefing.save(self.payload)
        summary = dict(area='life',title='趁午休出去走走',body='今天傍晚有雨，把散步放到午饭后。',
                       source='本地天气与日程',href='#health',action='查看近况')
        self.now += timedelta(seconds=40)
        revised = briefing.save(dict(self.payload,summary=summary))
        self.assertEqual(revised['generatedAt'],saved['generatedAt'])
        self.assertNotEqual(revised['updatedAt'],saved['generatedAt'])
        self.assertEqual(briefing.load_today(),revised)
        self.assertEqual(briefing.review_context()['recent'][0]['titles'][0],summary['title'])
        for invalid in [None,dict(summary,body='原始体重 70 kg'),dict(summary,href='https://example.org'),
                        dict(summary,area='finance'),dict(summary,source='AI')]:
            with self.assertRaises(ValueError):
                briefing.save(dict(self.payload,summary=invalid))
        self.assertEqual(briefing.load_today(),revised)

    def test_context_is_small_and_reports_unreadable_days_without_overwriting(self):
        briefing.save(dict(self.payload, blocks=[self.trend]))
        context = briefing.review_context()
        self.assertEqual(context['recent'], [dict(date=self.payload['date'],
                                                titles=[self.item['title'],self.trend['title']])])
        self.assertNotIn(self.trend['body'], str(context))
        path = next(self.directory.glob('*.json'))
        path.write_text('{')
        self.assertEqual(briefing.review_context()['unreadable'], [self.payload['date']])
        self.assertEqual(path.read_text(), '{')
        with patch.object(briefing,'demo_mode',return_value=True), patch.object(briefing,'history') as read:
            self.assertTrue(briefing.review_context()['demo'])
            read.assert_not_called()

    def test_scoped_evidence_roundtrips_without_changing_legacy_editions(self):
        data = dict(start='2028-02-01', end='2028-02-29', comparison='比上期少 2 笔',
                    next='确认上期支出', view='expense')
        item = dict(self.item, area='finance', href='#ledger', evidence=data)
        report = briefing.save(dict(self.payload, items=[item]))
        self.assertEqual(briefing.load_today(), report)
        legacy = briefing.save(self.payload)
        self.assertNotIn('evidence', legacy['items'][0])

    def test_evidence_cannot_escape_a_local_view_or_include_private_detail(self):
        data = dict(start='2028-02-01', end='2028-02-29', comparison='新增 1 笔', next='查看', view='page')
        for patch in [dict(start='2028-03-02'), dict(end='2028-02-30'), dict(next='https://invalid'),
                      dict(view='expense'), dict(view=[]), dict(comparison='心率'), dict(key='x')]:
            with self.subTest(patch=patch), self.assertRaises(ValueError):
                briefing.save(dict(self.payload, items=[dict(self.item, evidence={**data, **patch})]))

    def test_same_day_write_does_not_duplicate_or_invalidate_an_edition(self):
        self.assertIsNone(briefing.load_today())
        original = briefing.save(self.payload)
        path = self.directory / '2028-03-01.json'
        self.assertEqual(briefing.load_today(), original)
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.directory.stat().st_mode), 0o700)
        self.assertEqual(original['generatedAt'], '2028-03-01T08:59:00+08:00')
        quiet = dict(self.payload, items=[])
        with patch.object(Path, 'replace', side_effect=OSError('disk full')):
            with self.assertRaises(OSError):
                briefing.save(quiet)
        self.assertEqual(briefing.load_today(), original)
        self.assertEqual([path], list(self.directory.iterdir()))
        briefing.save(quiet)
        self.assertEqual(briefing.load_today()['items'], [])
        self.assertEqual([path], list(self.directory.iterdir()))

    def test_correct_locale_window_expires_on_leap_day_and_skips_missing_days(self):
        end = self.now
        for offset in (8, 7, 6, 2, 1):
            self.now = end - timedelta(days=offset)
            briefing.save(dict(self.payload, date=self.now.date().isoformat()))
        self.now = end
        self.assertIsNone(briefing.load_today())
        history = briefing.history()
        self.assertEqual([r['date'] for r in history], ['2028-02-29', '2028-02-28', '2028-02-24'])
        with self.assertRaises(ValueError):
            briefing.save(dict(self.payload, date='2028-02-29'))
        with self.assertRaises(ValueError):
            briefing.save(dict(self.payload, date='2028-03-02'))

    def test_rejects_malformed_duplicate_private_and_external_content(self):
        unsafe = [
            dict(href='https://example.invalid'), dict(href='#health?photo=1'), dict(href=[]),
            dict(href='#health/unknown'), dict(href='javascript:void(0)'), dict(href='#health%2Fmeals'),
            dict(body='蛋白指标 UACR 需要复核'), dict(body='报告 22 mg/dL'), dict(body='调整剂量'),
            dict(title='重复' * 14), dict(source='  '), dict(body='缺少来源\n请查看'),
            dict(area='other'), dict(area=[]), dict(notes='额外内容'), dict(body='123456789'),
            dict(body='＜iframe＞ 请点击'), dict(body='请查收 a＠example.invalid'),
        ]
        data = [dict(self.payload, items=[dict(self.item, **v)]) for v in unsafe]
        for key in ('source', 'action', 'href'):
            data.append(dict(self.payload, items=[{k: v for k, v in self.item.items() if k != key}]))
        data.extend([dict(self.payload, items=[self.item, self.item]), dict(self.payload, items=['x'] * 4),
                     dict(self.payload, generatedAt='manual'), dict(self.payload, items=None), [], None])
        for candidate in data:
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                briefing.save(candidate)
        self.assertFalse(self.directory.exists())

    def test_time_and_validation_checks_also_run_on_read(self):
        valid = briefing.save(self.payload)
        path = self.directory / '2028-03-01.json'
        for changed in (dict(valid, date='2028-02-29'), dict(valid, generatedAt='2028-03-01T10:00:00+08:00'),
                        dict(valid, generatedAt='2028-03-01T07:00:00'),
                        dict(valid, items=[dict(self.item, href='file:///tmp')])):
            path.write_text(json.dumps(changed))
            with self.assertRaises(ValueError):
                briefing.load_today()
        path.write_bytes(b'x' * (briefing.MAX_BYTES + 1))
        with self.assertRaises(ValueError):
            briefing.load_today()
        with redirect_stderr(io.StringIO()):
            self.assertEqual(briefing.history(), [])
            self.assertEqual(briefing.history(include_failures=True),
                             [dict(date='2028-03-01',unreadable=True,items=[],blocks=[])])

    def test_composed_edition_roundtrips_and_preserves_snapshot_order(self):
        blocks = [self.trend]
        for index, kind in enumerate(['note', 'checklist', 'compare', 'timeline', 'timeline']):
            block = dict(type=kind, area='life', title=f'项目 {index}', body=f'待确认事项 {index}。', source='演示清单',
                         href='#health/records', action='核对日期')
            if kind != 'note':
                block['rows'] = [dict(label=f'2028-03-01 {i:02}:30', value='记录待确认') for i in range(12)]
            blocks.append(block)
        edition = dict(self.payload, blocks=blocks, order=self.order)
        report = briefing.save(edition)
        self.assertEqual(briefing.load_today(), report)
        self.assertEqual(briefing.history()[0]['blocks'], blocks)
        self.assertEqual(report['order'], self.order)
        self.assertEqual(set(report), {'date', 'items', 'blocks', 'order', 'generatedAt'})
        # Legacy editions and a quiet day with no headline can still be read.
        briefing.save(dict(self.payload, items=[], blocks=[self.trend]))
        self.assertEqual(len(briefing.load_today()['blocks']), 1)
        briefing.save(self.payload)
        self.assertNotIn('blocks', briefing.load_today())
        self.assertNotIn('order', briefing.load_today())

    def test_career_items_and_blocks_keep_original_snapshot_order(self):
        item = dict(area='career', title='确认测评截止时间', body='今晚有一场待核对的测评，请以邀请中的日期为准。',
                    source='演示求职记录', href='#career', action='查看求职进度')
        block = dict(type='timeline', area='career', title='预留面试准备时间', body='明天的两场面试相隔一小时。',
                     source='演示面试安排', href='#career', action='核对安排',
                     rows=[dict(label='10:00', value='第一场面试'), dict(label='11:00', value='第二场面试')])
        edition = dict(self.payload, items=[item], blocks=[block], order=self.order)
        saved = briefing.save(edition)
        self.assertEqual(briefing.load_today()['items'], [item])
        self.assertEqual(briefing.history()[0]['blocks'], [block])
        self.assertEqual(saved['order'], self.order)
        for change in (dict(order=self.order + ['career']), dict(order=['career', 'assets', 'health']),
                       dict(items=[dict(item, href='#career?token=private')]), dict(blocks=[dict(block, href='#career/details')])):
            with self.subTest(change=change), self.assertRaises(ValueError):
                briefing.save(dict(edition, **change))
        self.assertEqual(briefing.load_today(), saved)

    def test_invalid_block_shapes_never_replace_a_valid_edition(self):
        valid = briefing.save(self.payload)
        wrong = [
            dict(type='other'), dict(type=[]), dict(rows=None), dict(rows=[]),
            dict(rows=[{'label': '本月', 'value': 1}] * 13),
            dict(rows=[{'label': '一', 'value': 1, 'url': 'x'}]), dict(rows=[{}]),
            dict(unit='一二三四五六七'), dict(unit='mg'), dict(unit='<a>'),
            dict(type='compare'), dict(type='note'), dict(title=self.item['title']),
            dict(body=self.item['body']), dict(body='一' * 201), dict(source='未知'),
            dict(source='个人资料' * 8), dict(action='仅按钮'), dict(href='#health'),
            dict(action='查看', href='//example.invalid'), dict(script='a'),
        ]
        for value in (True, '5', '12%', {}, float('inf'), float('-inf'), float('nan'), 10**400):
            wrong.append(dict(rows=[{'label': '本周', 'value': value}]))
        blocks = [[dict(self.trend, **v)] for v in wrong]
        blocks.extend([None, {}, [None], [self.trend] * 7, [self.trend, dict(self.trend, title='另一个标题')]])
        for entries in blocks:
            with self.subTest(entries=entries), self.assertRaises(ValueError):
                briefing.save(dict(self.payload, blocks=entries))
        for order in ('finance', None, [], ['health', 'health', 'assets'], ['health', 'finance', 'unknown'],
                      ['finance', 'assets', {}], self.order * 2):
            with self.subTest(order=order), self.assertRaises(ValueError):
                briefing.save(dict(self.payload, order=order))
        self.assertEqual(briefing.load_today(), valid)

    def test_rows_and_saved_metadata_are_verified_before_display(self):
        block = dict(type='compare', area='life', title='通勤方式', source='演示行程', body='两次到达间隔十五分钟。')
        for label, value in [('首班', 8), ('一' * 27, '值'), ('行程', '备注' * 25), ('跳转', 'https://example.invalid'),
                             ('写入', '<script>'), ('体重', '65 kg'), ('家庭地址', '１２３４５６７８９')]:
            with self.subTest(label=label, value=value), self.assertRaises(ValueError):
                briefing.save(dict(self.payload, blocks=[dict(block, rows=[dict(label=label, value=value)])]))
        saved = briefing.save(dict(self.payload, blocks=[self.trend]))
        path = self.directory / '2028-03-01.json'
        for changed in (dict(saved, generatedAt='2028-03-01X08:59:00+08:00'),
                        dict(saved, blocks=[dict(self.trend, rows=[dict(label='本周', value='bad')])]),
                        dict(saved, token='extra'), dict(saved, order=[])):
            path.write_text(json.dumps(changed))
            with self.assertRaises(ValueError):
                briefing.load_today()
        with self.assertRaises(ValueError):
            briefing.decode(b'{"rows":[{"value":1,"value":2}]}')

    def test_full_length_editions_remain_readable_after_serialization(self):
        blocks = [dict(type='checklist', area='life', title=f'注意事项 {i}', body='当' * 199 + str(i),
                       source='演示清单', rows=[dict(label='月' * 26, value='日' * 48)] * 12) for i in range(6)]
        saved = briefing.save(dict(self.payload, blocks=blocks))
        self.assertEqual(saved, briefing.load_today())

    def test_demo_never_touches_private_files_even_when_present(self):
        briefing.save(self.payload)
        with patch.dict(os.environ, FOLIO_DEMO='1'), patch.object(briefing, 'private_folder', side_effect=AssertionError):
            records = briefing.history()
            self.assertEqual(len(records), 1)
            self.assertNotIn(self.item, records[0]['items'])
            self.assertGreaterEqual(len(records[0]['blocks']), 2)
            briefing.validate({k: v for k, v in records[0].items() if k != 'generatedAt'}, self.now.date())
            self.assertEqual(briefing.load_today(), records[0])
            with self.assertRaises(ValueError):
                briefing.save(self.payload)
        self.assertEqual(briefing.load_today()['items'], [self.item])

    def test_path_guard_and_midnight_preserve_existing_files(self):
        previous = briefing.save(self.payload)
        with patch.dict(os.environ, FOLIO_BRIEF_DIR=str(self.project / 'data' / 'local' / 'wrong')):
            with self.assertRaises(ValueError):
                briefing.save(self.payload)
        with patch.object(briefing, 'clock', side_effect=[self.now, self.now + timedelta(days=1)]):
            with self.assertRaises(ValueError):
                briefing.save(dict(self.payload, items=[]))
        self.assertEqual(previous, briefing.load_today())
        path = self.directory / '2028-03-01.json'
        original = self.directory / 'original.json'
        path.replace(original)
        path.symlink_to(original)
        with self.assertRaises(ValueError):
            briefing.save(dict(self.payload, items=[]))
        with self.assertRaises(ValueError):
            briefing.load_today()
        self.assertEqual(json.loads(original.read_text()), previous)

    def test_demo_cli_is_read_only(self):
        def command(name):
            return subprocess.run([sys.executable, briefing.__file__, name], text=True,
                                  env=dict(os.environ, FOLIO_DEMO='1'), capture_output=True,
                                  input=json.dumps(self.payload), check=False)
        self.assertTrue(json.loads(command('status').stdout)['demo'])
        self.assertIsInstance(json.loads(command('today').stdout)['items'], list)
        self.assertEqual(len(json.loads(command('history').stdout)), 1)
        self.assertNotEqual(command('save').returncode, 0)
        self.assertFalse(self.directory.exists())


if __name__ == '__main__':
    unittest.main()
