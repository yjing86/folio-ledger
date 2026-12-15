"""Validate and serve a private Codex-authored morning briefing, independently of the ledger."""
import argparse
from datetime import date, datetime, timedelta
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
import unicodedata
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from folio import WORKSPACE

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DIR = WORKSPACE / 'briefings'
MAX_BYTES = 65536
AREAS = {'finance', 'health', 'life', 'career', 'mail'}
ROUTES = {
    '#home', '#ledger', '#investments', '#assets', '#cards', '#points', '#checks',
    '#rewards', '#plan', '#career', '#mail', '#health', '#health/overview', '#health/meals',
    '#health/apple', '#health/records', '#health/meds', '#health/archive',
}
LIMITS = dict(title=26, body=110, source=28, action=14)
BLOCK_TYPES = {'timeline', 'compare', 'trend', 'checklist', 'note'}
SNAPSHOTS = {'finance', 'health', 'assets'}
# Defense in depth. The author also reviews for names, identifying context and clinical details.
UNSAFE = re.compile(
    r'[<>@\\]|(?:https?|file|javascript|data):|//|www\.|(?:/|~)(?:Users|home|private|Volumes)/'
    r'|(?<!\d)(?!\d{4}-\d{2}-\d{2} [0-2]\d:[0-5]\d)(?:\d[ -]?){9}|尾号|卡号|账号|验证码|订单号|身份证|密码|病历号|配对码|密钥'
    r'|(?:shark|scan|manual)-[a-f0-9-]{8,}|eGFR|UACR|UPCR|肌酐|尿蛋白|病理诊断'
    r'|(?<![a-z])(?:mg|mmol|μmol|mmhg|bpm|μg)(?![a-z])|毫克|片药|加药|减药|停药|改药|调整剂量'
    r'|血压|血糖|心率|体重|病名|药量|尿酸|诊断结果|(?:\d+\s*(?:kg|公斤|千克|毫升))'
    r'|(?:[a-z0-9-]+\.)+(?:com|org|net|edu|cn|io|co|gov|app)(?:\b|/)',
    re.IGNORECASE,
)


def demo_mode():
    return os.getenv('FOLIO_DEMO') == '1' or not any(
        (ROOT / d).is_dir() for d in ('本地数据', 'data/local')
    )


def private_folder():
    folder = Path(os.environ.get('FOLIO_BRIEF_DIR') or DEFAULT_DIR).expanduser()
    if not folder.is_absolute() or folder.is_symlink():
        raise ValueError('请使用独立的本地简报目录。')
    folder = folder.resolve()
    if folder.is_relative_to(ROOT):
        raise ValueError('简报须保存在项目和账本之外。')
    return folder


def clock():
    return datetime.now(ZoneInfo(os.getenv('FOLIO_BRIEF_ZONE', 'Asia/Shanghai')))


def check_text(value, limit):
    if (not isinstance(value, str) or not value.strip() or value.strip() != value or len(value) > limit
            or any(unicodedata.category(c).startswith('C') for c in value)
            or UNSAFE.search(unicodedata.normalize('NFKC', value))):
        raise ValueError('请精简文字并去除链接、个人标识和医疗细节。')


def check_block(block, fields):
    kind = block.get('type')
    if not isinstance(kind, str) or kind not in BLOCK_TYPES:
        raise ValueError('简报区块类型无效。')
    fields.add('type')
    if kind == 'note':
        return
    fields.add('rows')
    if kind == 'trend' and 'unit' in block:
        check_text(block['unit'], 6)
        fields.add('unit')
    rows = block.get('rows')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 12:
        raise ValueError('每个数据区块需要一至十二行。')
    for row in rows:
        if not isinstance(row, dict) or set(row) != {'label', 'value'}:
            raise ValueError('每行仅接受 label 和 value。')
        check_text(row['label'], 26)
        value = row['value']
        if kind == 'trend':
            # bool is an int subclass. A true/false status must never be plotted as a measurement.
            if type(value) not in (int, float) or not -sys.float_info.max <= value <= sys.float_info.max:
                raise ValueError('走势数值必须为有限数字。')
        else:
            check_text(value, 48)


EVIDENCE = {
    '#ledger': {'income', 'expense', 'transfer', 'investment', 'pending', 'unpriced', 'all'},
    '#career': {'due', 'expired'}, '#mail': {'pending', 'calendar', 'today'},
    '#checks': {'payments', 'fees'}, '#investments': {'month'},
}


