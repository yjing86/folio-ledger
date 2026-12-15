# Orbit

Orbit is a local-first personal workspace with a Simplified Chinese interface. **Today** brings together upcoming decisions, meal context and the records behind each recommendation. A separate daily review can arrange a different page each morning.

Open the ledger, cards, rewards, equipment, applications or reminders from the sidebar. Press **⌘ K** or **Ctrl K** to search and jump to a task.

## Try it locally

Use Node.js 20.11+ and Python 3.10+ with an IANA time zone database. No package installation is required.

```sh
npm run preview
```

Open the [demo](http://127.0.0.1:4821/) with fictional data. Personal use requires a separate private data directory. The optional health service and personal integrations stay outside this repository.

## Guide

- [Set up a private workspace](docs/guide.md#web-assistant) · [Ledger and backups](docs/guide.md#set-up-a-personal-ledger)
- [Daily briefing](skills/folio-daily-brief/SKILL.md) · [Finance review](skills/folio-daily-review/SKILL.md) · [iPhone shortcuts](shortcuts/README.md)
- [How totals work](docs/guide.md#how-the-totals-work) · [Development and tests](docs/guide.md#development-and-release-checks)

**Keep the server on loopback.** Generated pages contain your records. Exclude them, private media and backups from Git and public hosting.
