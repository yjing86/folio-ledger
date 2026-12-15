# Refresh financial suggestions

Use the compact daily result first. For more evidence run `python3 scripts/insights.py`. Check rows, sums, refunds, gaps, browser-only omissions and one-offs. Compare the current elapsed days with the preceding twelve months through the same day. Do not claim a complete average when any period is missing. A repeated amount is only a candidate. Never treat a bonus as recurring or a suspected duplicate as savings.

If supported, write two or three distinct decisions in the dashboard language. Pipe JSON to `python3 scripts/insights.py save` with the latest `fingerprint` and `items`. Each item has title, numeric metric, body with numerical basis and conditions, action and a filter resolving to the evidence. Use status 已入账 and a four-digit year. Optionally narrow by type, category or categories and one of month, months or days. Use two-digit months or ISO dates within that year. Keep the previous suggestions if verification fails.