def check_evidence(entry):
    evidence = entry['evidence']
    if not isinstance(evidence, dict) or set(evidence) != {'start', 'end', 'view', 'comparison', 'next'}:
        raise ValueError('请提供时间范围、对照依据、下一步和可核对的视图。')
    try:
        start, end = (date.fromisoformat(evidence[k]) for k in ('start', 'end'))
    except (TypeError, ValueError):
        raise ValueError('依据日期无效。') from None
    if start.isoformat() != evidence['start'] or end.isoformat() != evidence['end'] or start > end:
        raise ValueError('依据日期范围无效。')
    view = evidence['view']
    href = entry.get('href')
    if (not isinstance(view, str) or not isinstance(href, str) or href not in ROUTES or
            view not in EVIDENCE.get(href, {'page'})):
        raise ValueError('请使用可在本地核对的来源和筛选条件。')
    if view == 'month' and evidence['start'][:7] != evidence['end'][:7]:
        raise ValueError('月报依据只能指定一个月份。')
    check_text(evidence['comparison'], 72)
    check_text(evidence['next'], 48)


def check_sections(data, day):
    """An author can arrange verified panels, never add markup or executable actions."""
    sources = {f'item:{i}' for i in range(len(data['items']))}
    sources.update(f'block:{i}' for i in range(len(data.get('blocks', []))))
    panels = {'finance', 'meals', 'career', 'wellbeing'}
    cards = sources | panels
    sections = data.get('sections', [])
    if not isinstance(sections, list) or len(sections) > 6:
        raise ValueError('首页最多六组。')
    used = set()
    for part in sections:
        if not isinstance(part, dict) or not {'title', 'cards'} <= part.keys() <= {'title', 'cards', 'wide'}:
            raise ValueError('请指定分组标题和内容。')
        check_text(part['title'], 22)
        keys = part['cards']
        if (not isinstance(keys, list) or not 1 <= len(keys) <= 3 or
                any(not isinstance(k, str) or k not in cards or k in used for k in keys)
                or len(set(keys)) != len(keys)):
            raise ValueError('首页分组只能选用一至三个已有内容，每项只能出现一次。')
        if 'wide' in part and (len(keys) != 2 or part['wide'] not in keys):
            raise ValueError('仅能加宽双栏中的一个内容。')
        used.update(keys)
    if sections and not {k for k in sources if k.startswith('item:')} <= used:
        raise ValueError('请为每条决定保留位置。')
    notes = data.get('notes', {})
    if not isinstance(notes, dict) or not notes.keys() <= panels:
        raise ValueError('提示须对应实时栏目。')
    if ('wellbeing' in used) != ('wellbeing' in notes):
        raise ValueError('生活建议只在当天需要时配置，并保留对应的位置。')
    for key, value in notes.items():
        fields = {'body', 'source'}
        optional = {'meals': {'beforeMeal', 'title'}, 'wellbeing': {'options', 'title', 'basis'}}.get(key, set())
        if (sections and key not in used) or not isinstance(value, dict) or not fields <= value.keys() <= fields | optional:
            raise ValueError('请为已选栏目提供建议和依据。')
        if 'title' in value:
            title = value['title']
            check_text(title, 22)
            if not re.search(r'[㐀-鿿]', title) or re.search(r'体脂|腰围|BMI|大卡|千卡|卡路里|kcal|磅|斤|[0-9０-９%％]', title, re.I):
                raise ValueError('饮食和生活标题只写行动。')
        if 'beforeMeal' in value and value['beforeMeal'] not in ('早餐', '午餐', '晚餐'):
            raise ValueError('餐前提示须指定早餐、午餐或晚餐。')
        if key == 'wellbeing':
            if 'basis' in value and value['basis'] not in ('activity', 'sleep'):
                raise ValueError('独立的生活建议须以近期活动或睡眠为依据。')
            variants = value.get('options', [])
            if 'options' in value and (not isinstance(variants, list) or len(variants) != 2):
                raise ValueError('两种日程有实质区别时才提供两个方案。')
            for option in variants:
                if not isinstance(option, dict) or set(option) != {'label', 'body'}:
                    raise ValueError('请给每个方案指定简短情境和具体行动。')
                check_text(option['label'], 8)
                check_text(option['body'], 55)
            if any(len({o[field] for o in variants}) < len(variants) for field in ('label', 'body')):
                raise ValueError('请合并重复的方案。')
            for txt in [value['body'], value['source'], *(x for o in variants for x in o.values())]:
                check_text(txt, 78)
                if re.search(r'体脂|腰围|BMI|热量缺口|大卡|千卡|卡路里|kcal|磅|斤|[0-9０-９%％]', txt, re.I):
                    raise ValueError('生活建议只写行动。测量数据在本机实时显示。')
        check_text(value['body'], 78)
        check_text(value['source'], 28)
        if not re.search(r'[\u3400-\u9fff]', value['body']):
            raise ValueError('栏目建议请用中文。')

    def timestamp(value):
        try:
            at = datetime.fromisoformat(value)
            if (at.tzinfo is not None and at.isoformat(timespec='minutes') == value
                    and abs((at.date() - day).days) <= 1):
                return at
        except (TypeError, ValueError):
            pass
        raise ValueError('关键时刻请用带时区偏移的 ISO 日期和时间，精确到分钟。')

    expires = data.get('expires', {})
    if not isinstance(expires, dict):
        raise ValueError('请按内容分别设置失效时间。')
    for key, value in expires.items():
        if key not in sources and key not in notes and not (key == 'summary' and 'summary' in data):
            raise ValueError('失效时间未对应到内容。')
        timestamp(value)
    moments = data.get('moments', [])
    if not isinstance(moments, list) or len(moments) > 3:
        raise ValueError('首屏最多保留三个关键时刻。')
    last = None
    for m in moments:
        if not isinstance(m, dict) or set(m) != {'at', 'label'}:
            raise ValueError('请核对关键时刻。')
        check_text(m['label'], 14)
        at = timestamp(m['at'])
        if last and at <= last:
            raise ValueError('关键时刻须按实际发生顺序排列。')
        last = at


