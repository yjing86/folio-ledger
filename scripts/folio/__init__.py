"""Local data sources and reporting for Folio."""

from pathlib import Path

# Keep personal state outside the checkout. Older installations use a Folio sibling.
_home = Path(__file__).resolve().parents[3]
WORKSPACE = _home / 'data/workspace'
if not WORKSPACE.is_dir():
    WORKSPACE = _home / 'Folio'
