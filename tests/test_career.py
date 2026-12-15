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

    def test_prefixed_phase_survives_a_tracker_update_without_reusing_the_invitation(self):
        for phrase, key in [('在线测评', 'assessment'), ('人才测评', 'assessment'),
                            ('AI 面试', 'interview'), ('在线笔试', 'assessment')]:
            with self.subTest(phrase=phrase):
                record = project('1',row('1', phrase + '已完成，待后续通知'), {})
                self.assertEqual((record['applied'], record[key], record['outcome'], record['deadline']),
                                 (True, 'done', '进展中', ''))
        for status in ['在线测评待核实', '在线测评未完成', '待确认面试邀请', '有在线笔试已完成的同学', '如已录用请报备', 'Offerless']:
            self.assertFalse(project('1', row('1',status), {'assessment':'invited'})['applied'])
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            source = p/'jobs.csv'
            with source.open('w', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=row('1').keys())
                writer.writeheader()
                writer.writerow(row('1', '在线测评已完成，待后续通知'))
            (p/'config.json').write_text(json.dumps(dict(source=str(source))))
            old = dict(match='示例', status='已收到在线测评邀请', assessment='invited',
                       deadline='2032-02-02T08:00:00+08:00')
            (p/'evidence.json').write_text(json.dumps({'1':old}))
            data = snapshot(read_local(p), NOW)
            self.assertEqual((data['applied'], data['stale'], data['upcoming']), (1, 1, []))
            self.assertEqual(data['records'][0]['assessment'], 'done')
            brief = snapshot(read_local(p), NOW, True)
            self.assertEqual(brief['updated'], data['updated'])
            self.assertNotIn('records', brief)
            self.assertNotIn('threads', brief)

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
            invite = row('4', '已收到面试邀请')
            invite['通知截止日期'] = '2032-02-02 11:00 北京时间'
            write(source, [row('1'), invite])
            notes['4'] = dict(match='示例', status=invite['状态'], sameAs='1')
            (p/'evidence.json').write_text(json.dumps(notes))
            d = snapshot(read_local(p), NOW)
            self.assertEqual((d['applied'], d['submissions'], d['interview']), (1, 3, 1))
            event, = d['upcoming']
            self.assertEqual((event['id'], event['deadline']), ('1', '2032-02-02T11:00:00+08:00'))
            write(source, [row('1'),row('1')])
            self.assertRaises(ValueError, read_local, p)

    def test_confirmation_requires_the_same_position_and_omits_private_fields(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            source = p/'jobs.csv'
            with source.open('w', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=row('1').keys())
                writer.writeheader()
                writer.writerows([row('1'), row('2'), row('3')])
            (p/'config.json').write_text(json.dumps(dict(source=str(source))))
            proof = dict(match='示例', status='已提交', role='研发', assessment='done',
                         confirmedOn='2032-01-04', summary='private-evidence')
            (p/'evidence.json').write_text(json.dumps({
                '1':proof, '2':dict(proof, role='其他岗位'), '3':dict(proof, assessment='invited')}))
            data = read_local(p, confirmed_only=True)
            self.assertEqual(data['stale'], 1)
            self.assertEqual(data['confirmed'], [dict(id='1', company='示例', role='研发',
                                                     confirmedOn='2032-01-04', completed=['assessment'])])
            self.assertNotIn('private-', json.dumps(data))
            self.assertNotIn('assessment', read_local(p)['records'][1])

    def tracker(self, attempts):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            source = p/'jobs.csv'
            notes = {}
            with source.open('w', encoding='utf-8', newline='') as out:
                w = csv.DictWriter(out, fieldnames=row('1').keys())
                w.writeheader()
                for key, status, day, ev in attempts:
                    record = row(key, status)
                    record['提交时间/证据'] = day
                    w.writerow(record)
                    notes[key] = dict(match='示例', status=status, **ev)
            (p/'config.json').write_text(json.dumps(dict(source=str(source))))
            (p/'evidence.json').write_text(json.dumps(notes))
            return read_local(p)

    def test_repeat_retains_interview_once_and_links_all_ids(self):
        invite = dict(event='面试截止', deadline='2032-02-02T10:00:00+08:00')
        data = self.tracker([
            ('1', '已提交', '2032-01-01', {}),
            ('2', '已收到面试邀请', '2032-01-02', dict(invite, sameAs='1')),
            ('3', '已收到面试邀请', '2032-01-02', dict(invite, sameAs='2', estimated=True)),
        ])
        d = snapshot(data, NOW)
        self.assertEqual((d['applied'], d['submissions'], d['interview']), (1, 3, 1))
        self.assertEqual(d['upcoming'], [dict(invite, id='1', company='示例', estimated=False,
                                              attemptIds=['1', '2', '3'])])
        r, = d['records']
        self.assertEqual((r['stage'], r['outcome'], r['deadline']), ('面试', '进展中', invite['deadline']))
        self.assertEqual(snapshot(data, NOW, True)['upcoming'], d['upcoming'])

    def test_independent_stages_roll_forward_without_counting_the_role_twice(self):
        data = self.tracker([
            ('1', '已收到测评邀请', '2032-01-01', dict(event='测评', deadline='2032-02-01T12:00:00+08:00')),
            ('2', '已收到面试邀请', '2032-01-02',
             dict(sameAs='1', event='面试', deadline='2032-02-01T02:00:00-08:00')),
        ])
        d = snapshot(data, NOW)
        self.assertEqual([e['event'] for e in d['upcoming']], ['测评', '面试'])
        self.assertEqual((d['applied'], d['assessment'], d['interview']), (1, 1, 1))
        later = snapshot(data, NOW.replace(hour=12))
        self.assertEqual((later['records'][0]['event'], later['overdue']), ('面试', 0))
        self.assertEqual(len(later['upcoming']), 1)
        after = snapshot(data, NOW.replace(hour=18))
        self.assertEqual((after['upcoming'], after['overdue']), ([], 1))

    def test_same_day_interview_conflicts_are_retained_in_both_input_orders(self):
        base = ('1', '已提交', '2032-01-01', {})
        def invite(key, when, estimated=False):
            return (key, '已收到面试邀请', '2032-01-02',
                    dict(sameAs='1', event='面试', deadline=when, estimated=estimated))
        early, late = '2032-02-01T12:00:00+08:00', '2032-02-01T15:00:00+08:00'
        invitations = [invite('2', late), invite('3', early), invite('4', '2032-02-01T04:00:00Z'),
                       invite('5', '2032-02-01T17:00:00+08:00', True)]
        for order in (invitations, invitations[::-1]):
            with self.subTest(order=order[0][0]):
                data = self.tracker([base, *order])
                d = snapshot(data, NOW)
                self.assertEqual((d['applied'], d['submissions'], d['interview']), (1, 5, 1))
                r, = d['records']
                self.assertEqual(r['deadline'], early)
                self.assertEqual([e['attemptId'] for e in r['deadlines']], ['3', '2'])
                for entries in (r['deadlines'], d['upcoming']):
                    self.assertEqual([e['deadline'] for e in entries], [early, late])
                    self.assertTrue(all(e['needsReview'] for e in entries))
                later = snapshot(data, NOW.replace(hour=13))
                self.assertEqual(later['records'][0]['deadline'], late)
                self.assertEqual(len(later['records'][0]['deadlines']), 2)
                self.assertEqual(len(later['upcoming']), 1)
                self.assertTrue(later['upcoming'][0]['needsReview'])
                self.assertEqual(snapshot(data, NOW.replace(hour=17))['overdue'], 1)

    def test_equivalent_offsets_do_not_create_a_conflict(self):
        data = self.tracker([
            ('1', '已收到面试邀请', '2032-01-01', dict(event='面试', deadline='2032-02-02T12:00:00+08:00')),
            ('2', '已收到面试邀请', '2032-01-01',
             dict(sameAs='1', event='面试截止', deadline='2032-02-02T04:00:00Z')),
        ])
        d = snapshot(data, NOW)
        self.assertEqual(len(d['upcoming']), 1)
        self.assertFalse(d['records'][0]['deadlines'][0]['needsReview'])
        self.assertFalse(d['upcoming'][0].get('needsReview'))

    def test_rescheduled_completed_or_closed_attempt_retires_old_invite(self):
        base = ('1', '已收到面试邀请', '2032-01-01',
                dict(event='面试', deadline='2032-02-02T16:00:00+08:00'))
        updated = dict(sameAs='1', event='面试', deadline='2032-02-03T16:00:00+08:00')
        rescheduled = self.tracker([base, ('2', '已收到面试邀请', '2032-01-02', updated)])
        self.assertEqual([e['deadline'] for e in snapshot(rescheduled, NOW)['upcoming']], [updated['deadline']])
        for status, outcome in [('面试已完成', '进展中'), ('已拒绝', '已拒绝'), ('已结束', '其他结束'),
                                ('已获聘', '已获 Offer')]:
            with self.subTest(status=status):
                data = self.tracker([base, ('2', status, '2032-01-02', updated)])
                d = snapshot(data, NOW)
                self.assertEqual((d['upcoming'], d['overdue'], d['interview']), ([], 0, 1))
                self.assertEqual((d['records'][0]['deadline'], d['records'][0]['outcome']), ('', outcome))

    def test_earliest_known_submission_survives_reverse_order_and_undated_parent(self):
        for day in ('2032-01-09', ''):
            data = self.tracker([('1', '已提交', day, {}),
                                 ('2', '已提交', '2032-01-03', dict(sameAs='1'))])
            self.assertEqual(data['records'][0]['date'], '2032-01-03')
            self.assertEqual(len(data['records'][0]['attempts']), 2)

    def test_malformed_deadline_does_not_hide_unrelated_records_or_acquire_a_timezone(self):
        for raw in ('2032-02-30T15:00:00+08:00', '2032-02-02T11:00:00', '待定'):
            data = self.tracker([
                ('1', '已收到面试邀请', '2032-01-09', dict(deadline=raw)),
                ('2', '已收到测评邀请', '2032-01-03', dict(deadline='2032-02-02T11:00:00+08:00'))])
            d = snapshot(data, NOW)
            self.assertTrue(d['records'][0]['invalidTime'])
            self.assertEqual(d['records'][0]['outcome'], '进展中')
            self.assertEqual([item['id'] for item in d['upcoming']], ['2'])
            self.assertEqual((d['overdue'], d['applied']), (0, 2))

    def test_cycle_does_not_discard_a_role(self):
        data = self.tracker([('1', '已提交', '', dict(sameAs='2')), ('2', '已提交', '', dict(sameAs='1'))])
        self.assertEqual(snapshot(data, NOW)['applied'], 2)

    def test_reapplication_does_not_revive_an_old_deadline(self):
        data = self.tracker([
            ('1', '已收到面试邀请', '2032-01-01', dict(event='面试', deadline='2032-02-02T12:00:00+08:00')),
            ('2', '已结束', '2032-01-02', dict(sameAs='1')),
            ('3', '已提交', '2032-01-03', dict(sameAs='1')),
        ])
        d = snapshot(data, NOW)
        self.assertEqual((d['upcoming'], d['overdue'], d['interview']), ([], 0, 1))
        self.assertEqual(d['records'][0]['outcome'], '等待反馈')

    def test_explicit_expiration_beats_old_dates_and_counts_once(self):
        event = dict(event='测评', deadline='2032-02-02T12:00:00+08:00')
        data = self.tracker([
            ('1', '已收到测评邀请', '2032-01-01', event),
            ('2', '已收到测评邀请（已过期）', '2032-01-02', dict(event, sameAs='1')),
        ])
        d = snapshot(data, NOW)
        self.assertEqual((d['upcoming'], d['overdue'], d['assessment']), ([], 1, 1))

    def test_single_file_link_follows_atomic_updates_and_uses_original_archive(self):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)
            original = p/'source'/'jobs.csv'
            entry = p/'workspace'/'jobs.csv'
            archive = original.parent/'归档'/'历史岗位筛查.csv'
            archive.parent.mkdir(parents=True)
            entry.parent.mkdir()

            def write(path, key):
                with path.open('w', encoding='utf-8', newline='') as out:
                    w = csv.DictWriter(out, fieldnames=row(key).keys())
                    w.writeheader()
                    w.writerow(row(key))

            write(original, '1')
            write(archive, '2')
            entry.symlink_to(original)
            (p/'config.json').write_text(json.dumps(dict(source=str(entry), expectedSource=str(original))))
            (p/'evidence.json').write_text(json.dumps({
                'archive-2': dict(match='示例', status='已提交', applied=True)
            }))
            def ids():
                return [r['id'] for r in read_local(p)['records']]

            self.assertEqual(ids(), ['1', 'archive-2'])
            pending = original.with_suffix('.tmp')
            write(pending, '3')
            pending.replace(original)
            self.assertTrue(entry.samefile(original))
            self.assertEqual(ids(), ['3', 'archive-2'])
            self.assertEqual(list(entry.parent.iterdir()), [entry])
            write(pending, '4')
            pending.replace(entry)
            self.assertRaises(ValueError, read_local, p)

    def test_demo_is_standalone(self):
        self.assertEqual(len(snapshot(demo(NOW), NOW)['upcoming']), 3)


if __name__ == '__main__':
    unittest.main()
