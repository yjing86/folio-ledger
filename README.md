# Folio Ledger

Folio Ledger is a local-first personal finance dashboard with a Simplified Chinese interface. Track transactions in their original currencies, reconcile annual reports, review bank rewards, and manage cards, applications, points, fees, and payment reminders.

A Python build script combines your data with HTML, CSS, and vanilla JavaScript. Open the resulting page directly in a browser. No application server, database, or account is required.

## Quick start

Use Python 3.10 or later with an IANA time zone database. From the repository root, run the following command.

```sh
python3 scripts/build.py --demo
```

Open `demo.html`. On the first build, Folio creates fictional transactions, cards, and accounts in `data/demo/`. Later builds reuse the same dataset. The demo has separate browser storage and cannot read the private receipt inbox.

To explore the reports, open **银行奖励** (Bank rewards), select a bank, and open a payment. Then find the same payment under **统计 → 历年汇总** (Reports → Annual summary). The reward is already part of the year's income.

You can also run `npm run demo`. There are no third-party packages to install. The dashboard works offline with saved data. Refreshing exchange rates requires a connection.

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

### Browser edits and backups

The browser applies edits on top of the built data. Changes to transactions, amounts, exchange rates, and annual investment settlements stay in that browser. Python reports and AI summaries read the files on disk, so their figures can differ from the interactive dashboard.

Before changing browsers, moving the page, or clearing site data, open **明细 → 备份与恢复** (Transactions → Backup and restore) and download your changes. The backup includes ledger edits, annual settlements, and cached quotes. It excludes the original data files, reminder and insight checkmarks, loyalty updates, and card application progress. Back up the data directory separately. Demo and personal backups cannot be restored into each other.

## How the totals work

The dashboard, ledger, and annual reports use the same calculation.

**Net cash flow = ordinary income − net spending + net investment income**

Refunds reduce spending. Cumulative cash flow is the sum of recorded activity. It does not measure the current balance of a bank account.

### Category groups

The overview groups spending into ten broad categories and ordinary income into five. In **明细** (Transactions), choose a group to reveal its subcategories. For example, **旅行** includes flights, hotels, travel documents, and other travel costs. Search accepts both levels. CSV exports include the group, current category, and original category.

Grouping changes the presentation without altering the imported records. Tuition and housing deposits retain their own treatment in spending estimates. Investment settlements and historical adjustments remain separate. Custom categories keep their original labels under the relevant group.

### Bank rewards and cashback

**银行奖励** groups posted payments by bank. Select a year and a reporting currency to see net receipts, each bank's share, and the underlying transactions.

- **Converted totals.** Choose CNY, USD, or HKD to convert each payment from its original currency using the rate for its posting date. Missing quotes are flagged. Those payments remain visible in the original currency and are excluded from converted totals and shares.
- **Original currency.** Choose a filter such as `仅 USD` (USD only) to restrict the view to payments received in that currency. The `原币到账` breakdown also links to the relevant transactions.
- **Eligibility.** Posted income categorized as `银行奖励` is included. A `返现奖励` (cashback) entry also qualifies if it has a linked bank receipt or Folio can identify the bank from the merchant. Ordinary merchant cashback stays outside the bank reward subtotal.
- **Income and withholding.** Net receipts count once as ordinary income. The annual table shows `含银行奖励` (including bank rewards) under `普通收入` (ordinary income). Select the subtotal to inspect the exact transactions. Withholding is shown for reference from the receipt and is never deducted a second time.

Each receipt's `关联流水` must identify a different retained income record in `日常记账/历史流水.json`. At build time, Folio applies the receipt's `到账日期` (posting date), `币种` (currency), and `确认到账` (net amount received) to that record. Editing a payment in the browser updates the reward and income views together. The original gross amount and withholding terms remain on the receipt.

### Historical reconciliation and investment settlements

Open **统计 → 历史对账与补充项** to compare imported transactions with the original annual statements. Folio records differences as read-only, year-level adjustments. These adjustments have no invented transaction day and do not affect monthly totals, spending categories, or median purchase size. Later edits and additional transactions change the working totals without rewriting the original export.