def validate(data, day):
    allowed = {'date', 'items', 'blocks', 'order', 'summary', 'sections', 'moments', 'expires', 'notes'}
    if (not isinstance(data, dict) or not {'date', 'items'} <= data.keys() <= allowed
            or data['date'] != day.isoformat()):
        raise ValueError('请提交当天的 date、items 和支持的首页内容。')
    items = data['items']
    if not isinstance(items, list) or len(items) > 3:
        raise ValueError('只保留最多三件要事。')
    blocks = data.get('blocks', [])
    if not isinstance(blocks, list) or len(blocks) > 6:
        raise ValueError('最多允许六个简报区块。')
    check_sections(data, day)
    if 'order' in data:
        order = data['order']
        if (not isinstance(order, list) or len(order) != len(SNAPSHOTS)
                or not all(isinstance(area, str) for area in order) or set(order) != SNAPSHOTS):
            raise ValueError('快照顺序必须完整包含财务、健康和设备各一次。')
    lead = []
    if 'summary' in data:
        summary = data['summary']
        if (not isinstance(summary, dict) or summary.get('area') != 'life'
                or 'evidence' in summary or 'type' in summary):
            raise ValueError('整体建议应是一段简短的生活安排。')
        lead.append(summary)
    titles, bodies = set(), set()
    for index, entry in enumerate(lead + items + blocks):
        if not isinstance(entry, dict) or not isinstance(entry.get('area'), str) or entry['area'] not in AREAS:
            raise ValueError('请核对简报领域。')
        fields = {'area', 'title', 'body', 'source'}
        is_block = index >= len(lead) + len(items)
        if is_block:
            check_block(entry, fields)
        elif 'evidence' in entry:
            fields.add('evidence')
            check_evidence(entry)
        if 'href' in entry:
            if not isinstance(entry['href'], str) or entry['href'] not in ROUTES:
                raise ValueError('简报按钮只能打开受支持的本地页面。')
            fields.update({'action', 'href'})
        if set(entry) != fields:
            raise ValueError('请核对简报字段、依据来源和跳转按钮。')
        for field, limit in LIMITS.items():
            if field in entry:
                check_text(entry[field], 200 if is_block and field == 'body' else
                           150 if lead and not index and field == 'body' else limit)
        if not re.search(r'[\u3400-\u9fff]', entry['body']):
            raise ValueError('请填写中文说明。')
        if entry['source'].casefold() in {'未知', '不详', '无', '暂无', '待核实', 'ai', 'codex', '-', '—'}:
            raise ValueError('请标注可核实的依据来源。')
        for field, seen in [('title', titles), ('body', bodies)]:
            key = ''.join(unicodedata.normalize('NFKC', entry[field]).casefold().split()).rstrip('。.!！')
            if not key or key in seen:
                raise ValueError('简报要事和区块请勿重复。')
            seen.add(key)
    return items


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('JSON 字段重复。')
    return obj


