"""Build the private equipment catalog and resolve local product photography."""
from pathlib import Path
import json
import re


def sample():
    basic = dict(currency='CNY', sale=0, end='', warranty='', links=[], saleLinks=[], extras=[],
                 note='', target=0, favorite=False)
    return [
        dict(basic, id='demo-camera', name='旅行相机', category='影像', date='2025-05-12',
             price=4200, target=6, favorite=True, extras=[
                 dict(name='备用电池', date='2025-07-02', amount=120, links=[], included=False)]),
        dict(basic, id='demo-phone', name='随身手机', category='手机', date='2026-01-03',
             price=680, currency='USD', rate='7.1', warranty='2027-01-02', target=1.3),
        dict(basic, id='demo-speaker', name='蓝牙音箱', category='智能家居', date='2024-05-20',
             price=680, end='2025-03-14', sale=260),
        dict(basic, id='demo-tablet', name='绘图板', category='电脑与平板', date='2025-09-15',
             price=2300, idle=True, tags=['设计']),
    ]


def asset_data(root: Path, data: Path, demo: bool):
    directory = data / '设备资产'
    file = directory / '设备.json'
    items = json.loads(file.read_text()) if file.is_file() else sample() if demo else []
    sources = {}
    for document in sorted(directory.glob('*图片来源.json')):
        sources.update(json.loads(document.read_text()))
    layout = directory / '图片展示.json'
    framing = json.loads(layout.read_text()) if layout.is_file() else {}
    images, seen, used = {}, set(), set()
    for a in items:
        key = a['id']
        if key in seen or not re.fullmatch('[a-z0-9][a-z0-9-]{0,90}', key):
            raise ValueError('设备编号无效或重复')
        seen.add(key)
        for bill in a['links'] + a['saleLinks'] + [b for extra in a['extras'] for b in extra['links']]:
            if bill in used:
                raise ValueError('设备流水重复关联')
            used.add(bill)
        for ext in ('webp', 'png', 'jpg', 'jpeg', 'avif'):
            path = directory / '图片' / f'{key}.{ext}'
            if not path.is_file() or path.is_symlink():
                continue
            source = sources.get(key, {})
            images[key] = dict(src=path.relative_to(root).as_posix(), note=source.get('note', ''),
                               frame=framing.get(key, {}))
            break
    return json.dumps(dict(items=items, images=images), ensure_ascii=False,
                      separators=(',', ':'), allow_nan=False).replace('<', r'\u003c')
