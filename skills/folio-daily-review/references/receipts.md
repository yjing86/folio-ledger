# Match the event before consuming evidence

Use `python3 scripts/transactions.py` with the subcommands below. Each HASH is the full digest from `inbox`. Group related sources, check across dates and attach later evidence to the existing row. Finish all related updates before consuming a shared digest.

## Money

- Prefer the owner's date. For purchase screenshots use the local capture date, including paid preorders and group purchases awaiting fulfillment. Prefer capture metadata, then the dated shortcut filename or local receipt day. Note any fallback. Exclude ads, suggestions and unused coupons. Never substitute the processing day or a conflicting timestamp. For other transactions use local settlement day. Resolve relative dates against the note's timestamp.
- Match existing transactions first. An owner note that states the purpose, amount and clear direction is sufficient, including shorthand for actual spending. Use the stated day or the local day of the note. Leave unknown payment channels blank. Never post a quote, plan, unpaid request or contextual hint as a payment. If ambiguous, ask only for the missing fact.
- Resolve currency before import. Honor the owner's correction or the explicit original price. If omitted from a note or image, infer the original ISO currency from local merchant pricing, transaction location or related confirmed purchases on the same trip. Post directly and briefly record the basis in 备注. A local subway fare in Shanghai, Los Angeles or Hong Kong normally uses CNY, USD or HKD respectively. Language, time zone, card origin or an ambiguous symbol alone is insufficient. Leave conflicting or genuinely ambiguous cases pending. Never infer the amount.
- Use `add-text HASH [HASH ...]` for reviewed text-only transactions or `add HASH [HASH ...]` when the group includes images. Send an array via stdin. Each row uses 日期, 商户, 金额 (positive decimal string), 币种 (original ISO code), 类型, 分类, 渠道, 状态 and 备注. Add 时区 (IANA) and 时间戳 (ISO with offset) only if reliable. Record independent charges separately. Unclear fields can use 待确认 and a short reason. For add-text use 已入账 and a category. Ambiguous or duplicate candidates remain in the inbox. Attach later matching images to the existing transaction. Book refunds separately when actually received.
- For later evidence use `lookup YYYY-MM-DD USD 25.00`, `lookup HASH` or a batch identifier. On a unique confirmed match use `attach TRANSACTION_ID HASH [HASH ...]`, optionally with `--note` and a redacted stdin note. Never replace an amount from a text hint alone.
- Only explicitly confirmed partner purchases or refunds receive `"用途标记":"给对象"`. A gift does not establish the recipient. For a unique later correction back up 设置.json privately and change only 单笔修正[transaction ID].用途标记 to 给对象 or explicitly clear it. Verify after rebuilding.

## Non-payment evidence

A note or image can document points, fees, benefits, expirations, rewards, application plans or reminders. Inspect the matching private record, back it up, preserve its schema and verify any unambiguous authorized changes. Do not alter browser-only checks or infer payments from reminders.

Use `note HASH [HASH ...]` with stdin JSON such as `{"分类":"积分","摘要":"已核对有效期"}` (limits 20 and 160 characters) for verified updates, standalone information and clear duplicates. This archives a note in 日常记账/财务事项 without cash flow. If a payment consumes the digest, describe any other updates in the daily report. Keep unresolved work pending.

For a single non-payment image provided directly by the owner outside the inbox, use `note-image HASH PATH` with the same JSON. Verify its hash and contents first. Leave the original in place.
