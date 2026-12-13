"""独立下载公开美元牌价。只访问固定地址，不依赖本地账本。"""
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from http.client import HTTPException
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import HTTPRedirectHandler, Request, build_opener
import json
import sys
import time


sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from 数据路径 import DATA, ZONE
CACHE = DATA / '日常记账' / '汇率缓存.json'
LIVE = 'https://api.coinbase.com/v2/exchange-rates?currency=USD'
LATEST = 'https://api.frankfurter.dev/v1/latest?base=USD'
HISTORY = 'https://api.frankfurter.dev/v1/2026-01-01..?base=USD'
START = date(2026, 1, 1)

FETCH_ERRORS = (OSError, HTTPException, KeyError, TypeError, ValueError, InvalidOperation)
CODES = set(('USD CNY HKD EUR GBP CAD JPY SGD KRW AUD NZD CHF TWD MOP THB '
             'MYR INR IDR PHP VND AED MXN BRL DKK NOK SEK PLN CZK HUF ILS TRY '
             'ZAR ISK RON BGN').split())


def _day(value):
    d = date.fromisoformat(value)
    if d.isoformat() != value:
        raise ValueError('日期格式错误')
    return d


def _rates(values):
    if not isinstance(values, dict):
        raise ValueError('无牌价')
    rates = {'USD': '1'}
    for code, value in values.items():
        if code not in CODES or code == 'USD':
            continue
        try:
            n = Decimal(str(value))
            if not n.is_finite() or not 0 < n <= 1_000_000:
                continue
            n = n.quantize(Decimal('1e-12'), rounding=ROUND_HALF_UP)
            if n:
                rates[code] = format(n, 'f').rstrip('0').rstrip('.')
        except InvalidOperation:
            continue
    if 'CNY' not in rates:
        raise ValueError('缺少有效的人民币牌价')
    return rates


def _quote(day, item):
    source, stamp = item['source'], item['time']
    lag = (_day(day) - _day(item['date'])).days
    if source not in ('Coinbase', 'Frankfurter') or not 0 <= lag <= 7:
        raise ValueError('来源或报价日期错误')
    if source == 'Coinbase' and lag:
        raise ValueError('即时报价日期不符')
    if type(stamp) is not int or not 0 < stamp <= 8_640_000_000_000_000:
        raise ValueError('缺少有效抓取时间')
    return dict(source=source, date=item['date'], time=stamp, rates=_rates(item['rates']))


def load():
    try:
        data = json.loads(CACHE.read_text(encoding='utf-8'))
        if not isinstance(data, dict):
            raise ValueError('缓存格式错误')
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        print(f'无法读取汇率缓存（{exc}）', file=sys.stderr)
        return {}
    valid = {}
    for day, item in data.items():
        try:
            valid[day] = _quote(day, item)
        except (TypeError, ValueError, KeyError):
            print(f'跳过无效汇率缓存 {day}', file=sys.stderr)
    return valid


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _fetch(url):
    if url not in (LIVE, LATEST, HISTORY):
        raise ValueError('未知公开汇率来源')
    request = Request(url, headers={'Accept': 'application/json', 'Cache-Control': 'no-cache'})
    with build_opener(_NoRedirect).open(request, timeout=12) as response:
        body = json.loads(response.read(8 * 1024 * 1024), parse_float=Decimal)
    stamp = time.time_ns() // 1_000_000
    if url == LIVE:
        body = body['data']
        quoted = datetime.fromtimestamp(stamp / 1000, ZONE).date().isoformat()
        if body['currency'] != 'USD':
            raise ValueError('报价基准错误')
    else:
        if body['base'] != 'USD' or body.get('amount', 1) != 1:
            raise ValueError('报价基准或单位错误')
        quoted = body['date'] if url == LATEST else None
    if not isinstance(body['rates'], dict):
        raise ValueError('无牌价')
    return quoted, body['rates'], stamp


def _save(data):
    f = NamedTemporaryFile('w', dir=CACHE.parent, encoding='utf-8', delete=False)
    path = Path(f.name)
    try:
        with f:
            json.dump(data, f, ensure_ascii=False, sort_keys=True, indent=2)
            f.write('\n')
        path.replace(CACHE)
    finally:
        path.unlink(missing_ok=True)


def _past(cache, end):
    """补齐自然日，遇休市最多回溯七天。后到的日线只更正回退日期。"""
    _, table, stamp = _fetch(HISTORY)
    daily = {}
    for day, values in table.items():
        try:
            daily[_day(day)] = dict(source='Frankfurter', date=day, time=stamp, rates=_rates(values))
        except (TypeError, ValueError):
            continue
    if not daily:
        raise ValueError('未取得历史牌价')
    last = None
    d = START - timedelta(days=7)
    while d < end:
        if d in daily:
            last = d
        if d >= START and last and (d - last).days <= 7:
            key = d.isoformat()
            old = cache.get(key)
            if not old or (old['source'] == 'Frankfurter' and old['date'] < last.isoformat()):
                cache[key] = daily[last]
        d += timedelta(days=1)


def update(today):
    """刷新今天的即时报价并补齐固定范围的历史日表。"""
    end = _day(today)
    previous = load()
    cache = previous.copy()
    old = cache.get(today)
    for url, source in [(LIVE, 'Coinbase'), (LATEST, 'Frankfurter')]:
        if url == LATEST and old and old['source'] == 'Coinbase':
            break
        try:
            day, values, stamp = _fetch(url)
            quote = _quote(today, dict(source=source, date=day, time=stamp, rates=values))
        except FETCH_ERRORS as exc:
            print(f'获取 {source} 汇率失败（{exc}）', file=sys.stderr)
            continue
        if not old or (source == 'Coinbase' and old['source'] != source) or (
                quote['date'], stamp) > (old['date'], old['time']):
            cache[today] = quote
        break
    try:
        _past(cache, end)
    except FETCH_ERRORS as exc:
        print(f'获取公开历史汇率表失败（{exc}）', file=sys.stderr)
    if cache != previous:
        _save(cache)
    return cache


if __name__ == '__main__':
    today = datetime.now(ZONE).date().isoformat()
    data = update(today)
    current = data.get(today)
    if current:
        fetched = datetime.fromtimestamp(current['time'] / 1000, ZONE).strftime('%Y-%m-%d %H:%M')
        print(f"{current['source']} · 报价日 {current['date']} · {ZONE.key} {fetched} 获取 · "
              f"1 USD = {current['rates']['CNY']} CNY")
    else:
        print(f'{today} 暂无可用牌价')
    print('2026 年起至昨天，公开汇率缓存覆盖', sum(START.isoformat() <= d < today for d in data), '天')
