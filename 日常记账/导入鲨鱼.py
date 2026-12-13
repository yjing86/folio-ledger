"""重建人民币历史导出的只读快照。原始 CSV 不变，截图流水与年度汇总不在写入范围。"""
import csv
import hashlib
import io
import json
import os
import re
import sys
import tempfile
from collections import Counter, defaultdict
from datetime import datetime
from decimal import Decimal
from pathlib import Path


sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from 数据路径 import DATA, DEMO
ROOT = DATA / '日常记账'
HEAD = ['日期', '收支类型', '类别', '金额', '备注']



def totals(rows):
    cents = Counter()
    size = 0
    for row in rows:
        cents[row['类型']] += int(Decimal(row['金额']) * 100)
        size += 1
    def money(n):
        return format(Decimal(n) / 100, '.2f')
    return {'笔数': size, '收入': money(cents['收入']), '支出': money(cents['支出']),
            '收支差': money(cents['收入'] - cents['支出'])}


def record(fields, ordinal, ref):
    if len(fields) != 5:
        raise ValueError(f'{ref} 应有 5 列')
    when, kind, category, amount, note = fields
    if kind not in ('收入', '支出') or not category:
        raise ValueError(f'{ref} 类型或分类异常')
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]{1,2})?', amount) or Decimal(amount) <= 0:
        raise ValueError(f'{ref} 金额异常')
    day = datetime.strptime(when, '%Y年%m月%d日').date()
    # 同笔交易在不同文件中定位不同，同一文件内各次出现却必须分别保留。
    identity = json.dumps([fields, ordinal], ensure_ascii=False, separators=(',', ':'))
    return {
        'id': 'shark-' + hashlib.sha256(identity.encode()).hexdigest()[:24],
        '日期': day.isoformat(), '类型': kind, '分类': category, '备注': note,
        '金额': format(Decimal(amount), '.2f'), '币种': 'CNY', '渠道': '', '商户': '',
        '状态': '已入账', '来源': '鲨鱼记账', '定位': ref
    }


def collect(source):
    merged, counts, file_info = {}, Counter(), []
    original, repeats = [], []
    names = sorted((p.name for p in source.glob('鲨鱼记账明细*.csv') if re.fullmatch(r'鲨鱼记账明细(?: [0-9]+)?\.csv',p.name)),key=lambda v:(len(v),v))
    if not names:
        raise ValueError('找不到鲨鱼记账导出')
    for name in names:
        raw = (source / name).read_bytes()
        reader = csv.reader(io.StringIO(raw.decode('utf-16'), newline=''), delimiter='\t', strict=True)
        if next(reader, None) != HEAD:
            raise ValueError(f'{name} 表头不正确')
        local, rows = Counter(), []
        for fields in reader:
            ref = f'{name}:{reader.line_num}'
            key = tuple(fields)
            local[key] += 1
            row = record(fields, local[key], ref)
            rows.append(row)
            slot = (key, local[key])
            if slot in merged:
                merged[slot]['定位'] += ' · ' + ref
                repeats.append(row)
            else:
                merged[slot] = row
        if not rows:
            raise ValueError(f'{name} 缺少流水')
        file_info.append({
            '文件': name, 'SHA256': hashlib.sha256(raw).hexdigest(),
            '最早日期': min(r['日期'] for r in rows), '最晚日期': max(r['日期'] for r in rows),
            '文件内完全相同额外笔数': len(rows) - len(local), **totals(rows)
        })
        original.extend(rows)
        counts |= local
    final = sorted(merged.values(), key=lambda r: r['日期'])
    if len(set(r['id'] for r in final)) != len(final) or len(final) != sum(counts.values()):
        raise ValueError('记录编号或合并笔数校验失败')
    if totals(original) != totals(final + repeats):
        raise ValueError('原表笔数或收支合计不平')
    yearly = defaultdict(list)
    for row in final:
        yearly[row['日期'][:4]].append(row)
    audit = {
        '币种': 'CNY', '规则': '按五个原始字段逐字比较。多个文件中同一组记录的出现次数取最大值，单个文件内的重复保留。',
        '口径': '仅核对原始 CSV，包含所有日期，未处理投资、退款或银行奖励。年度报表以网页为准。',
        '原表合计': totals(original), '跨文件合并的额外记录': totals(repeats),
        '导入合计': totals(final), '保留的文件内完全相同额外笔数': len(final) - len(counts),
        '合并定位': [r['定位'] for r in final if ' · ' in r['定位']],
        '按年份': {y: totals(rows) for y, rows in yearly.items()}, '文件明细': file_info,
    }
    return final, audit


def replace_json(path, value, compact=False):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', encoding='utf-8', delete=False) as tmp:
        json.dump(value, tmp, ensure_ascii=False, **({'separators': (',', ':')} if compact else {'indent': 2}))
        tmp.write('\n')
    os.replace(tmp.name, path)


if __name__ == '__main__':
    if DEMO:
        sys.exit('请先建立本地数据目录，不要把真实账单写入演示数据。')
    folder = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / 'Downloads'
    data, summary = collect(folder)
    replace_json(ROOT / '历史流水.json', data, compact=True)
    replace_json(ROOT / '导入核对.json', summary)
    print('原表', summary['原表合计']['笔数'], '跨文件合并', summary['跨文件合并的额外记录']['笔数'],
          '导入', summary['导入合计']['笔数'])
