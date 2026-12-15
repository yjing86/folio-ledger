"""Verify template boundaries and atomic output using only synthetic data."""
import json
import subprocess
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from folio.render import render, script_data, write_private


class RenderTests(unittest.TestCase):
    def test_snapshot_matches_demo_page_without_rewriting_reports(self):
        root = Path(__file__).resolve().parents[1]
        page = root/'demo.html'
        if not page.is_file():
            self.skipTest('build the demo first')
        before = page.stat().st_mtime_ns
        run = subprocess.run([sys.executable, '-B', 'scripts/build.py', '--demo', '--snapshot'],
                             cwd=root, check=True, capture_output=True, text=True)
        data = json.loads(run.stdout)
        self.assertTrue(data['config']['demo'])
        self.assertEqual(data['schema'], 1)
        self.assertTrue(data['tasks'])
        self.assertIn(script_data(data['ledger']), page.read_text())
        self.assertEqual(page.stat().st_mtime_ns, before)

    def test_literal_data_is_never_expanded_as_a_template(self):
        name = '设备 & 票据 <说明> /*history*/null "quoted"'
        page = render('/*label*/null|/*history*/null', {
            '/*label*/null': script_data(name), '/*history*/null': script_data([1, 2])})
        self.assertNotIn('<', page)
        label, history = page.split('|')
        self.assertEqual(json.loads(label), name)
        self.assertEqual(json.loads(history), [1, 2])
        with self.assertRaises(ValueError):
            script_data(float('nan'))

    def test_missing_and_repeated_slots_fail_the_build(self):
        for template in ('no slot', 'A A'):
            self.assertRaises(ValueError, render, template, {'A': 'x'})

    def test_private_replacement_is_idempotent_and_preserves_old_output_on_failure(self):
        with TemporaryDirectory() as td:
            root = Path(td)
            output = root / 'sample.html'
            self.assertTrue(write_private(output, 'original'))
            self.assertEqual(output.stat().st_mode & 0o777, 0o600)
            stamp = output.stat().st_mtime_ns
            self.assertFalse(write_private(output, 'original'))
            self.assertEqual(output.stat().st_mtime_ns, stamp)
            with patch.object(Path, 'replace', side_effect=OSError('simulated disk failure')):
                self.assertRaises(OSError, write_private, output, 'new output')
            self.assertEqual(output.read_text(), 'original')
            self.assertEqual(list(root.iterdir()), [output])
            alias = root / 'link'
            alias.symlink_to(output)
            self.assertRaises(ValueError, write_private, alias, 'replacement')
            self.assertEqual(output.read_text(), 'original')


if __name__ == '__main__':
    unittest.main()