def decode(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError('简报过长。')
    try:
        return json.loads(raw.decode('utf-8'), object_pairs_hook=unique_keys)
    except (UnicodeError, ValueError, RecursionError):
        raise ValueError('请提供有效的 UTF-8 简报 JSON。') from None


def save(data):
    if demo_mode():
        raise ValueError('演示模式不保存私人简报。')
    now = clock()
    validate(data, now.date())
    report = dict(data, generatedAt=now.isoformat(timespec='seconds'))
    folder = private_folder()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / (report['date'] + '.json')
    if path.is_symlink():
        raise ValueError('不覆盖简报链接。')
    if path.exists() and ('summary' in data or 'sections' in data):
        previous = read_day(now.date(), now)
        # Changes to visual material must not reset a user's decisions or ticks.
        def lists(edition):
            return [(i, block) for i, block in enumerate(edition.get('blocks', []))
                    if block['type'] == 'checklist']

        if previous and previous['items'] == data['items'] and lists(previous) == lists(data):
            report['updatedAt'] = report['generatedAt']
            report['generatedAt'] = previous['generatedAt']
    with NamedTemporaryFile('w', encoding='utf-8', dir=folder, delete=False) as stream:
        pending = Path(stream.name)
        try:
            json.dump(report, stream, ensure_ascii=False, allow_nan=False, indent=2)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
            if clock().date() != now.date():
                raise ValueError('已跨日，请重新核对简报。')
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)
    return report


def read_day(day: date, now: datetime):
    if not 0 <= (now.date() - day).days < 7:
        return None
    if demo_mode():
        if day != now.date():
            return None
        generated = now.replace(hour=0, minute=0, second=0, microsecond=0)
        return dict(date=day.isoformat(), generatedAt=generated.isoformat(timespec='seconds'), items=[
            dict(area='finance', title='月中先核对固定开销', body='打开本月支出明细，区分一次性采购和每月都会发生的费用，再决定下半月预算。',
                 source='演示账本', action='查看支出', href='#ledger',
                 evidence=dict(start=day.replace(day=1).isoformat(), end=day.isoformat(), view='expense',
                               comparison='对照前 12 个月同期。演示账本不代表实际预算。', next='核对大额支出，标出下个月仍会发生的部分。')),
            dict(area='health', title='补全昨天的饮食记录', body='午餐有一条记录待确认，核对后再看当天的统计。', source='演示餐食',
                 action='核对餐食', href='#health/meals', evidence=dict(
                     start=(day-timedelta(days=1)).isoformat(), end=(day-timedelta(days=1)).isoformat(),
                     view='page', comparison='上次核对时已保存，暂未确认。', next='核对后在饮食页单独确认。')),
            dict(area='finance', title='检查设备保修', body='有一件设备将在本月结束保修，先检查是否需要送修。', source='演示设备',
                 action='查看设备', href='#assets', evidence=dict(
                     start=day.isoformat(), end=day.isoformat(), view='page',
                     comparison='检查本月到期的设备，保修范围仍需核实。', next='查看设备详情和保修截止日期。')),
        ], blocks=[
            dict(type='trend', area='finance', title='周末通勤开支在回落', source='演示账本 · 最近四个周末',
                 body='连续三个周末下降。最后一个周末比第一个少花 55 元，先对照出行次数，再判断是否值得调整月票。',
                 action='查看收支统计', href='#investments', unit='元',
                 rows=[dict(label=label, value=value) for label, value in
                       [('四周前', 120), ('三周前', 98), ('两周前', 81), ('上周', 65)]]),
            dict(type='timeline', area='life', title='给下午留一段专注时间', source='演示日程 · 今日',
                 body='两场会议之间有 90 分钟，扣掉返程 20 分钟，可以留出 70 分钟整理提纲。',
                 rows=[dict(label='13:30', value='第一场会议结束'), dict(label='13:50', value='回到工位'),
                       dict(label='15:00', value='项目讨论')]),
        ], summary=dict(area='life', title='今天给自己留一段不被打断的时间',
                        body='两场会议之间留一段时间整理讨论提纲。明天的测评和面试相隔不远，今天先确认面试时段，避免临时改约。',
                        source='演示日程与面试通知'),
            notes=dict(meals=dict(body='若两场会议之间才有空吃饭，可以提前把午餐点好，留出一段完整的休息时间。',
                                  source='演示日程')),
            moments=[dict(at=generated.replace(hour=15).isoformat(timespec='minutes'), label='项目讨论'),
                     dict(at=(generated+timedelta(days=1,hours=15)).isoformat(timespec='minutes'),label='确认面试时段')],
            sections=[dict(title='今天的节奏', cards=['block:1', 'meals'], wide='block:1'),
                      dict(title='需要确认', cards=['item:1', 'item:2', 'item:0']),
                      dict(title='近期变化', cards=['block:0', 'finance'], wide='block:0')])
    path = private_folder() / (day.isoformat() + '.json')
    if path.is_symlink():
        raise ValueError('简报文件不能是链接。')
    try:
        with path.open('rb') as stream:
            report = decode(stream.read(MAX_BYTES + 1))
    except FileNotFoundError:
        return None
    if not isinstance(report, dict) or not isinstance(report.get('generatedAt'), str):
        raise ValueError('简报结构有误。')
    try:
        stamp = datetime.fromisoformat(report['generatedAt'])
    except ValueError:
        raise ValueError('简报时间格式错误。') from None
    if (stamp.tzinfo is None or stamp.isoformat(timespec='seconds') != report['generatedAt']
            or stamp > now or stamp.astimezone(now.tzinfo).date() != day):
        raise ValueError('简报生成时间与日期不符。')
    if 'updatedAt' in report:
        raw = report['updatedAt']
        updated = datetime.fromisoformat(raw) if isinstance(raw, str) else None
        if (not updated or not updated.tzinfo or updated < stamp or updated > now or
                updated.astimezone(now.tzinfo).date() != day or not ('summary' in report or 'sections' in report)
                or updated.isoformat(timespec='seconds') != raw):
            raise ValueError('简报更新时间异常。')
    validate({k: v for k, v in report.items() if k not in ('generatedAt','updatedAt')}, day)
    return report


