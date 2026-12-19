"""Exercise the local mail handoff with fictional messages in a temporary home."""
from datetime import datetime, timedelta
from pathlib import Path
import sys
import os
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

    def test_morning_cutoff(self):
        start=self.now.replace(hour=7,minute=0)
        with self.assertRaises(ValueError):
            self.publish(startedAt=(start-timedelta(seconds=1)).isoformat(),items=[])
        self.publish(startedAt=start.isoformat(),items=[])
        self.assertEqual(self.result()['status'],'ready')

    def result(self):
        return mail.wait(self.home,0,self.day,lambda:self.now)

    def test_local_changes_are_independent_of_provider_times_and_rejected_edits(self):
        self.assertIsNone(mail.file_view(self.home,self.now)['updatedAt'])
        self.publish()
        path=self.home/'digest.json'
        os.utime(path,(1234567890,1234567890))
        old=mail.file_view(self.home,self.now)
        item=old['items'][0]
        data=dict(id=item['id'],previous=False,done=True,revision=item['revision'])
        with mail.edit(self.home) as db:
            self.assertFalse(mail.toggle(db,dict(data,previous=True))['ok'])
        self.assertEqual(mail.file_view(self.home,self.now),old)
        with mail.edit(self.home) as db:
            self.assertTrue(mail.toggle(db,data)['ok'])
        view=mail.file_view(self.home,self.now)
        self.assertNotEqual(old['updatedAt'],view['updatedAt'])
        self.assertTrue(view['items'][0]['done'])
        for key in ('checkedAt','sourceTimes'):
            self.assertEqual(old[key],view[key])

    def test_owner_cancelled_appointment_stays_out_of_calendar_until_rescheduled(self):
        self.item['eventAt']=self.item.pop('deadline')
        self.publish()
        old=mail.view(mail.load(self.home),self.now)['items'][0]
        with mail.edit(self.home) as db:
            mail.record_cancellation(db,old['id'],old['revision'],'已取消','本人确认取消原时段。')
        self.publish()
        new=mail.view(mail.load(self.home),self.now)['items'][0]
        self.assertTrue(new['done'])
        self.assertIsNone(new['eventAt'])
        self.assertEqual(new['title'],'已取消')
        self.assertNotEqual(new['revision'],old['revision'])
        self.assertEqual(mail.load(self.home)['items'][old['id']]['eventAt'],old['eventAt'])
        self.item['eventAt']='2031-01-08T08:00:00Z'
        self.publish()
        changed=mail.view(mail.load(self.home),self.now)['items'][0]
        self.assertTrue(changed['review'])
        self.assertFalse(changed['done'])
        self.assertNotIn('cancelled',changed)

    def test_inbox_match_uses_message_identity_and_never_writes(self):
        from io import StringIO
        import json
        self.publish(items=[self.item,dict(self.item,source='outlook'),
                            dict(self.item,key='old',state='已归档')])
        original=(self.home/'digest.json').read_bytes()
        self.now+=timedelta(days=1)
        self.day=self.now.date().isoformat()
        snapshot=mail.load(self.home)
        key=mail.message_id('gmail',self.item['key'])
        plan=mail.handoff(snapshot,self.now)
        payload=dict(base=plan['base'],source='gmail',keys=[self.item['key'],'new-id'],
                     scope='window',complete=True)
        def run(**options):
            return mail.match_inbox(snapshot,{**payload,**options},self.now)
        with patch.object(mail,'HOME',self.home),patch.object(mail,'clock',return_value=self.now), \
                patch.dict(mail.os.environ,FOLIO_DEMO='0'),patch.object(sys,'argv',['mail.py','match']), \
                patch.object(sys,'stdin',StringIO(json.dumps(payload))):
            result=mail.main()
        self.assertEqual(result,dict(source='gmail',checked=2,unseen=[1],missing=None))
        self.assertNotIn(self.item['key'],str(result))
        self.assertIsNone(run(keys=[])['missing'])
        self.assertIsNone(run(keys=[],scope='inbox',complete=False)['missing'])
        self.assertEqual(run(scope='inbox')['missing'],[])
        self.assertEqual(run(keys=[],scope='inbox')['missing'],[key])
        for bad in (dict(complete='true'),dict(scope='all'),dict(keys=['a','a']),dict(keys=[None]),
                    dict(source='other'),dict(base='stale'),dict(extra=1)):
            with self.assertRaises(ValueError):
                run(**bad)
        self.assertEqual((self.home/'digest.json').read_bytes(),original)
        self.publish(sources=dict(gmail='ok',outlook='error'),items=[])
        fixed=mail.load(self.home)
        with self.assertRaises(ValueError):
            mail.match_inbox(fixed,dict(payload,base=mail.handoff(fixed,self.now)['base']),self.now)

    def test_retire_does_not_remove_archived_or_closed_history(self):
        for state in ('已归档','已完成'):
            self.publish(items=[dict(self.item,state=state)])
            with self.assertRaises(ValueError):
                self.publish(items=[],retire=[mail.message_id('gmail',self.item['key'])])
            self.assertEqual(len(mail.load(self.home)['items']),1)

    def test_only_missing_inboxes_are_checked_on_a_retry(self):
        start = mail.handoff(mail.empty(),self.now)
        self.assertEqual(start['due'],list(mail.PROVIDERS))
        self.assertEqual(start['after']['gmail'],int(self.now.timestamp())-86400)
        self.publish(sources={'gmail':'ok','outlook':'error'},base=start['base'])
        first = mail.load(self.home)
        self.now += timedelta(minutes=19)
        fix = mail.handoff(first,self.now)
        self.assertEqual(fix['reuse'],{'gmail':'reuse'})
        self.assertEqual(fix['due'],['outlook'])
        self.assertNotIn('gmail',fix['after'])
        self.publish(items=[dict(self.item,source='outlook')],
                     sources={**fix['reuse'],'outlook':'ok'},base=fix['base'])
        done = mail.load(self.home)
        self.assertEqual(done['checkpoints']['gmail'],start['startedAt'])
        self.assertEqual(done['checkpoints']['outlook'],fix['startedAt'])
        self.assertEqual(mail.view(done,self.now)['sourceTimes'],done['checkpoints'])
        self.assertEqual(self.result()['status'],'ready')
        self.assertEqual(len(self.result()['items']),2)
        self.assertFalse(mail.handoff(done,self.now)['due'])
        tomorrow = mail.handoff(done,self.now+timedelta(days=1))
        self.assertEqual(tomorrow['reuse'],{})
        self.assertEqual(tomorrow['after']['outlook'],int(self.now.timestamp())-120)
        self.assertEqual(tomorrow['after']['outlook']-tomorrow['after']['gmail'],19*60)

    def test_duplicate_stale_plans_and_changes_to_reused_inboxes_are_rejected(self):
        start = mail.handoff(mail.empty(),self.now)
        sources = dict(gmail='reuse',outlook='ok')
        with self.assertRaises(ValueError):
            self.publish(base=start['base'],sources=sources,items=[])
        self.publish(sources=dict(gmail='ok',outlook='error'),base=start['base'])
        before = mail.load(self.home)
        key = next(iter(before['items']))
        fix = mail.handoff(before,self.now)
        for args in [dict(base=start['base']),dict(base=fix['base']),dict(sources=sources,items=[]),
                     dict(base=fix['base'],sources=sources),
                     dict(base=fix['base'],sources=sources,items=[],retire=[key])]:
            with self.subTest(args=args),self.assertRaises(ValueError):
                self.publish(**args)
        self.assertEqual(mail.load(self.home),before)
        self.publish(base=fix['base'],sources=sources,items=[])
        with self.assertRaises(ValueError):
            self.publish(base=fix['base'],sources=sources,items=[])
        self.assertEqual(len(mail.load(self.home)['runs']),2)

    def test_repeated_outage_keeps_the_first_success_and_its_actual_time(self):
        self.publish(sources=dict(gmail='ok',outlook='error'))
        first = self.now.isoformat()
        for _ in range(2):
            self.now += timedelta(minutes=9)
            plan = mail.handoff(mail.load(self.home),self.now)
            run = self.publish(base=plan['base'],sources=dict(gmail='reuse',outlook='error'),items=[])
            self.assertEqual(run['status'],'partial')
            self.assertEqual(run['sourceTimes']['gmail'],first)
            self.assertEqual(len(self.result()['items']),1)
            self.assertEqual(mail.load(self.home)['checkpoints'],{'gmail':first})

    def test_preflight_and_dry_run_never_create_or_update_the_digest(self):
        from io import StringIO
        import json
        with patch.object(mail,'HOME',self.home), patch.object(mail,'clock',return_value=self.now), \
                patch.dict(mail.os.environ, FOLIO_DEMO='0'):
            with patch.object(sys,'argv',['mail.py','prepare']):
                plan=mail.main()
            self.assertFalse(self.home.exists())
            data=dict(day=self.day,startedAt=plan['startedAt'],base=plan['base'],sources=self.sources,
                      items=[self.item])
            with patch.object(sys,'argv',['mail.py','validate']),patch.object(sys,'stdin',StringIO(json.dumps(data))):
                self.assertEqual(mail.main()['status'],'ready')
            self.assertFalse(self.home.exists())
            self.publish(base=plan['base'])
            with patch.object(sys,'argv',['mail.py','prepare']):
                self.assertEqual(mail.main()['due'],[])

    def test_demo_never_reads_a_private_mailbox_for_handoff(self):
        with patch.dict(mail.os.environ, FOLIO_DEMO='1'), patch.object(mail,'load') as read:
            for command in ('prepare','match','validate','publish','status','toggle','wait'):
                with patch.object(sys,'argv',['mail.py',command]), self.assertRaises(ValueError):
                    mail.main()
            read.assert_not_called()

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

    def test_wait_skips_calendar_work_until_provider_is_ready(self):
        self.publish(initial=True)
        with patch.object(mail,'calendar_view',wraps=mail.calendar_view) as project:
            self.assertEqual(self.result()['status'],'timeout')
            self.publish(sources=dict(gmail='error',outlook='ok'),items=[])
            self.assertEqual(self.result()['items'],[])
            project.assert_not_called()
            self.publish()
            self.assertEqual(len(self.result()['items']),1)
            project.assert_called_once()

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

    def test_legacy_clock_is_a_hint_not_an_invented_zone(self):
        src = dict(self.item,deadline=None,eventAt='2031-01-12',summary='上午十点半开始，时区待核实。',english='Starts at 10:30 AM.')
        self.publish(items=[src])
        saved = next(iter(mail.load(self.home)['items'].values()))
        self.assertNotIn('eventTime',saved)
        row = mail.view(mail.load(self.home), self.now)['items'][0]
        self.assertEqual((row['eventTime'],row['eventAt']),('10:30','2031-01-12'))
        self.assertEqual(self.result()['items'][0]['eventTime'],'10:30')
        self.assertEqual(mail.clock_hints(dict(self.item,deadline=self.day,summary='下午 2：05 截止')),{'deadlineTime':'14:05'})
        self.assertEqual(mail.clock_hints(dict(self.item,deadline=self.day,english='At 12:00 AM')),{'deadlineTime':'00:00'})
        self.assertEqual(mail.clock_hints(dict(self.item,deadline=self.day,summary='下午两点半截止')),{'deadlineTime':'14:30'})
        self.assertEqual(mail.clock_hints(dict(self.item,deadline=self.day,summary='十点零五分截止')),{'deadlineTime':'10:05'})
        self.assertEqual(mail.clock_hints(dict(self.item,summary='通知中的时刻为 08:00。')), {})
        for change in (dict(english='Choose 10:30 or 11:30'),dict(deadline='2031-01-10'),
                       dict(eventEndAt='2031-01-15'),dict(summary='只确认日期',english=''),dict(summary='',english='24:31')):
            self.assertEqual(mail.clock_hints({**src, **change}), {})

    def test_separate_clocks_are_validated_and_reschedules_require_review(self):
        src = dict(self.item,eventAt='2031-02-11',eventTime='13:15',eventEndTime='14:00',
                   deadline='2031-02-09',deadlineTime='17:45')
        self.publish(items=[src])
        row = self.result()['items'][0]
        self.assertEqual([row[k] for k in mail.CLOCK_FIELDS],['13:15','14:00','17:45'])
        old = mail.view(mail.load(self.home),self.now)['items'][0]
        with mail.edit(self.home) as db:
            self.assertTrue(mail.toggle(db,dict(id=old['id'],done=True,previous=False,revision=old['revision']))['ok'])
        self.publish(items=[dict(src,eventTime='13:45')])
        new = mail.view(mail.load(self.home),self.now)['items'][0]
        self.assertTrue(new['review'])
        self.assertNotEqual(new['revision'],old['revision'])
        self.assertEqual(new['completedSchedule']['eventTime'],'13:15')
        for change in [dict(eventAt=None), dict(eventTime='24:00'), dict(deadlineTime='7:50'),
                       dict(eventAt='2031-02-11T10:00Z'),dict(deadline=None),dict(eventEndTime='13:00'),
                       dict(eventTime=None),dict(deadlineTime='09:00+08:00')]:
            with self.assertRaises(ValueError):
                mail.normalize({**src,**change},self.day)

    def test_explicit_offsets_win_and_estimated_zones_never_replace_the_stored_date(self):
        raw = dict(self.item,deadline=None,eventAt='2031-05-02',eventTime='08:25',eventEndTime='09:15',
                   language='zh')
        self.publish(items=[raw])
        view = self.result()['items'][0]
        self.assertEqual(view['eventAt'],'2031-05-02T08:25:00+08:00')
        self.assertEqual(view['eventEndAt'],'2031-05-02T09:15:00+08:00')
        self.assertEqual(view['eventZone'],'Asia/Shanghai')
        self.assertNotIn('eventTime',view)
        self.assertEqual(next(iter(mail.load(self.home)['items'].values()))['eventAt'],'2031-05-02')
        west = mail.calendar_view(mail.normalize(dict(raw,location='Los Angeles'),self.day))
        self.assertEqual(west['eventAt'],'2031-05-02T08:25:00-07:00')
        self.assertEqual(west['eventZone'],'America/Los_Angeles')
        fixed = mail.calendar_view(mail.normalize(dict(self.item,language='zh',deadline='2031-05-02T08:25:00-04:00'),self.day))
        self.assertEqual(fixed['deadline'],'2031-05-02T20:25:00+08:00')
        self.assertNotIn('deadlineZone',fixed)
        self.assertEqual(mail.calendar_view({**raw,'language':'en'})['eventAt'],'2031-05-02')
        self.assertEqual(mail.calendar_view({**raw,'location':'美国'})['eventAt'],'2031-05-02')
        self.assertEqual(mail.calendar_view({**raw,'language':'en','sender':'UCLA Events'})['eventZone'],'America/Los_Angeles')
        self.assertEqual(mail.calendar_view({**raw,'language':'other','sender':'中文机构'})['eventAt'],'2031-05-02')
        old = dict(raw,sender='示例招聘组',summary='提前进入线上飞书会议')
        del old['language']
        self.assertEqual(mail.calendar_view(old)['eventZone'],'Asia/Shanghai')

    def test_per_milestone_zone_and_transition_ambiguity(self):
        raw = dict(self.item,deadline='2032-01-06',deadlineTime='20:30',deadlineZone='America/New_York',
                   eventAt='2032-01-09',eventTime='09:30',eventZone='Europe/London')
        item = mail.normalize(raw,self.day)
        view = mail.calendar_view(item)
        self.assertEqual(view['eventAt'],'2032-01-09T09:30:00+00:00')
        self.assertEqual(view['deadline'],'2032-01-06T20:30:00-05:00')
        for day,clock in [('2032-03-14','02:40'),('2032-11-07','01:30')]:
            gap = mail.calendar_view({**item,'deadline':day,'deadlineTime':clock})
            self.assertEqual((gap['deadline'],gap['deadlineTime']),(day,clock))
        self.assertNotEqual(mail.revision(item),mail.revision(dict(item,eventZone='Asia/Tokyo')))
        for bad in [dict(eventZone='US/Invented'),dict(language='unsupported'),dict(eventZone='../private'),
                    dict(eventTime=None),dict(eventAt='2032-01-09T09:00Z',eventTime=None)]:
            with self.assertRaises(ValueError):
                mail.normalize({**raw,**bad},self.day)

    def test_time_and_link_normalization(self):
        self.publish(items=[dict(self.item,deadline='2031-01-06',link='https://mail.google.com/mail/u/0/#all/abc'),
            dict(self.item,source='outlook',link='https://outlook.live.com/owa/?ItemID=demo&exvsurl=1&viewmodel=ReadMessageItem')])
        self.assertEqual(len(self.result()['items']),2)
        self.assertEqual(self.result()['items'][0]['deadline'],'2031-01-06')


if __name__=='__main__':
    unittest.main()
