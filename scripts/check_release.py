"""对 Git 索引中的实际内容做发布前检查，在隔离目录重建演示版。"""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
from hashlib import sha256
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
# Exact, reviewed, unbound Apple archives. A new signing run requires a fresh review.
SHORTCUTS = {
    'shortcuts/Folio Capture.shortcut': 'b348e40c331f5672d0fd87e49c7b1170f227753bcd677e7c109393043e7bdfbd',
    'shortcuts/Folio Note.shortcut': '42606919c294e8f3136c890404a2afa006783c1cf39e5ac52c0d9edc7154430d',
}
ALLOWED = set('''
.gitignore
src/styles/identity.css
tests/net-bridge.test.js
src/features/reports/net-bridge.js
src/features/reports/net-panel.css
src/features/reports/net-panel.js
src/features/portal/outcomes.css
src/features/portal/outcomes.js
tests/priorities.test.js
tests/shell.test.js
src/features/portal/priorities.js
src/features/portal/queue.css
tests/write-gate.test.js
src/lib/write-gate.js
README.md
package.json
catalog/us-debit.json
scripts/assets.py
scripts/briefing.py
scripts/career.py
tests/test_career.py
scripts/mail.py
tests/test_mail.py
scripts/portal.mjs
scripts/ical.mjs
tests/ical.test.mjs
scripts/start-portal.command
skills/folio-daily-brief/SKILL.md
skills/folio-daily-brief/mail.md
skills/folio-daily-brief/references/calendar.md
skills/folio-daily-brief/references/blocks.md
skills/folio-daily-review/references/receipts.md
skills/folio-daily-review/references/equipment.md
skills/folio-daily-review/references/insights.md
tests/test_briefing.py
tests/portal.test.mjs
scripts/build.py
scripts/check_release.py
scripts/folio/__init__.py
scripts/folio/assets.py
scripts/folio/classification.py
scripts/folio/config.py
scripts/folio/exchange_rates.py
scripts/folio/ledger.py
scripts/folio/reconciliation.py
scripts/import_shark.py
scripts/insights.py
scripts/seed_demo.py
scripts/transactions.py
src/features/assets/editor.css
src/features/assets/editor.js
src/features/assets/model.js
src/features/portal/transfer.css
src/features/portal/commands.js
src/features/career/sankey.js
src/features/career/sankey.css
src/features/career/page.js
src/features/career/page.css
src/features/mail/page.css
src/features/mail/agenda.js
src/features/mail/time-picker.js
src/features/mail/page.js
src/features/portal/shell.css
src/features/portal/today.js
src/features/portal/sources.js
src/features/portal/edition.js
src/features/portal/today.css
src/features/portal/landscape.html
src/features/portal/transfer.js
src/features/portal/version.js
src/features/health/bridge.js
src/features/health/health.css
src/features/health/theme.css
src/features/assets/inventory.js
src/features/assets/inventory.css
src/features/assets/charts.js
src/features/assets/detail.js
src/features/assets/detail.css
src/features/assets/store.js
src/features/card-planner/backup.js
src/features/card-planner/catalog.js
src/features/card-planner/index.html
src/features/card-planner/planner.css
src/features/card-planner/planner.js
src/features/card-planner/schedule.js
src/features/dashboard/dashboard.css
src/features/dashboard/dashboard.js
src/features/dashboard/insights.js
src/features/ledger/categories.js
src/features/ledger/editor.js
src/features/ledger/ledger.css
src/features/ledger/ledger.js
src/features/ledger/sort.js
src/features/ledger/sort-controls.js
src/features/points/index.html
src/features/points/points.css
src/features/points/points.js
src/features/reminders/index.html
src/features/reminders/reminders.css
src/features/reminders/reminders.js
src/features/reports/annual.js
src/features/reports/index.html
src/features/reports/month-data.js
src/features/reports/monthly.js
src/features/reports/monthly.css
src/features/reports/trends.js
src/features/reports/calendar.js
src/features/reports/calendar.css
src/features/reports/report.js
src/features/reports/settlement-state.js
src/features/reports/settlement.css
src/features/reports/settlement.js
src/features/rewards/index.html
src/features/rewards/rewards.css
src/features/rewards/rewards.js
src/features/wallet/gallery.css
src/features/wallet/gallery.js
src/features/wallet/index.html
src/features/wallet/init.js
src/features/wallet/wallet.js
src/index.html
src/lib/clock.js
src/lib/exchange-rates.js
src/lib/motion.js
src/lib/preferences.js
src/lib/time.js
src/main.js
src/styles/base.css
src/styles/motion.css
src/styles/navigation.css
src/styles/theme.css
tests/assets.test.js
tests/agenda.test.js
tests/sources.test.js
tests/planner-catalog.test.js
tests/plan-conflicts.test.js
tests/month-data.test.js
tests/ledger-sort.test.js
tests/ledger-recovery.test.js
tests/trends.test.js
tests/transfer.test.js
tests/version.test.js
tests/rewards.test.js
tests/settlement.test.js
tests/reminders.test.js
tests/test_ledger.py
tests/test_reward_links.py
tests/test_inbox_notes.py
tests/test_assets.py
shortcuts/README.md
shortcuts/build.py
skills/folio-daily-review/SKILL.md
skills/folio-daily-review/agents/openai.yaml
'''.split()) | SHORTCUTS.keys()
BLOCK = re.compile(r'/(?:Users|home)/[^/\s]+/|(?:github_pat_|gh[pousr]_|sk-proj-)[\w-]{10,}|(?:[\w.+-]+)@[\w-]+\.(?:com|cn|net|edu)\b|BEGIN [A-Z ]*PRIVATE KEY|data:image/[^;]+;base64,[\w/+]{40,}|(?:shark-|scan-)[a-f0-9]{16,}',re.I)