def load_today():
    now = clock()
    return read_day(now.date(), now)


def history(include_failures=False, *, now=None):
    now = now or clock()
    results = []
    for offset in range(7):
        day = now.date() - timedelta(days=offset)
        try:
            report = read_day(day, now)
        except (ValueError, OSError, OverflowError):
            print(day.isoformat(), '简报读取失败，已跳过。', file=sys.stderr)
            if include_failures:
                results.append(dict(date=day.isoformat(), unreadable=True, items=[], blocks=[]))
            continue
        if report is not None:
            results.append(report)
    return results


def review_context():
    """A single clock snapshot with just enough history to spot repeated coverage."""
    now = clock()
    result = dict(date=now.date().isoformat(), timeZone=now.tzinfo.key,
                  demo=demo_mode(), recent=[], unreadable=[])
    if result['demo']:
        return result
    for report in history(include_failures=True, now=now):
        if report.get('unreadable'):
            result['unreadable'].append(report['date'])
            continue
        titles = [entry['title'] for key in ('items','blocks') for entry in report.get(key,())]
        if report.get('summary'):
            titles.insert(0,report['summary']['title'])
        result['recent'].append(dict(date=report['date'], titles=titles))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', nargs='?', default='status', choices=('status', 'save', 'today', 'history', 'context'))
    command = parser.parse_args().command
    if command == 'context':
        return review_context()
    if command == 'history':
        return history(include_failures=True)
    if command == 'today':
        return load_today()
    now = clock()
    if command == 'save':
        report = save(decode(sys.stdin.buffer.read(MAX_BYTES + 1)))
        from activity import note
        note('today','publish',count=len(report['items']))
    else:
        report = read_day(now.date(), now)
    return dict(date=report['date'] if report else now.date().isoformat(), timeZone=now.tzinfo.key,
                generatedAt=report['generatedAt'] if report else None, demo=demo_mode(),
                count=len(report['items']) if report else None,
                blockCount=len(report.get('blocks', [])) if report else None)


if __name__ == '__main__':
    try:
        print(json.dumps(main(), ensure_ascii=False))
    except ValueError as error:
        raise SystemExit(str(error))
    except (OSError, OverflowError, ZoneInfoNotFoundError):
        raise SystemExit('无法读写简报，请检查时区和本机目录权限。')
