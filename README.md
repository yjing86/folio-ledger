# Orbit

Orbit is a local-first workspace with a Simplified Chinese interface. **今日** shows priority tasks, the daily brief and snapshots of finances, applications, health and equipment. Press Command-K or Control-K to find a section, start an entry or search the ledger. On compact screens, **更多** opens job applications, equipment and reminders.

[Daily briefing](skills/folio-daily-brief/SKILL.md) · [Finance review](skills/folio-daily-review/SKILL.md) · [iPhone shortcuts](shortcuts/README.md) · [Monthly reports](#monthly-reports) · [Equipment](#equipment)

## Try the demo

Use Node.js 20.11+ and Python 3.10+ with an IANA time zone database. Run `npm run preview` and open [the local demo](http://127.0.0.1:4821/). It uses generated examples and a separate browser storage prefix. The journal is an optional local service. No runtime package installation is required.

## Web assistant

Orbit retains the original Folio storage keys, loopback address and signed shortcut names. On macOS place the launcher `启动 Orbit.command` next to the `app/` checkout. Keep private state in sibling directories `data/finance`, `data/health` and `data/workspace`. The presence of `data/workspace` selects this layout. Older installations continue to use the original Folio directory.

For the unified layout, link `app/本地数据` to `../data/finance` so standalone pages can resolve images. The server only accepts referenced artwork under that exact target and rejects links below it. Keep the ledger, original reports, generated pages and local configuration out of Git.

For personal use, configure the private data source, run `npm run build`, then `npm start`. The macOS launcher `scripts/start-portal.command` starts the service and opens `http://127.0.0.1:4820/`. Leave the service running while using the site. It is intended for a trusted, single-user computer. Do not expose its port to the network or host the generated pages publicly.

- **Daily briefs.** A separately scheduled Codex session uses the [briefing skill](skills/folio-daily-brief/SKILL.md) to verify sources and write a dated edition. The web server displays it and six preceding calendar days. The author can choose priorities, snapshot order, timelines, charts, comparisons and checklists. Missing or unavailable editions are labeled. The server does not contact a model. **我想关注** saves topics for the next review in `../data/workspace/preferences/focus.json`. Briefings live in `../data/workspace/briefings/` by default. Keep both outside version control.
- **Finance.** The static build still supports the original ledger, cards, rewards, points, application planning, reports and equipment. Browser edits belong to the exact origin. To move from a local file, use **迁移旧版浏览器记录** in the original browser, export the private file, then open the same control at the new address. Review the counts before importing. Existing destination records take precedence. Treat the transfer file as sensitive.
- **Optional health workspace.** This repository contains the visual integration and adapter only. `FOLIO_HEALTH_APP` points to a trusted, compatible local journal code directory (default `../data/health/renal-journal`). `FOLIO_HEALTH_DATA` points to its separate private store (`../data/health/health_dashboard`). The journal supplies the server modules and web assets. Without it, the other workspaces remain usable. Never install untrusted code at that path. No separate mobile app is needed.
- **Meal imports.** An authorized external workflow may read a verified private Google Sheet into the journal's meal store. The portal uses local files. It never writes to the sheet, exports medical records to the ledger, or embeds private briefings in the HTML build.

## Career tracker

Open **求职** to review pending deadlines, weekly activity and application outcomes. Select a Sankey node or ribbon to inspect the matching roles. Counts at the top can overlap. The diagram groups each role once by its furthest recorded stage. Invitations and confirmed completions have different labels. The weekly chart uses the first date in the submission evidence, which can differ from the submission date.

The optional read-only adapter looks for `../data/workspace/applications/config.json` outside the checkout. Set `source` to the absolute path of a UTF-8 CSV with columns 编号, 公司, 岗位, 地点, 通知截止日期, 状态, 提交时间/证据 and 求职类别. Optional `threads` is a list of local Codex thread IDs for navigation. Optional `employers` maps aliases to display names for counting. For a workspace that exposes only the CSV, set `source` to a symbolic link to the existing tracker. Optionally set `expectedSource` to the absolute path of the original file so a replaced or redirected link fails validation. The dashboard resolves the link on each read and finds the reviewed archive beside the original file. Writers must replace the original file when saving atomically. Replacing the link itself would create a second tracker. The local dashboard rereads the tracker on entry, refresh and roughly once per minute while visible.

An optional private `evidence.json` beside the configuration maps row IDs to reviewed annotations. Each requires `match` and `status` to equal the source company and status. Review mismatches before reapplying the annotation. Fields include `screen`, `assessment`, `interview` (invited, recorded or done), `offer` (received or accepted), `event`, `deadline` (ISO timestamp with offset), `estimated`, `summary` and `sameAs` (original row ID for a repeated application). Only reviewed entries with `applied: true` from the adjacent `归档/历史岗位筛查.csv` are included. Prefix archive IDs with `archive-`. Check the local summary with `python3 scripts/career.py --summary`. Neither private files nor summaries belong in Git or a shared build. The demo server uses synthetic data.

## Standalone finance dashboard

Use Python 3.10 or later with an IANA time zone database. From the repository root, run the following command.

```sh
python3 scripts/build.py --demo
```

Open `demo.html`. On the first build, Orbit creates fictional transactions, cards, and accounts in `data/demo/`. Later builds reuse the same dataset. The demo has separate browser storage and cannot read the private receipt inbox.

To explore the reports, open **银行奖励** (Bank rewards), select a bank, and open a payment. Then find the same payment under **统计 → 年度 → 历年汇总** (Reports → Annual summary). The reward is already part of the year's income.

You can also run `npm run demo`. There are no third-party packages to install. The dashboard works offline with saved data. Refreshing exchange rates requires a connection.

## Equipment

Open **设备** to see the gallery or list. Filter by status, purchase currency and category, or search for a model, alias, tag or accessory. Select a chart category to filter the items and drag along a trend to inspect a date. **待核对** flags differences, unmatched charges and missing conversions. The home page shows current equipment and account tasks even while browsing a past financial period.

- From an existing posted expense under **明细**, open **登记设备或追加费用** to register a purchase or add a repair to an existing item. From an eligible receipt, attach sale proceeds to an item. The editor shows the change before saving. From an item, open individual charges or all linked transactions. One transaction ID can only be used once.
- Keep a recorded price for a trade-in or partial payment, or follow the linked transactions and their refunds. For a separately tracked financed purchase, use **购价单独记录，无需关联流水**. Keep loan payments in the ledger. Check **已含在购入价格内** for an itemized component of a bundled price.
- Net cost is purchase price plus separate costs less resale proceeds. Daily cost includes the first day and stops changing on retirement. The daily target uses the purchase currency. Only ledger entries affect cash flow. The asset values are historical costs and do not estimate resale value.
- Each charge keeps its currency, date and optional manual rate. The gallery converts each charge before aggregation. For pre-2026 history with no quote, it labels estimates based on today's available rate. Items missing required rates stay outside converted totals. Active warranties appear under **提醒** within 30 days of expiry.

Keep the source inventory in `设备资产/设备.json` inside your private data directory. Product images are optional local files named by item ID in `设备资产/图片/`. In a browser, use **设备 → 导出与备份** to export the filtered CSV or save the browser's edits as JSON. Keep the original private directory and the separate ledger backup as well. The daily review can read file records, while browser edits remain local to that browser.

The [daily review](skills/folio-daily-review/SKILL.md) describes the `scripts/assets.py` commands for a purchase, additional charge or resale. Rebuild and refresh after a file change.

## Card planner

Open **开卡计划**. **准备办** lists planned products, **全部卡** includes the entire catalog, and **申请记录** keeps submitted, approved, declined, and deferred applications separate from the queue. Filter by product type, issuer, category, fee or status, or search for a name, benefit or private note. **优先** pins a card in the default queue order.

**申请排期** edits multiple target months and estimates the effect of planned personal credit cards on the Chase 5/24 window. Use the 5/24 panel to record actual opening months. Missing dates stay unknown. Estimates use the configured US time zone and exclude debit cards. The fee summary covers only the planned queue, before credits and waivers. Compare up to three products across filters. Comparisons annualize monthly fees.

Application data stays in browser storage. Use **备份与恢复** at the bottom of the planner to export a private JSON file. Check the preview before confirming a restore, which replaces only the planner records in that browser. Demo and personal files are isolated. Product definitions and artwork remain separate.

## Set up a personal ledger

**Keep the generated personal page private.** The build embeds financial records in `index.html` and loads card images from relative paths. Keep the page and data directories together. Do not publish them on a static host or commit them to Git.

1. Create `data/local/` and use [the demo generator](scripts/seed_demo.py) as a reference for the directory structure and JSON schemas. Populate the files with your own trusted data. Remove all sample records before using the ledger.
2. Set the ledger time zone (`账本时区`) and US time zone (`美国时区`) in `设置.json` using IANA names.
3. Run the commands below, then open `index.html`. Rebuild and reload the page after changing source data.

```sh
python3 scripts/build.py
python3 tests/test_ledger.py
```

Without a local data directory, the build defaults to the demo. Existing installations keep using `本地数据/` and `演示数据/` when those directories exist. Use `--demo` to select the demo explicitly.

### Data files

All paths below are relative to the selected data directory. The Chinese names are literal file names and JSON keys.

| Path | Contents |
| --- | --- |
| `设置.json` | Export cutoff, time zones, application priorities, and optional category or transaction overrides |
| `日常记账/历史流水.json` | Original transaction records with stable IDs, positive decimal amount strings, and a separate transaction type |
| `日常记账/流水/` | Imported transactions, evidence hashes, and supplemental notes |
| `日常记账/汇率缓存.json` | Cached daily exchange rates quoted against USD |
| `投资/年度数据.json` | Historical annual statements and investment breakdowns |
| `薅羊毛/银行奖励.json` | Bank reward receipts linked to existing transaction IDs |
| `积分/`, `待办卡/`, `卡面/` | Loyalty accounts and policies, card products, and local artwork |
| `卡片.json` in each card or credit account directory | Account details, fee rules, and payment checks |

### Wallet and reminder keys

A US deposit bundle uses separate `checking` and `savings` objects. A standalone debit card uses one record with `bank`, `name`, `network`, `last4`, `art`, `fee`, `rules` and `note`. Keep the suffix a four-character string. Set `defaultChecked` only for a confirmed waiver and use `openedMonth` (`YYYY-MM`) to keep the card out of earlier reviews. A month-keyed `rewardSelections` object records category choices without posting income.

A debit card with a matching catalog `productId` and `openedMonth` appears in application history. Its wallet status takes precedence over an earlier wish and keeps the browser note. It creates one fee review, with no credit repayment or 5/24 entry.

Do not rename existing review keys. When a new account would reuse a suffix for the same check type, assign a permanent `reminderId` to the new record. Use lowercase ASCII letters, digits, underscores and hyphens, starting with a letter or digit. The build stops on collisions before replacing the page.

### Browser edits and backups

The browser applies edits on top of the built data. Changes to transactions, amounts, exchange rates, and annual investment settlements stay in that browser. Python reports and AI summaries read the files on disk, so their figures can differ from the interactive dashboard.

Before changing browsers, moving the page, or clearing site data, open **明细 → 备份与恢复** (Transactions → Backup and restore) and download your changes. The backup includes ledger edits, annual settlements, and cached quotes. It excludes the original data files, reminder and insight checkmarks, loyalty updates, and card application progress. Back up the data directory separately. Demo and personal backups cannot be restored into each other.

## How the totals work

The dashboard, ledger, and annual reports use the same calculation.

**Personal surplus = ordinary income − net spending + net investment income**

Refunds reduce spending. The cumulative surplus tracks personal results. Bank balances and cash movements can differ from it.

### Monthly reports

Open **统计 → 月度**. By default the baseline is the mean of the preceding twelve months. Select one, three, six or twelve months. The current month compares the same elapsed days in the ledger time zone, capped at each month’s end. Completed months compare full calendar months. A missing period or exchange rate suppresses comparisons. Priced rows remain visible.

- Review income, spending after refunds and surplus. Select **怎么算** beside a month to see purchases, refunds, tuition when applicable, average spending per calendar day, and transfers in each direction.
- Move along the cumulative spending chart to inspect a day. Switch the category table between expenses and income. Select a category or its baseline to inspect the contributing transactions. The baseline drill-down lists all matching records and their sum before averaging.
- Use the 12-month chart to compare spending, ordinary income and surplus. All reports include tuition in spending. Stripes mark the current month. A dash marks missing data. Select a bar to open that month.
- Select a date in the net spending calendar to see that day's purchases and refunds. Transfers show money in, money out and their difference separately.
- Choose a row in the yearly month list to reopen its report. The finance overview chart's **月报** link opens the highlighted month. **年度** retains investment settlement, annual trends and historical reconciliation. Annual adjustments never get assigned to an arbitrary month.

### Transfers and gifts

A stored transaction has a direction and a category. **资金往来** (transfers) appear separately with their original amounts and signs. They affect neither income nor personal surplus. Choose **家庭支持** for family support and **公积金提取** for withdrawals from an existing housing fund. Refundable deposits, reimbursements and explicit prepaid top-ups use the same reporting rule. A prepayment should be followed by one expense for the actual purchase. Historical gift card purchases retain their original category unless identified as a top-up.

The build computes historical adjustments in the original statement categories before separating transfers. This keeps original reconciliation entries intact. Add the signed transfer net to personal surplus to recover the net movement of all recorded rows.

Recipient tags are optional metadata. Use `"用途标记":"给对象"` only for an expense or refund explicitly identified by the user. The category stays unchanged. Enter **给对象** as a search term in **明细** to see only tagged records, optionally with other filters. The CSV includes this field. Untagged gifts remain ordinary gifts.

### Sorting transactions

In **明细**, choose a quick sort or open **多维排序**. Add fields in priority order, select the direction of each and use the arrows to reorder them. Apply to update the results, or cancel to discard the draft. For example, use month descending, category ascending and amount descending to see the largest transactions per category within each month. The month includes the year.

Select a column heading to sort by it. Shift-click a heading to add it or reverse its current direction. Select an active priority chip to reverse that field. Use **恢复默认** and **应用排序** for newest first. This browser remembers the field order and directions separately for demo and personal data.

Amount sorts compare absolute amounts after conversion to the reporting currency. Missing values sort last within each group. Matching records are sorted before pagination, with newer dates breaking remaining ties. CSV export uses the same order for all matching records. Sorting leaves the source data and totals unchanged.

### Category groups

The overview separates housing, daily supplies, tuition, subscriptions and other expenses. Income groups include pay, side work, grants, rewards, gifts, rebates, resale and other receipts. In **明细** (Transactions), choose a group to reveal its subcategories. For example, **旅行** includes flights, hotels, travel documents, and other travel costs. Search accepts both levels. CSV exports include the group, current category, and original category.

Grouping changes the presentation without altering the imported records. Tuition is separate from learning supplies and office costs. Investment settlements and historical adjustments remain separate. Custom categories keep their original labels under the relevant group.

### Bank rewards and cashback

**银行奖励** groups posted payments by bank. Select a year and a reporting currency to see net receipts, each bank's share, and the underlying transactions.

- **Converted totals.** Choose CNY, USD, or HKD to convert each payment from its original currency using the rate for its posting date. Missing quotes are flagged. Those payments remain visible in the original currency and are excluded from converted totals and shares.
- **Original currency.** Choose a filter such as `仅 USD` (USD only) to restrict the view to payments received in that currency. The `原币到账` breakdown also links to the relevant transactions.
- **Eligibility.** Posted income categorized as `银行奖励` is included. A `返现奖励` (cashback) entry also qualifies if it has a linked bank receipt or Orbit can identify the bank from the merchant. Ordinary merchant cashback stays outside the bank reward subtotal.
- **Income and withholding.** Net receipts count once as ordinary income. The annual table shows `含银行奖励` (including bank rewards) under `普通收入` (ordinary income). Select the subtotal to inspect the exact transactions. Withholding is shown for reference from the receipt and is never deducted a second time.

Each receipt's `关联流水` must identify a different retained income record in `日常记账/历史流水.json`. At build time, Orbit applies the receipt's `到账日期` (posting date), `币种` (currency), and `确认到账` (net amount received) to that record. Editing a payment in the browser updates the reward and income views together. The original gross amount and withholding terms remain on the receipt.

### Historical reconciliation and investment settlements

Open **统计 → 年度 → 历史对账与补充项** to compare imported transactions with the original annual statements. Orbit records differences as read-only, year-level adjustments. These adjustments have no invented transaction day and do not affect monthly totals, spending categories, or median purchase size. Later edits and additional transactions change the working totals without rewriting the original export.

For years from 2026 onward, use **统计 → 年度 → 年度投资结算** to enter the full year's net investment result in CNY. Use a negative amount for a loss or zero for a flat year. Until settlement, only posted investment transactions count. After settlement, Orbit adds the difference between the entered result and the recorded net amount. It recalculates that difference when transactions or rates change. You can revise or undo the settlement without deleting the underlying transactions.

### Transaction dates and exchange rates

Orbit preserves the entered calendar date. Imports with an explicit UTC offset can be converted into the specified IANA time zone. The importer never chooses a payment date from a file timestamp. If the owner elects to book purchases by screenshot date, the reviewer supplies the capture date explicitly. When capture metadata is missing, the reviewer uses the dated shortcut filename or receipt day and documents the fallback. Account checks, points reminders, and application months follow the relevant regional calendar.

A manually entered settlement rate takes priority. For the current ledger day, the browser requests [Coinbase reference rates](https://docs.cdp.coinbase.com/coinbase-app/track-apis/exchange-rates) on opening and every five minutes while the page is visible. The displayed timestamp records when Folio retrieved the quote. Today's converted totals can change as quotes update.

For earlier dates, Orbit uses saved quotes and [Frankfurter daily rates](https://frankfurter.dev/v1/) from January 2026 onward. If a daily quote is unavailable, it looks back up to seven days. Each converted amount is rounded to two decimal places before aggregation. The browser and file cache may have fetched quotes at different times. Rate requests use fixed public URLs and contain no transaction details.

```sh
python3 scripts/transactions.py rates   # Refresh the file cache
python3 scripts/transactions.py sync    # Refresh rates and rebuild the page
```

Use `单笔修正` in `设置.json` for exceptions keyed by transaction ID. For a verified purchase price correction, set `金额` to a positive decimal amount in the original currency. The imported file remains intact, each corrected row retains `原金额`, and prior annual reports are reconciled again. Set `重复于` to the ID of the record to keep when excluding a duplicate. For confirmed future income, set `到期入账` to `true` to include it when its transaction date arrives. Other planned entries require confirmation when due.

## Import screenshots and notes from iCloud

Download the signed [Folio Capture](shortcuts/Folio%20Capture.shortcut) and [Folio Note](shortcuts/Folio%20Note.shortcut) workflows. Follow the [setup guide](shortcuts/README.md) to select your own iCloud folder. The optional macOS workflow uses an iPhone Shortcut to save files and a local task to interpret them. The CLI accepts structured transactions and keeps the original evidence in iCloud.

By default, the inbox is **iCloud Drive → 快捷指令 → 记账待导入**. For `~/Desktop/Orbit/app/`, choose **iCloud Drive → 桌面 → Orbit** in both shortcuts. The scanner checks the sibling `记账待导入/` first and reads the previous `Finance/记账待导入/` and Shortcuts inboxes if present. It never creates the old folders and deduplicates files by content across locations.

Save files at the inbox root or in `YYYY-MM-DD/` subdirectories. Files from a single share can use the naming pattern `YYYY-MM-DD_HHmmssSSS_123456_01.png` and a matching `.txt` name. The six-digit value identifies the batch and the final number identifies a file within it.

1. Run `python3 scripts/transactions.py inbox` to list pending files and their SHA-256 hashes. The older `list` command is also supported.
2. Review images and text together. Each transaction group needs at least one image. Keep unmatched notes for a later import. Run `python3 scripts/transactions.py add HASH1 HASH2` with the relevant hashes and pass a JSON array of transactions on standard input.
3. To add evidence to an existing import, look it up with `python3 scripts/transactions.py lookup YYYY-MM-DD USD 25.00` or `lookup BATCH_ID`. After identifying a single transaction, run `python3 scripts/transactions.py attach TRANSACTION_ID NEW_HASH`. Append `--note` to read a short, de-identified note of up to 80 characters from standard input. Attaching evidence creates no new cash flow.
4. Run `python3 scripts/build.py` and refresh the page. Search for a batch or filter by source in **明细**. The page contains transaction details and evidence references, without the original images or raw text files.

Each object passed to `add` requires the following string fields. The optional `时区` and `时间戳` fields represent an IANA time zone and an offset-aware timestamp. Use `待确认` for uncertain entries.

```json
[
  {
    "日期": "2026-01-15",
    "商户": "Example Cafe",
    "金额": "4.50",
    "币种": "USD",
    "类型": "支出",
    "分类": "餐饮",
    "渠道": "Card",
    "状态": "已入账",
    "备注": ""
  }
]
```

## Daily review

For a non-payment screenshot sent directly outside the shortcut inbox, use `python3 scripts/transactions.py note-image SHA256 PATH` with the [same redacted note format](skills/folio-daily-review/references/receipts.md). The runner checks the reviewed file digest, leaves the original in place and recognizes future shares of the same bytes.

The [Folio daily review skill](skills/folio-daily-review/SKILL.md) covers transaction matching, non-payment updates, exchange rates, verification and a private daily summary. To use it locally, point a Codex task in this checkout to that file or install the entire skill folder in your Codex skills directory. Schedule the task separately for the desired time. Cloning this repository never schedules a job or shares an inbox.

A standalone note about a card, deadline or loyalty account may be filed without a transaction. After confirming the relevant local update, run `python3 scripts/transactions.py note HASH1 [HASH2 ...]` with a JSON object on standard input, such as `{"分类":"积分","摘要":"已更新有效期"}`. This archives the source digests in `日常记账/财务事项/` and shares the same deduplication checks as payments. Leave incomplete hints in the inbox for a later match.

The task reports changes, totals by currency, pending decisions and verification results. Local copies belong in `日常记账/每日总结/` inside the private data folder. A quiet day still receives a short report.

## AI insights

Start a routine review with `python3 scripts/insights.py --daily`. A current fingerprint produces a short status. On a change, the comparison uses the same elapsed days in each of the previous twelve months. Missing months and unpriced periods suppress the average. For brief deduplication, `python3 scripts/briefing.py context` returns the date, time zone, recent titles and unreadable dates.

Run `python3 scripts/insights.py` to generate a summary of posted file records with identifying fields removed. The summary still contains financial figures. A separately configured Codex task can use it to write suggestions when the data changes.

Pass the current `fingerprint` and two or three `items` to `python3 scripts/insights.py save` as JSON on standard input. Each item needs a `title`, a `body` with numerical evidence, and a `filter` that resolves to posted transactions. Use a short `metric` to highlight an amount or count and an `action` to label the link to the underlying records. Set `filter.status` to `已入账`, specify `filter.year`, and narrow the evidence with `month`, `months`, or `days`. Specify either `category` or `categories` for a more precise match.

Rebuild the page after validation. Finance suggestions appear at the top of the finance overview when available. Marking a suggestion as reviewed stores that choice in the current browser and leaves the ledger untouched. Scheduling and account configuration are managed outside the repository.

## Development and release checks

The build expands `@include` directives under `src/`, then injects literal data. Use `python3 scripts/build.py --page-only` for interface changes. It atomically replaces the generated page and leaves saved reports alone. Use `npm run build` after a data import to refresh the reports as well.

| Location | Responsibility |
| --- | --- |
| `src/index.html`, `src/main.js` | Page structure, navigation, and initialization |
| `catalog/us-debit.json` | Public US debit products with review dates and official sources. A local definition with the same ID takes precedence. |
| `src/features/` | UI modules for today, finance, mail, applications, the journal bridge, equipment and reminders |
| `src/lib/`, `src/styles/` | Time zones, exchange rates, preferences, motion, themes, and layout |
| `scripts/build.py`, `scripts/folio/` | Static build, data selection, classification, reconciliation, and report calculations |
| `shortcuts/`, `skills/` | Portable Apple workflows, generator and daily review instructions |
| `tests/` | Python, Node and optional browser checks |

Run `npm test` for the demo build, Python and Node tests, and script checks. Run `npm run check:release` before pushing. It checks the Git index against a source allowlist, scans for sensitive data, pins the reviewed shortcuts by SHA-256 and verifies an isolated checkout. Review the staged diff separately. Keep personal data, generated pages, receipts, reports and private media out of Git.

For an optional browser check, start the demo, then run these commands from the repository root in another terminal with Playwright CLI available.

```sh
playwright-cli open http://127.0.0.1:4821/
playwright-cli run-code "$(cat tests/browser-smoke.js)"
playwright-cli close
```

The scenario requires the demo flag and a loopback address. It opens a fresh browser context, blocks off-origin requests and checks search, reminders, filters, theme changes and responsive navigation.
