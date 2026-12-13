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
        env = patch.dict(os.environ, FOLIO_DEMO='0', FOLIO_BRIEF_DIR=str(self.directory))
        env.start()
        self.addCleanup(env.stop)
        settings = patch.multiple(briefing, ROOT=self.project, clock=lambda: self.now)
        settings.start()
        self.addCleanup(settings.stop)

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

    def test_demo_never_touches_private_files_even_when_present(self):
        briefing.save(self.payload)
        with patch.dict(os.environ, FOLIO_DEMO='1'), patch.object(briefing, 'private_folder', side_effect=AssertionError):
            records = briefing.history()
            self.assertEqual(len(records), 1)
            self.assertNotIn(self.item, records[0]['items'])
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