For years from 2026 onward, use **统计 → 年度投资结算** to enter the full year's net investment result in CNY. Use a negative amount for a loss or zero for a flat year. Until settlement, only posted investment transactions count. After settlement, Folio adds the difference between the entered result and the recorded net amount. It recalculates that difference when transactions or rates change. You can revise or undo the settlement without deleting the underlying transactions.

### Transaction dates and exchange rates

Folio preserves the calendar date where the transaction occurred. Imports with an explicit UTC offset can be converted into the specified IANA time zone. A receipt's file timestamp or inbox folder date does not set the transaction date. Account checks, points reminders, and application months follow the relevant regional calendar.

A manually entered settlement rate takes priority. For the current ledger day, the browser requests [Coinbase reference rates](https://docs.cdp.coinbase.com/coinbase-app/track-apis/exchange-rates) on opening and every five minutes while the page is visible. The displayed timestamp records when Folio retrieved the quote. Today's converted totals can change as quotes update.

For earlier dates, Folio uses saved quotes and [Frankfurter daily rates](https://frankfurter.dev/v1/) from January 2026 onward. If a daily quote is unavailable, it looks back up to seven days. Each converted amount is rounded to two decimal places before aggregation. The browser and file cache may have fetched quotes at different times. Rate requests use fixed public URLs and contain no transaction details.

```sh
python3 scripts/transactions.py rates   # Refresh the file cache
python3 scripts/transactions.py sync    # Refresh rates and rebuild the page
```

Use `单笔修正` in `设置.json` for exceptions keyed by transaction ID. Set `重复于` to the ID of the record to keep when excluding a duplicate. For confirmed future income, set `到期入账` to `true` to include it when its transaction date arrives. Other planned entries require confirmation when due.

## Import screenshots and notes from iCloud

The optional macOS workflow uses an iPhone Shortcut to save files and a local task to interpret them. The CLI accepts structured transactions and keeps the original evidence in iCloud.

By default, the inbox is **iCloud Drive → 快捷指令 → 记账待导入**. If the repository is directly under `~/Desktop/Finance/`, Folio checks the sibling `记账待导入/` directory first, then the Shortcuts inbox. With Desktop syncing enabled, the former is accessible from **iCloud Drive → 桌面 → Finance**. Files are deduplicated by content across both locations.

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

## AI insights

Run `python3 scripts/insights.py` to generate a summary of posted file records with identifying fields removed. The summary still contains financial figures. A separately configured Codex task can use it to write suggestions when the data changes.

Pass the current `fingerprint` and two or three `items` to `python3 scripts/insights.py save` as JSON on standard input. Each item needs a `title`, a `body` with numerical evidence, and a `filter` that resolves to posted transactions. Use a short `metric` to highlight an amount or count and an `action` to label the link to the underlying records. Set `filter.status` to `已入账`, specify `filter.year`, and narrow the evidence with `month`, `months`, or `days`. Specify either `category` or `categories` for a more precise match.

Rebuild the page after validation. Suggestions appear at the top of the dashboard when available. Marking a suggestion as reviewed stores that choice in the current browser and leaves the ledger untouched. Scheduling and account configuration are managed outside the repository.

## Development and release checks

The build expands `@include` directives under `src/`, then injects data. Edit the source files and rebuild to see changes.

| Location | Responsibility |
| --- | --- |
| `src/index.html`, `src/main.js` | Page structure, navigation, and initialization |
| `src/features/` | Dashboard, transaction editor, reports, rewards, wallet, card planner, loyalty accounts, and reminders |
| `src/lib/`, `src/styles/` | Time zones, exchange rates, preferences, motion, themes, and layout |
| `scripts/build.py`, `scripts/folio/` | Static build, data selection, classification, reconciliation, and report calculations |
| `tests/` | Ledger, bank reward, receipt import, insight, and annual settlement tests |

With Node.js 18 or later, run `npm test` to build and verify the demo and run the JavaScript tests. Use `python3 scripts/check_release.py` to check the Git index against the source allowlist and rebuild the demo from staged files in a temporary directory. Review the staged diff before pushing. Never force-add personal data, generated pages, or media.
