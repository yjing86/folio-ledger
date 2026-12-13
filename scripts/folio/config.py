"""运行时数据源。示例与私人数据使用独立的目录、输出文件和浏览器存储。"""
from pathlib import Path
from zoneinfo import ZoneInfo
import json
import os

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'src'
# Older installations keep their original file URLs and automation paths.
LOCAL_DATA = ROOT / '本地数据' if (ROOT / '本地数据').is_dir() else ROOT / 'data/local'
DEMO_DATA = ROOT / '演示数据' if (ROOT / '演示数据').is_dir() else ROOT / 'data/demo'
DEMO = os.environ.get('FOLIO_DEMO') == '1' or not LOCAL_DATA.is_dir()
DATA = DEMO_DATA if DEMO else LOCAL_DATA
PAGE = ROOT / ('demo.html' if DEMO else 'index.html')
CONFIG = DATA / '设置.json'
SETTINGS = json.loads(CONFIG.read_text(encoding='utf-8')) if CONFIG.is_file() else {}
ZONE = ZoneInfo(SETTINGS.get('账本时区','Asia/Shanghai'))