def git(*args):
    return subprocess.check_output(['git',*args], cwd=ROOT)


def main():
    with TemporaryDirectory() as folder:
        root=Path(folder)
        paths=set()
        for entry in git('ls-files','--stage','-z').split(b'\0'):
            if not entry:
                continue
            metadata,name=entry.decode().split('\t',1)
            mode,oid,stage=metadata.split()
            if name not in ALLOWED or mode != ('100755' if name == 'scripts/start-portal.command' else '100644') or stage!='0':
                sys.exit('阻止发布未审查的文件或链接 '+name)
            content=git('cat-file','blob',oid)
            if name in SHORTCUTS:
                if sha256(content).hexdigest()!=SHORTCUTS[name]:
                    sys.exit('Unreviewed shortcut archive: '+name)
            elif BLOCK.search(content.decode()):
                sys.exit('请检查潜在的敏感字段 '+name)
            paths.add(name)
            target=root/name
            target.parent.mkdir(exist_ok=True,parents=True)
            target.write_bytes(content)
        if paths!=ALLOWED:
            sys.exit('缺少预期源文件 '+str(ALLOWED-paths))
        print('代码清单通过，共',len(paths),'个文件',flush=True)
        env={**os.environ,'FOLIO_DEMO':'1','PYTHONPATH':''}
        for args in [('scripts/build.py','--demo'), ('tests/test_ledger.py',), ('tests/test_reward_links.py',), ('tests/test_inbox_notes.py',), ('tests/test_assets.py',), ('tests/test_briefing.py',), ('tests/test_career.py',), ('tests/test_mail.py',)]:
            subprocess.run([sys.executable,*args],cwd=root,check=True,env=env)
        doc=(root/'demo.html').read_text()
        if '本地数据/' in doc or 'data/local/' in doc or '/*source-rows*/' in doc or '@include ' in doc or (root/'index.html').exists():
            sys.exit('演示数据未正确隔离')
        if shutil.which('node'):
            subprocess.run(['node','--test', *sorted((root/'tests').glob('*.test.js')), *sorted((root/'tests').glob('*.test.mjs'))],cwd=root,check=True)
            for path in sorted((root/'src').rglob('*.js')):
                subprocess.run(['node','--check',path],cwd=root,check=True)
            for script in re.findall(r'<script>(.*?)</script>',doc,re.S):
                subprocess.run(['node','--check'],cwd=root,text=True,input=script,check=True)


if __name__=='__main__':
    main()
