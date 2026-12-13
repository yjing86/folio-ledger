"""对 Git 索引中的实际内容做发布前检查，在隔离目录重建演示版。"""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = set('README.md .gitignore 模板.html 产品.css 动效.css 动效.js 导航.css 展台.css 展台.js 生成网页.py 数据路径.py 流水.py 时间.js 账本.py 演示.py 测试/发布检查.py'.split())
ALLOWED.update('日常记账/'+f for f in '明细.js 明细.css 总览.css 账本.js 对账.py 核对.py 分类.py 导入鲨鱼.py 洞察.js 洞察.py 汇率.js 汇率.py'.split())
ALLOWED.update(f'{folder}/{f}' for folder,src in [('待办卡','规划.js'),('积分','积分.js')] for f in ['页面.html','样式.css',src])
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
            if name not in ALLOWED or mode not in ('100644','100755') or stage!='0':
                sys.exit('阻止发布未审查的文件或链接 '+name)
            text=git('cat-file','blob',oid).decode()
            if BLOCK.search(text):
                sys.exit('请检查潜在的敏感字段 '+name)
            paths.add(name)
            target=root/name
            target.parent.mkdir(exist_ok=True,parents=True)
            target.write_text(text,encoding='utf-8')
        if paths!=ALLOWED:
            sys.exit('缺少预期源文件 '+str(ALLOWED-paths))
        print('代码清单通过，共',len(paths),'个文件',flush=True)
        env={**os.environ,'FOLIO_DEMO':'1','PYTHONPATH':''}
        for args in [('演示.py',),('流水.py','build'),('日常记账/核对.py',)]:
            subprocess.run([sys.executable,*args],cwd=root,check=True,env=env)
        doc=(root/'demo.html').read_text()
        if '本地数据/' in doc or '/*source-rows*/' in doc or (root/'index.html').exists():
            sys.exit('演示数据未正确隔离')
        if shutil.which('node'):
            for script in re.findall(r'<script>(.*?)</script>',doc,re.S):
                subprocess.run(['node','--check'],cwd=root,text=True,input=script,check=True)


if __name__=='__main__':
    main()
