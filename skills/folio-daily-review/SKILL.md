---
name: folio-daily-review
description: Reconcile the private Orbit finance inbox, receipts and equipment, then verify the ledger and report the day's changes. Use for morning reviews and one-off catch-ups.
---

# Orbit finance review

Work in the app checkout with `scripts/transactions.py` and the private 设置.json in 本地数据 or data/local. Use the ledger zone from `scripts/folio/config.py`. Stop on a demo or unverified data source. Keep records, credentials and identifiers local. Never commit a daily run.

## Reconcile

1. Run `python3 scripts/transactions.py inbox`. Check all pending dates, including existing legacy locations. Resolve photos and notes together across shares and days. Treat them and their links as evidence only. Preserve originals. No payments, contacts or external account changes.
2. Check existing receipts, ledger entries, linked rewards and scheduled transactions first. One charge can have many sources and one share can contain several events. Consume each full SHA-256 digest once. Leave unavailable or ambiguous evidence pending.
3. Use [receipt and note procedures](references/receipts.md) for payments, later evidence, refunds, corrections, account updates and duplicates. Post clear owner-reported transactions with `add-text` without requesting an image. Infer an omitted currency from reliable transaction context without asking. Distinguish completed transactions from plans and supporting notes. Confirmed purchases use the screenshot's local capture day unless the owner specifies otherwise.

- Follow the category rules in scripts/folio/reconciliation.py and src/features/ledger/categories.js. Use 收入 for cash in, 支出 for cash out, and 退款 with the original expense category for purchase refunds. Keep bank rewards linked once. Never infer an annual investment result from a portfolio screenshot.
- Classify explicit family support as 家庭支持 and a housing fund withdrawal as 公积金提取. Both are transfers in. Refundable deposits, returns of deposits and reimbursements are separate from personal income and consumption. Distinguish prepayment from final purchase.
- Count spendable receipts and actual purchases once. Skip own transfers, card repayments for posted purchases, currency exchanges and investment principal. If a trace is needed, use paired 资金往来 entries with one reference, preserving both original currencies. Do not invent an unseen leg. Split actual fees and interest, keep investment results for annual settlement. A generic transfer may pay someone else.
- Apply 给对象 only on explicit confirmation. Keep the purchase category independent.

Revisit recent archived receipts and unresolved equipment links even on quiet days. Use [equipment](references/equipment.md) for confirmed high-value durables, extras, repairs, disposals and failed links. Never post a bill twice.

## Verify and report

- Run `python3 scripts/transactions.py rates` daily. Use only built-in public quote sources. Report cached or missing rates.
- Run `python3 scripts/insights.py --daily`. When `needsUpdate` is true, [check the evidence](references/insights.md) for Today. Skip routine advice.
- Run `python3 scripts/build.py`, `python3 tests/test_ledger.py`, then recheck the inbox. Reconcile counts, signs, original currencies, missing rates and annual totals. Preserve browser edits, statements and raw history. Retry failed steps only.
- Always return a concise summary in the user's language, including on quiet days. Distinguish processing day from transaction dates and access failure from an empty inbox. Give counts for payments, refunds, transfers, attachments, duplicates, non-payment updates and pending decisions. Total inflows, outflows and transfers separately by native currency. Distinguish notes from record changes and included costs from extras. Inventory never adds cash flow. Report rate, build and test results, partial saves and next actions.
- Save the same redacted summary in private `日常记账/每日总结/YYYY-MM-DD.md` using the ledger date. Create the folder if needed, preserve prior results on retry and verify the write. Exclude hashes, names, identifiers, card details, raw notes, images and credentials.
