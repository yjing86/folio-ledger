"""Verify template boundaries and atomic output using only synthetic data."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from folio.render import render, script_data, write_private


class RenderTests(unittest.TestCase):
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
