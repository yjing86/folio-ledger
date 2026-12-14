import csv
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from career import CN, datetime, demo, project, read_local, snapshot

NOW = datetime(2032, 2, 1, 10, tzinfo=CN)


def row(key, status='已提交'):
    return {'编号': key, '公司': '示例', '岗位': '研发', '地点': '北京', '状态': status, '求职类别': '中国全职',
            '通知截止日期': '2032-04-30（岗位）', '提交时间/证据': '2032-01-01 private-receipt',
            '资格或资料待确认': 'private-note', '岗位/投递链接': 'https://example.org/private-token'}


class CareerTests(unittest.TestCase):
    def test_conservative_status(self):
        for s in ['已核查待补资料', '本人报告已投递', '待登录', '未提交', '待本人检查', '未知']:
            self.assertFalse(project('1', row('1', s), {})['applied'])
        self.assertEqual(project('1', row('1', '已提交（本人放弃）'), {})['outcome'], '其他结束')

    def test_activities_overlap_but_flow_does_not(self):
        obj = project('1', row('1', 'AI 面试已完成（测评待确认）'), {'assessment': 'invited'})
        d = snapshot(dict(records=[obj], stale=0), NOW, True)
        self.assertEqual((d['applied'], d['assessment'], d['interview']), (1, 1, 1))
        self.assertEqual((obj['stage'], obj['interview'], obj['deadline']), ('面试', 'done', ''))
        self.assertNotIn('records', d)
        self.assertNotIn('private-', json.dumps(obj))

    def test_expiration_is_not_rejection(self):
        event = dict(deadline='2032-01-31T18:00:00-08:00', event='笔试截止（推算）')
        obj = project('1', row('1', '已收到 OA 邀请'), event)
        data = dict(records=[obj], stale=0)
        self.assertTrue(snapshot(data, NOW.replace(minute=0, hour=9))['upcoming'][0]['estimated'])
        self.assertEqual(snapshot(data, NOW)['overdue'], 1)
        self.assertEqual(obj['outcome'], '进展中')
        closed = project('2', row('2', '已拒绝'), {**event, 'assessment':'invited'})
        self.assertEqual(closed['deadline'], '')

    def test_tracker_and_reviewed_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            source = p/'jobs.csv'
            (p/'归档').mkdir()
            def write(path, rows):
                with path.open('w', encoding='utf-8-sig', newline='') as out:
                    w = csv.DictWriter(out, fieldnames=row('1').keys())
                    w.writeheader()
                    w.writerows(rows)
            write(source, [row('1'),row('2','已拒绝')])
            write(p/'归档'/'历史岗位筛查.csv', [row('1'),row('3')])
            (p/'config.json').write_text(json.dumps(dict(source=str(source))))
            notes = {'archive-1': dict(match='示例', status='已提交', applied=True, sameAs='1'),
                     '2':dict(match='示例', status='已提交', interview='invited')}
            (p/'evidence.json').write_text(json.dumps(notes))
            d = snapshot(read_local(p), NOW)
            self.assertEqual((d['applied'], d['submissions'], d['stale'], d['interview']), (2,3,1,0))
            write(source, [row('1'),row('1')])
            self.assertRaises(ValueError, read_local, p)

    def test_demo_is_standalone(self):
        self.assertEqual(len(snapshot(demo(NOW), NOW)['upcoming']), 3)


if __name__ == '__main__':
    unittest.main()
