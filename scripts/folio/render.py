"""Render an offline page from literal slots and publish private files atomically."""
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile


def script_data(value):
    """Encode one JSON value for JavaScript or an application/json script element."""
    return json.dumps(value, ensure_ascii=False, default=float, allow_nan=False,
                      separators=(',', ':')).replace('<', r'\u003c')


def render(template, bindings):
    """Only template tokens are dynamic. Data that looks like a token stays literal."""
    slots = re.compile('|'.join(map(re.escape, bindings)))
    remaining = dict(bindings)

    def insert(match):
        key = match[0]
        if key not in remaining:
            raise ValueError(f'Duplicate template slot {key}')
        return remaining.pop(key)

    page = slots.sub(insert, template)
    if remaining:
        raise ValueError('Missing template slots: ' + ', '.join(remaining))
    return page


def write_private(path: Path, text: str):
    """Avoid changing timestamps on idle builds and never expose a partial document."""
    if path.is_symlink():
        raise ValueError('Please choose a regular file for generated output.')
    data = text.encode('utf-8')
    if path.exists() and path.stat().st_size == len(data) and path.read_bytes() == data:
        if path.stat().st_mode & 0o077:
            path.chmod(0o600)
        return False
    stream = NamedTemporaryFile(dir=path.parent, prefix='.' + path.name + '-', delete=False)
    tmp = Path(stream.name)
    try:
        with stream:
            stream.write(data)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    return True
