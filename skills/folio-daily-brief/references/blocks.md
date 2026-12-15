# Compose Today's layout

Decide what matters now and what the user can do. Lead with a cross-source `summary` only if useful, otherwise the first active decision leads. A calm day can have no lead. Choose the form and order afresh. The client handles typography, responsive layout and navigation. Supply data only.

- `sections` is an array of up to six groups. Each has a short Chinese `title` (≤22) and one to three unique `cards`, such as `["block:0","meals"]`. Only a two-card group can set `wide` to one of its IDs. Include each zero-based `item:N` once even when it leads. Reference selected `block:N` once. A lead never renders twice. Avoid a heading that only fits an expiring card.
- Keep `meals` live. Include `finance` or `career` when the data affects a decision. Attach optional `notes` by selected live panel ID, each with a Chinese `body` (≤78) and `source` (≤28). Use dated context that will still make sense if the totals refresh. Do not infer a full day's diet from partial records. For meal planning, set the note's optional `beforeMeal` to `早餐`, `午餐` or `晚餐` plus an `expires.meals` clock cutoff. It disappears when the corresponding confirmed meal arrives, coverage becomes uncertain, or time runs out. Prefer dated facts from earlier days over claims about a still-changing total.
- For `meals` and `wellbeing`, an optional short Chinese `title` (≤22) puts the proposed action above live figures. Keep counts, measurements and targets out of the title.
- Use a `wellbeing` card with `notes.wellbeing` only if the day calls for a practical lifestyle decision. Offer two optional alternatives in `options` with a short Chinese `label` (≤8) and `body` (≤55) when context changes the action. Use qualitative language only. The local panel needs recent, consistent measurements and hides itself otherwise. Never store readings, medical details or targets in the brief. Set an expiry when appropriate.
- `moments` may hold up to three verified upcoming instants with `at` and `label` (≤14), in strict time order. Map `expires` to cutoffs by ID (`summary`, `item:N`, `block:N` or a live note's key). Times must include date, minute and offset, e.g. `2026-04-02T17:30+08:00`. Expiration retires the advice, never the live panel or history. When a deadline lapses, keep any separate verification task pending.
- Use a chart when a comparison changes what to do, a timeline for a sequence and checkboxes only for steps the reader can complete. No quotas. If nothing needs a custom layout, omit `sections` to keep the live overview.


Use an ordered `blocks` array with up to six distinct points. Choose formats to fit the evidence. Never repeat an item just to fill space.

- Reuse area, title, body (up to 200 characters), source and the optional paired action and href. Omit evidence on blocks. Verify claims independently.
- Set `type` to `timeline` for chronological events with local times, `compare` for options on equal terms, `trend` for comparable observations in one unit, `checklist` for dependent steps or `note` for a short explanation.
- For `note` omit rows and unit. Otherwise add 1–12 ordered rows containing only label (up to 26 characters) and value. A trend uses finite JSON numbers with an optional block unit up to six characters. Other values use text up to 48 characters including relevant units. Never impute missing observations as zero. Health rows contain administrative counts and dates only.
- Retain legacy `order` only when editing an existing edition.
