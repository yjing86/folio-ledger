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
    parser.add_argument('--verbose', action='store_true', help='Print every passing test and its timing.')
    options = parser.parse_args()
    release = options.release
    node = shutil.which('node')
    if not node:
        raise SystemExit('Node.js is required to verify the browser and local service.')
    # Do not inherit paths to a private database, health app or personal briefings.
    env = {k: v for k, v in os.environ.items() if not k.startswith(('FOLIO_', 'ORBIT_'))}
    env.update(PYTHONPATH='', PYTHONDONTWRITEBYTECODE='1')

    def run(*args, script=None, demo=False, suite=False):
        actual = dict(env, FOLIO_DEMO='1') if demo else env
        if not suite or options.verbose:
            subprocess.run(args, cwd=ROOT, input=script, text=True, check=True, env=actual)
            return
        # Retain the complete output on failure. Successful runs only need
        # totals and diagnostics, not one timing record per passing test.
        result = subprocess.run(args, cwd=ROOT, text=True, env=actual,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if result.returncode:
            print(result.stdout, file=sys.stderr, end='', flush=True)
            result.check_returncode()
        return result.stdout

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
    py_count = 0
    for test in python:
        output = run(sys.executable, '-B', str(test), demo=True, suite=True)
        if output is not None:
            py_count += sum(map(int, re.findall(r'^Ran (\d+) tests? in ', output, re.M)))
            for line in output.splitlines():
                if line and not re.fullmatch(r'[.\-]+|Ran \d+ tests? in [\d.]+s|OK', line):
                    print(line)
    if not options.verbose:
        print(f'Python · {py_count} tests reported by unittest')
    output = run(node, '--test', '--test-reporter=tap', *map(str, javascript), suite=True)
    if output is not None:
        totals = re.findall(r'^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$', output, re.M)
        if not totals:
            print(output, end='')
        else:
            for line in output.splitlines():
                if re.search(r'warning:| # (?:SKIP|TODO)\b', line, re.I):
                    print(line)
            print('JavaScript · ' + ' · '.join(f'{key} {n}' for key, n in totals))
    run(node, '--check', str(tests / 'browser-smoke.js'))
    for script in re.findall(r'<script>(.*?)</script>', doc, re.S):
        run(node, '--check', script=script)
    if release:
        for path in sorted((ROOT / 'src').rglob('*.js')):
            run(node, '--check', str(path))
    print(f'Verified {len(python)} Python and {len(javascript)} JavaScript test files and the demo build.')


if __name__ == '__main__':
    main()
