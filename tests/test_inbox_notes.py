"""Exercise text transactions and non-payment archives in an isolated inbox."""
from datetime import datetime
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import transactions as scanner
from folio import ledger


class InboxNotesTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.inbox = root / 'inbox'
        self.inbox.mkdir()
        self.book = root / 'book'
        self.notes = self.book / '财务事项'
        for override in (
            patch.multiple(scanner, inbox=self.inbox, legacy_inbox=None, folder=self.book / '流水',
                           DEMO=False, history_rows=lambda: []),
            patch.object(ledger, 'BOOK', self.book),
        ):
            override.start()
            self.addCleanup(override.stop)
        self.memo = dict(分类='积分', 摘要='已核对有效期至 2028-02-29')
        self.row = dict(日期='2028-01-01', 商户='示例', 金额='3.00', 币种='CNY',
                        类型='支出', 分类='餐饮', 渠道='', 状态='已入账', 备注='')

    def source(self, name, body):
        blob = body.encode()
        (self.inbox / name).write_bytes(blob)
        return sha256(blob).hexdigest()

    def post_text(self, digest, *rows):
        with patch.object(sys, 'stdin', StringIO(json.dumps(rows))):
            scanner.main(['add-text', digest])

    def test_reviewed_note_posts_once_and_accepts_a_later_photo(self):
        key = self.source('purchase.txt', 'Lunch USD 3')
        self.post_text(key, dict(self.row, 币种='USD'))
        row, = ledger.scan_rows({})
        self.assertEqual((row['来源'], row['币种'], row['金额']), ('文字', 'USD', '3.00'))
        self.assertFalse(list(scanner.pending()))
        self.assertNotIn('Lunch USD 3', (scanner.folder / (key + '.json')).read_text())
        with self.assertRaises(ValueError):
            self.post_text(key, self.row)
        receipt = self.source('receipt.png', 'receipt')
        scanner.attach(row['id'], [receipt])
        linked, = ledger.scan_rows({})
        self.assertEqual((linked['来源'], linked['id']), ('图文', row['id']))
        self.assertEqual(len(list(scanner.entries())), 1)

    def test_unconfirmed_invalid_and_duplicate_text_stays_pending(self):
        key = self.source('meal.txt', 'Lunch')
        image = self.source('photo.png', 'photo')
        with self.assertRaises(ValueError):
            self.post_text(image, self.row)
        for fields in (dict(状态='待确认'), dict(金额=''), dict(币种=''), dict(分类='')):
            with self.assertRaises(ValueError):
                self.post_text(key, dict(self.row, **fields))
        scanner.add(image, [self.row])
        with self.assertRaises(ValueError):
            self.post_text(key, dict(self.row, 金额='1'), self.row)
        self.assertEqual([d for d, _ in scanner.pending()], [key])
        self.assertEqual(len(list(scanner.entries())), 1)

    def test_text_only_archive_preserves_evidence_and_has_no_cash_flow(self):
        key = self.source('hint.txt', 'private contents')
        with self.assertRaisesRegex(ValueError, '图片'):
            scanner.add(key, [self.row])
        with patch.object(sys, 'stdin', StringIO(json.dumps(self.memo))):
            scanner.main(['note', key])
        record = json.loads((self.notes / (key + '.json')).read_text())
        self.assertEqual(record['摘要'], self.memo['摘要'])
        self.assertEqual(record['分类'], '积分')
        self.assertIsNotNone(datetime.fromisoformat(record['processedAt']).utcoffset())
        self.assertNotIn('private contents', str(record))
        self.assertNotIn('path', record['sources'][0])
        self.assertEqual((self.inbox / 'hint.txt').read_text(), 'private contents')
        self.assertFalse(list(scanner.pending()))
        self.assertFalse(list(scanner.entries()))
        self.assertFalse(list(ledger.scan_rows()))
        self.assertFalse(scanner.lookup(key))

    def test_multiple_sources_share_a_claim_across_paths(self):
        image = self.source('first.png', 'sample')
        text = self.source('other.md', 'more')
        scanner.note([text, image, text], dict(分类='无需记账', 摘要='仅供参考'))
        record = json.loads((self.notes / (text + '.json')).read_text())
        self.assertEqual([s['digest'] for s in record['sources']], [text, image])
        (self.inbox / '2028-02-01').mkdir()
        self.source('2028-02-01/copy.jpg', 'sample')
        self.assertFalse(list(scanner.pending()))
        new = self.source('new.png', 'new')
        for write in (lambda: scanner.note([new, text], self.memo),
                      lambda: scanner.add([new, image], [self.row]),
                      lambda: scanner.note(image, self.memo)):
            with self.assertRaisesRegex(ValueError, '已处理'):
                write()
        self.assertEqual([d for d, _ in scanner.pending()], [new])

    def test_no_overlap_with_transactions_or_attachments(self):
        image = self.source('receipt.jpg', 'receipt')
        evidence = self.source('more.txt', 'details')
        archived = self.source('other.md', 'other')
        scanner.add(image, [self.row])
        scanner.attach(image, [evidence])
        scanner.note(archived, self.memo)
        for key in [image, evidence]:
            with self.assertRaisesRegex(ValueError, '已处理'):
                scanner.note(key, self.memo)
        with self.assertRaisesRegex(ValueError, '已处理'):
            scanner.attach(image, [archived])
        self.assertEqual(len(list(ledger.scan_rows())), 1)
        self.assertEqual(scanner.lookup(image)[0]['supplements'], [evidence])

    def test_invalid_or_sensitive_notes_stay_in_queue(self):
        key = self.source('info.md', 'private')
        for item in [None, {}, [], dict(self.memo, 原文='private'), dict(self.memo, 分类=' '),
                     dict(self.memo, 分类='字'*21), dict(self.memo, 分类='卡号'),
                     *(dict(self.memo, 摘要=value) for value in (
                         False, '', '字'*161, 'a\nb', '1234 5678 9012', 'https://example.invalid', '验证码'))]:
            with self.subTest(item=item), self.assertRaises(ValueError):
                scanner.note(key, item)
        self.assertFalse(self.notes.exists())
        self.assertEqual([d for d, _ in scanner.pending()], [key])

    def test_failed_publication_can_be_retried(self):
        key = self.source('notice.txt', 'sample')
        with patch.object(scanner.os, 'link', side_effect=OSError('simulated failure')), self.assertRaises(OSError):
            scanner.note(key, self.memo)
        self.assertFalse(list(self.notes.iterdir()))
        self.assertEqual([d for d, _ in scanner.pending()], [key])
        scanner.note(key, self.memo)
        self.assertFalse(list(scanner.pending()))

    def test_direct_photo_never_enters_sync_folder_and_deduplicates_later_shares(self):
        image = self.inbox.parent / 'direct.HEIC'
        image.write_bytes(b'sample account photo')
        key = sha256(image.read_bytes()).hexdigest()
        with patch('sys.stdin', StringIO(json.dumps(self.memo))):
            scanner.main(['note-image', key, str(image)])
        record = json.loads((self.notes / (key + '.json')).read_text())
        self.assertNotIn(str(image), json.dumps(record))
        self.assertEqual(record['sources'][0]['digest'], key)
        self.assertEqual(record['sources'][0]['kind'], 'image')
        self.assertFalse(list(self.inbox.iterdir()))
        self.assertEqual(image.read_bytes(), b'sample account photo')
        self.source('later.png', 'sample account photo')
        self.assertFalse(list(scanner.pending()))
        self.assertFalse(list(ledger.scan_rows()))
        with self.assertRaisesRegex(ValueError, '已处理'):
            scanner.note(key, self.memo, image=image)

    def test_direct_photo_requires_an_unchanged_regular_file_and_rejects_payments(self):
        root = self.inbox.parent
        image = root / 'direct.png'
        image.write_bytes(b'first')
        key = sha256(image.read_bytes()).hexdigest()
        link = root / 'link.png'
        link.symlink_to(image)
        text = root / 'hint.txt'
        text.write_bytes(image.read_bytes())
        with self.assertRaises(ValueError):
            scanner._save([key], [self.row], image=image)
        for path in (link, text):
            with self.assertRaises(ValueError):
                scanner.note(key, self.memo, image=path)
        image.write_bytes(b'second')
        with self.assertRaises(ValueError):
            scanner.note(key, self.memo, image=image)
        self.assertFalse(self.notes.exists())
        self.assertFalse(list(ledger.scan_rows()))

    def test_demo_cannot_read_or_write_private_notes(self):
        with patch.object(scanner, 'DEMO', True), patch.object(scanner, '_paths') as paths:
            with self.assertRaisesRegex(ValueError, '演示'):
                scanner.main(['note', 'a'*64])
            with self.assertRaisesRegex(ValueError, '演示'):
                scanner.note('a'*64, self.memo)
            paths.assert_not_called()
        self.assertFalse(self.book.exists())


if __name__ == '__main__':
    unittest.main()
