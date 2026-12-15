# Orbit shortcuts

Use these two signed Apple Shortcuts to collect financial information for the [Folio inbox](../README.md). The files contain a portable destination template. Pick your own iCloud folder during setup.

| Download | Run directly | Run from the share sheet |
| --- | --- | --- |
| [Folio Capture](Folio%20Capture.shortcut) | Capture the current screen | Save one or more images in the order shared |
| [Folio Note](Folio%20Note.shortcut) | Type or dictate a note | Save selected text |

## Optional morning handoff

Build `python3 shortcuts/morning.py --build Morning.shortcut` on a Mac. Sign a copy with Apple's `shortcuts sign` and compare the actions with `python3 shortcuts/morning.py --verify /path/to/signed/Morning.shortcut`. Signing sends the generic shortcut to Apple for verification.

Run it unlocked the first time. It writes only the city, region, country, zone and time to `iCloud Drive/Shortcuts/OrbitMorning/City.txt`. An optional local brief producer can write `Brief.txt` alongside it with four lines containing `ORBIT_SPEECH_1 YYYY-MM-DD`, city aliases separated by `|`, one short Chinese greeting starting with `早安`, and `END`. The shortcut reads a matching greeting aloud. Keep private details out of spoken text. Test with the phone's actual permissions before relying on hands-free use.

## Set up on iPhone

1. Download each raw `.shortcut` file from GitHub. Open it in Shortcuts and review the actions before adding it. The text prompt and inbox folder name are in Chinese.
2. In both shortcuts, inspect the **Save File** action and select the same parent folder. Use **iCloud Drive → Shortcuts** for the standard inbox. For a repository directly inside a synced Desktop folder named `Orbit`, you can instead choose **iCloud Drive → Desktop → Orbit**. Keep the subpath starting with `/记账待导入/` intact. Selecting the inbox itself as the parent would duplicate that directory.
3. On supported iPhones, assign **Folio Capture** to **Settings → Action Button → Shortcut**. Hold the button while the intended screen is visible. For an existing screenshot, use the share sheet in Photos.
4. Run **Folio Note** to add details such as a missing tip, the currency, or which images show the same purchase. A note can also describe a separate financial item, such as a points expiration date. A note alone does not post a transaction.
5. Test with a harmless image and a short note. After iCloud sync, run `python3 scripts/transactions.py inbox` from the repository root with a personal ledger configured. Check that both files appear. The daily review must be configured separately.

## How the inbox works

Files are grouped into `记账待导入/YYYY-MM-DD/`. One share uses one timestamp, a six-digit random batch number, and an index for each item. Images are converted to PNG with metadata preservation disabled. Text starts with a `Folio ·` header and a timestamp including the UTC offset. These timestamps describe submission time. Use the actual transaction date for accounting.

The shortcuts write to the selected folder. iCloud sync and the review task can make those files available on other devices or to the configured assistant. Crop out personal details and keep account numbers, verification codes, and credentials out of screenshots and notes. Keep all inbox files outside version control.

## Inspect or rebuild

Run the following commands from the repository root. The first verifies each archive against its embedded public key and compares the workflow actions with the generator. It requires macOS with `aea`, `aa`, and OpenSSL. Apple Shortcuts handles certificate trust at import.

```sh
python3 shortcuts/build.py --verify
python3 shortcuts/build.py
```

The second command writes unsigned workflows to `shortcuts/build/`. To import a modified version, sign it on a Mac. These example commands create new files inside the build folder.

```sh
mkdir -p shortcuts/build/signed
for name in "Folio Capture" "Folio Note"; do
  shortcuts sign --mode anyone \
    --input "shortcuts/build/$name.shortcut" \
    --output "shortcuts/build/signed/$name.shortcut"
done
```

Keep the original signed downloads and any private folder selections separate. Rebuilding generates fresh action IDs. If publishing a revised workflow, review the signed payload and update the release check's pinned hash.
