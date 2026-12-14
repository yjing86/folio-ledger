"""Exercise the local mail handoff with fictional messages in a temporary home."""
from datetime import datetime, timedelta
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import mail


class MailTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home=Path(temp.name).resolve()/'mail'
        self.now=datetime(2031,1,3,8,1,tzinfo=mail.CN)
        self.day=self.now.date().isoformat()
        self.sources=dict.fromkeys(mail.PROVIDERS,'ok')
        self.item=dict(key='private-opaque-id',source='gmail',category='求职',priority='重要',
            state='待处理',title='模拟面试',summary='请选择面试时间',action='确认时段',
            sender='示例',receivedAt='2031-01-02T21:00:00Z',deadline='2031-01-04T00:00:00Z')

    def publish(self,**kwargs):
        payload={'day':self.day,'startedAt':self.now.isoformat(),'items':[self.item],'sources':self.sources,**kwargs}
        with mail.edit(self.home) as db:
            return mail.publish(db,payload,self.now)

    def result(self):
        return mail.wait(self.home,0,self.day,lambda:self.now)

    def test_atomic_wait_and_no_yesterday(self):
        self.assertEqual(self.result()['status'],'timeout')
        self.publish(initial=True)
        preliminary = mail.view(mail.load(self.home), self.now)
        self.assertEqual(preliminary['status'], 'waiting')
        self.assertEqual(preliminary['sources'], mail.PENDING)
        self.assertIsNone(preliminary['checkedAt'])
        self.assertTrue(preliminary['items'])
        self.assertEqual(self.result()['status'],'timeout')
        with patch.object(mail,'sleep',side_effect=lambda _:self.publish()):
            rows=mail.wait(self.home,3,self.day,lambda:self.now)['items']
        self.assertEqual(rows[0]['deadline'],'2031-01-04T08:00:00+08:00')
        self.assertFalse({'id','sender','link','key'} & rows[0].keys())
        later=self.now+timedelta(days=1)
        self.assertEqual(mail.view(mail.load(self.home),later)['status'],'stale')
        self.assertEqual(mail.wait(self.home,0,later.date().isoformat(),lambda:later)['items'],[])
        self.assertEqual((self.home/'digest.json').stat().st_mode & 0o777,0o600)
        self.assertNotIn(self.item['key'],(self.home/'digest.json').read_text())

    def test_partial_and_failure_do_not_advance_failed_source(self):
        self.publish(sources=dict(gmail='ok',outlook='error'))
        self.assertEqual(self.result()['status'],'partial')
        self.assertEqual(set(mail.load(self.home)['checkpoints']),{'gmail'})
        self.publish(sources=dict.fromkeys(mail.PROVIDERS,'error'),items=[])
        self.assertEqual(self.result()['status'],'failed')
        self.assertFalse(self.result()['items'])
        self.assertEqual(len(mail.load(self.home)['items']),1)

    def test_done_survives_retries_and_manual_archive_is_retired(self):
        self.publish()
        row=next(iter(mail.load(self.home)['items'].values()))
        def toggle(previous):
            with mail.edit(self.home) as db:
                return mail.toggle(db,dict(id=row['id'],previous=previous,done=not previous,revision=mail.revision(row)))['ok']
        self.assertTrue(toggle(False))
        self.assertFalse(toggle(False))
        self.publish()
        self.assertFalse(self.result()['items'])
        self.assertTrue(toggle(True))
        self.assertEqual(len(self.result()['items']),1)
        self.publish(items=[],retire=[row['id']])
        self.assertFalse(mail.load(self.home)['items'])

    def test_changed_schedule_keeps_original_completion_and_requires_one_review(self):
        self.publish()
        key = next(iter(mail.load(self.home)['items']))
        def complete():
            with mail.edit(self.home) as db:
                self.assertTrue(mail.toggle(db,dict(id=key,previous=False,done=True,
                                                     revision=mail.revision(db["items"][key])))['ok'])
        complete()
        self.publish(items=[dict(self.item, summary='更新措辞')])
        self.assertEqual(self.result()['items'],[])
        moved = dict(self.item, deadline='2031-01-08T00:00:00Z')
        for _ in range(2):
            self.publish(items=[moved])
            saved = mail.load(self.home)['items'][key]
            self.assertEqual(saved['completedSchedule']['deadline'],'2031-01-04T08:00:00+08:00')
            self.assertTrue(self.result()['items'][0]['review'])
            self.assertNotIn('completedSchedule',self.result()['items'][0])
        complete()
        self.publish(items=[moved])
        self.assertFalse(self.result()['items'])
        self.assertTrue(mail.load(self.home)['items'][key]['done'])

    def test_stale_tab_cannot_complete_a_rescheduled_item(self):
        self.publish()
        original = mail.view(mail.load(self.home),self.now)['items'][0]
        self.publish(items=[dict(self.item, deadline='2031-01-08T00:00:00Z')])
        with mail.edit(self.home) as db:
            self.assertFalse(mail.toggle(db,dict(id=original['id'],previous=False,done=True,
                                                  revision=original['revision']))['ok'])
        self.assertEqual(len(self.result()['items']),1)

    def test_invalid_batch_never_replaces_last_success(self):
        self.publish()
        before=mail.load(self.home)
        for change in [dict(body='raw'),dict(action='验证码'),dict(sender='a@b'),dict(deadline='2031-01-01T12:00'),
                       dict(link='https://example.invalid'),dict(link='https://mail.google.com/redirect'),
                       dict(target='https://example.invalid'),dict(action=''),dict(done=True)]:
            with self.assertRaises(ValueError):
                self.publish(items=[{**self.item,**change}])
        self.assertRaises(ValueError,self.publish,items=[self.item,self.item])
        self.assertRaises(ValueError,self.publish,day='2030-12-31')
        self.assertEqual(before,mail.load(self.home))

    def test_invalid_paths_and_stale_updates(self):
        self.publish()
        earlier=(self.now-timedelta(seconds=1)).isoformat()
        self.assertRaises(ValueError,self.publish,startedAt=earlier)
        for root in ('Users','home','private','Volumes'):
            self.assertRaises(ValueError,self.publish,items=[dict(self.item,summary='/'+root+'/example/data')])

    def test_unsafe_path_is_rejected(self):
        self.home.symlink_to(self.home.parent)
        self.assertRaises(ValueError,self.publish)

    def test_appointment_and_cutoff_are_independent(self):
        entry=dict(self.item,eventAt='2031-01-05T23:30:00-08:00',eventEndAt='2031-01-06T08:00:00Z',
                   location='线上')
        self.publish(items=[entry])
        item=mail.view(mail.load(self.home),self.now)['items'][0]
        self.assertNotIn('location',self.result()['items'][0])
        self.assertEqual(item['deadline'],'2031-01-04T08:00:00+08:00')
        self.assertEqual(item['eventAt'],'2031-01-06T15:30:00+08:00')
        self.assertEqual(item['eventEndAt'],'2031-01-06T16:00:00+08:00')
        self.assertEqual(item['location'],'线上')
        health=mail.normalize(dict(entry,category='健康',eventAt='2031-01-05',eventEndAt='2031-01-07'),self.day)
        self.assertEqual(health['eventEndAt'],'2031-01-07')
        self.assertEqual(health['location'],'')

    def test_appointment_rejects_unsafe_or_inconsistent_fields(self):
        for change in [dict(location='线上'),dict(eventEndAt='2031-01-06'),
                       dict(eventAt='2031-01-05',eventEndAt='2031-01-05'),
                       dict(eventAt='2031-01-05',eventEndAt='2031-01-05T13:00:00Z'),
                       dict(eventAt='2031-01-05T13:00:00Z',eventEndAt='2031-01-05T13:30:00+01:00'),
                       dict(eventAt='2031-01-05',location='https://example.invalid'),
                       dict(eventAt='2031-01-05',location='a@b')]:
            with self.assertRaises(ValueError):
                mail.normalize(dict(self.item,**change),self.day)

    def test_time_and_link_normalization(self):
        self.publish(items=[dict(self.item,deadline='2031-01-06',link='https://mail.google.com/mail/u/0/#all/abc'),
            dict(self.item,source='outlook',link='https://outlook.live.com/owa/?ItemID=demo&exvsurl=1&viewmodel=ReadMessageItem')])
        self.assertEqual(len(self.result()['items']),2)
        self.assertEqual(self.result()['items'][0]['deadline'],'2031-01-06')


if __name__=='__main__':
    unittest.main()
