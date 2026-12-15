"""Exercise only the demo, from a working checkout or an isolated release index."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--release', action='store_true', help='Also check the isolated source tree.')
    release = parser.parse_args().release
    node = shutil.which('node')
    if not node:
        raise SystemExit('Node.js is required to verify the browser and local service.')
    # Do not inherit paths to a private database, health app or personal briefings.
    env = {k: v for k, v in os.environ.items() if not k.startswith(('FOLIO_', 'ORBIT_'))}
    env.update(PYTHONPATH='', PYTHONDONTWRITEBYTECODE='1')

    def run(*args, script=None, demo=False):
        actual = dict(env, FOLIO_DEMO='1') if demo else env
        subprocess.run(args, cwd=ROOT, input=script, text=True, check=True, env=actual)

    tests = ROOT / 'tests'
    python = sorted(tests.glob('test_*.py'))
    javascript = sorted([*tests.glob('*.test.js'), *tests.glob('*.test.mjs')])
    if not python or not javascript:
        raise SystemExit('No test suites found for one of the required runtimes.')
    run(sys.executable, '-B', 'scripts/build.py', '--demo', demo=True)
    doc = (ROOT / 'demo.html').read_text(encoding='utf-8')
    if any(marker in doc for marker in ('本地数据/', 'data/local/', '/*source-rows*/', '@include ')):
        raise SystemExit('The demo contains unresolved components or a private path.')
    if release and (ROOT / 'index.html').exists():
        raise SystemExit('A private build cannot be part of a release.')
    for test in python:
        run(sys.executable, '-B', str(test), demo=True)
    run(node, '--test', *map(str, javascript))
    run(node, '--check', str(tests / 'browser-smoke.js'))
    for script in re.findall(r'<script>(.*?)</script>', doc, re.S):
        run(node, '--check', script=script)
    if release:
        for path in sorted((ROOT / 'src').rglob('*.js')):
            run(node, '--check', str(path))
    print(f'Verified {len(python)} Python and {len(javascript)} JavaScript test files and the demo build.')


if __name__ == '__main__':
    main()
