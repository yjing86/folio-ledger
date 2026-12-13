"""只读 iCloud 收件夹，每个来源单独保存一份本地记录。"""
from pathlib import Path
from folio.config import DATA, DEMO, ZONE
from decimal import Decimal
from folio.ledger import history_rows
from folio import exchange_rates
from datetime import date, datetime
from zoneinfo import ZoneInfo
import hashlib, json, re, sys, os, subprocess
base=Path(__file__).resolve().parent
folder=DATA/'日常记账'/'流水'
inbox=Path.home()/'Library/Mobile Documents/iCloud~is~workflow~my~workflows/Documents/记账待导入'

def pending():
    if DEMO:
        raise ValueError('演示模式不导入私人截图')
    for f in sorted(inbox.iterdir()):
        if f.is_symlink() or not f.is_file() or f.suffix.lower() not in {'.jpg','.jpeg','.png','.heic','.webp'}:
            continue
        digest=hashlib.sha256(f.read_bytes()).hexdigest()
        if not (folder/(digest+'.json')).exists():
            yield digest,f

def entries():
    for p in sorted(folder.glob('*.json')):
        yield from json.loads(p.read_text())

def key(r):
    return tuple(r[k] for k in ['日期','币种','金额','类型'])

def add(digest, rows):
    if not re.fullmatch('[0-9a-f]{64}',digest) or not any(d==digest for d,_ in pending()):
        raise ValueError('已处理或无此来源')
    if not isinstance(rows,list) or not rows:
        raise ValueError('缺少交易')
    seen={key(r) for r in entries() if r['状态']!='忽略'}
    seen.update(map(key,history_rows()))
    for r in rows:
        if set(r)-{'时区','时间戳'}!=set('日期 商户 金额 币种 类型 分类 渠道 状态 备注'.split()) or not all(isinstance(v,str) and len(v)<=80 for v in r.values()):
            raise ValueError('请核对字段')
        if r['状态'] not in ('已入账','待确认','忽略'):
            raise ValueError('状态错误')
        if r['状态']=='已入账':
            zone=ZoneInfo(r.get('时区') or ZONE.key)
            if r.get('时间戳'):
                instant=datetime.fromisoformat(r.pop('时间戳').replace('Z','+00:00'))
                if instant.utcoffset() is None:
                    raise ValueError('时间戳应携带 UTC 偏移')
                r['日期']=instant.astimezone(zone).date().isoformat()
            r['时区']=zone.key
            if date.fromisoformat(r['日期']).isoformat()!=r['日期'] or Decimal(r['金额'])<=0:
                raise ValueError('请核对日期和金额')
            if not re.fullmatch('[A-Z]{3}',r['币种']) or not re.fullmatch(r'\d{1,12}(\.\d{1,2})?',r['金额']) or r['类型'] not in ('收入','支出','退款') or not r['商户']:
                raise ValueError('请核对币种、金额、收支类型与商户')
            r['金额']=format(Decimal(r['金额']),'.2f')
            if key(r) in seen:
                r.update(状态='待确认',备注='同日同币种同额，核实是否重复')
            seen.add(key(r))
        r.pop('时间戳',None)
    folder.mkdir(parents=True,exist_ok=True)
    tmp=folder/(digest+'.'+str(os.getpid())+'.tmp')
    tmp.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
    try:
        os.link(tmp,folder/(digest+'.json'))
    finally:
        tmp.unlink()

if __name__=='__main__':
    if sys.argv[1:]==['rates']:
        exchange_rates.main()
    elif sys.argv[1:]==['list']:
        for d,f in pending():
            print(json.dumps([d,str(f)],ensure_ascii=False))
    elif sys.argv[1:2]==['add']:
        add(sys.argv[2],json.load(sys.stdin))
    elif sys.argv[1:] in (['build'], ['sync']):
        if sys.argv[1]=='sync':
            day = datetime.now(ZONE).date().isoformat()
            table = exchange_rates.update(day)
            current = table.get(day)
            if current:
                print('汇率参考', current['source'], current['date'], '1 USD =', current['rates']['CNY'], 'CNY')
        subprocess.run([sys.executable,str(base/'build.py')],check=True)
    else:
        sys.exit('list | add SHA256 < 交易数组.json | rates | sync | build')
