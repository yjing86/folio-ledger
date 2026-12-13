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

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DIR = ROOT.parent / 'Folio' / 'briefings'
MAX_BYTES = 16384
AREAS = {'finance', 'health', 'life'}
ROUTES = {
    '#home', '#ledger', '#investments', '#assets', '#cards', '#points', '#checks',
    '#rewards', '#plan', '#health', '#health/overview', '#health/meals',
    '#health/apple', '#health/records', '#health/meds', '#health/archive',
}
LIMITS = dict(title=26, body=110, source=28, action=14)
# Defense in depth. The author also reviews for names, identifying context and clinical details.
UNSAFE = re.compile(
    r'[<>@\\]|(?:https?|file|javascript|data):|//|www\.|(?:/|~)(?:Users|home|private|Volumes)/'
    r'|(?:\d[ -]?){9}|尾号|卡号|账号|验证码|订单号|身份证|密码|病历号|配对码|密钥'
    r'|(?:shark|scan|manual)-[a-f0-9-]{8,}|eGFR|UACR|UPCR|肌酐|尿蛋白|病理诊断'
    r'|\d\s*(?:mg|mmol|μmol|mmhg|毫克|毫升|片药)|加药|减药|停药|改药|调整剂量',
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


def validate(data, day):
    if not isinstance(data, dict) or set(data) != {'date', 'items'} or data['date'] != day.isoformat():
        raise ValueError('简报仅接受当天的 date 和 items。')
    items = data['items']
    if not isinstance(items, list) or len(items) > 3:
        raise ValueError('只保留最多三件要事。')
    titles = set()
    required = {'area', 'title', 'body', 'source'}
    for item in items:
        if (not isinstance(item, dict) or set(item) not in (required, required | {'action', 'href'})
                or not isinstance(item['area'], str) or item['area'] not in AREAS):
            raise ValueError('请核对简报领域、来源和字段。')
        if 'href' in item and (not isinstance(item['href'], str) or item['href'] not in ROUTES):
            raise ValueError('简报按钮只能打开受支持的本地页面。')
        for field, limit in LIMITS.items():
            if field not in item:
                continue
            text = item[field]
            if (not isinstance(text, str) or not text.strip() or text.strip() != text or len(text) > limit
                    or any(unicodedata.category(c).startswith('C') for c in text)
                    or UNSAFE.search(unicodedata.normalize('NFKC', text))):
                raise ValueError('请精简文字并去除链接、个人标识和医疗细节。')
        title = ''.join(unicodedata.normalize('NFKC', item['title']).lower().split())
        if title in titles or not re.search(r'[\u3400-\u9fff]', item['body']):
            raise ValueError('每件要事需要不同的标题和中文说明。')
        titles.add(title)
    return items


def decode(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError('简报过长。')
    try:
        return json.loads(raw.decode('utf-8'))
    except (UnicodeError, ValueError, RecursionError):
        raise ValueError('请提供有效的 UTF-8 简报 JSON。') from None


def save(data):
    if demo_mode():
        raise ValueError('演示模式不保存私人简报。')
    now = clock()
    items = validate(data, now.date())
    report = dict(date=data['date'], generatedAt=now.isoformat(timespec='seconds'), items=items)
    folder = private_folder()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / (report['date'] + '.json')
    if path.is_symlink():
        raise ValueError('不覆盖简报链接。')
    with NamedTemporaryFile('w', encoding='utf-8', dir=folder, delete=False) as stream:
        pending = Path(stream.name)
        try:
            json.dump(report, stream, ensure_ascii=False, indent=2)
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
            dict(area='life', title='明早的行程有调整', body='集合时间提前了半小时，今晚先确认出发时间。', source='演示日程'),
            dict(area='health', title='补全昨天的饮食记录', body='午餐有一条记录待确认，核对后再看当天的统计。', source='演示餐食',
                 action='核对餐食', href='#health/meals'),
            dict(area='finance', title='检查设备保修', body='有一件设备将在本月结束保修，先检查是否需要送修。', source='演示设备',
                 action='查看设备', href='#assets'),
        ])
    path = private_folder() / (day.isoformat() + '.json')
    if path.is_symlink():
        raise ValueError('简报文件不能是链接。')
    try:
        with path.open('rb') as stream:
            report = decode(stream.read(MAX_BYTES + 1))
    except FileNotFoundError:
        return None
    if (not isinstance(report, dict) or set(report) != {'date', 'items', 'generatedAt'}
            or not isinstance(report['generatedAt'], str)):
        raise ValueError('简报结构有误。')
    try:
        stamp = datetime.fromisoformat(report['generatedAt'])
    except ValueError:
        raise ValueError('简报时间格式错误。') from None
    if stamp.tzinfo is None or stamp > now or stamp.astimezone(now.tzinfo).date() != day:
        raise ValueError('简报生成时间与日期不符。')
    validate(dict(date=report['date'], items=report['items']), day)
    return report


def load_today():
    now = clock()
    return read_day(now.date(), now)


def history():
    now = clock()
    results = []
    for offset in range(7):
        day = now.date() - timedelta(days=offset)
        try:
            report = read_day(day, now)
        except (ValueError, OSError, OverflowError):
            print(day.isoformat(), '简报读取失败，已跳过。', file=sys.stderr)
            continue
        if report is not None:
            results.append(report)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', nargs='?', default='status', choices=('status', 'save', 'today', 'history'))
    command = parser.parse_args().command
    if command == 'history':
        return history()
    if command == 'today':
        return load_today()
    now = clock()
    if command == 'save':
        report = save(decode(sys.stdin.buffer.read(MAX_BYTES + 1)))
    else:
        report = read_day(now.date(), now)
    return dict(date=report['date'] if report else now.date().isoformat(), timeZone=now.tzinfo.key,
                generatedAt=report['generatedAt'] if report else None, demo=demo_mode(),
                count=len(report['items']) if report else None)


if __name__ == '__main__':
    try:
        print(json.dumps(main(), ensure_ascii=False))
    except ValueError as error:
        raise SystemExit(str(error))
    except (OSError, OverflowError, ZoneInfoNotFoundError):
        raise SystemExit('无法读写简报，请检查时区和本机目录权限。')
