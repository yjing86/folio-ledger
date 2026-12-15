from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import sys
import sqlite3
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
from activity import append, history


class JournalTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, FOLIO_DEMO='0')
        self.env.start()
        self.addCleanup(self.env.stop)
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name).resolve()
        self.path = self.dir/'activity.sqlite3'

    def add(self, **data):
        return append('drive', 'publish', home=self.dir, **data)

    def test_no_free_text_values_or_absolute_paths(self):
        for change in (dict(state='stuff'), dict(ref='/private/path'), dict(count=-1),
                       dict(trace='task title'), dict(source='web message')):
            with self.assertRaises(ValueError):
                self.add(**change)
        self.assertFalse(self.path.exists())

    def test_concurrent_writers_and_opaque_batch(self):
        ref = 'ORB-' + 'a9'*9
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(lambda n:self.add(state='error' if n==7 else 'ok',ref=ref), range(25)))
        latest = history(home=self.dir,limit=5)
        self.assertEqual(latest['total'], 25)
        self.assertTrue(latest['more'])
        self.assertEqual(self.path.stat().st_mode & 0o077, 0)
        earlier = history(home=self.dir, before=latest['items'][-1]['seq'], area='drive')
        self.assertEqual(len(earlier['items']),20)
        self.assertEqual(len(history(home=self.dir, issues=True,trace=ref)['items']),1)
        self.assertEqual(history(home=self.dir,area='ledger')['items'],[])

    def test_corruption_is_visible(self):
        self.add()
        self.add()
        with sqlite3.connect(self.path) as db:
            db.execute('UPDATE events SET value=? WHERE seq=1', ('{}',))
        with self.assertRaises(ValueError):
            history(home=self.dir)

    def test_demo_and_symlinks(self):
        with patch.dict(os.environ,FOLIO_DEMO='1'):
            self.assertIsNone(self.add())
        self.assertFalse(self.path.exists())
        protected=self.dir/'other'
        protected.write_text('unchanged')
        self.path.symlink_to(protected)
        self.assertRaises(ValueError, self.add)
        self.assertEqual(protected.read_text(),'unchanged')
