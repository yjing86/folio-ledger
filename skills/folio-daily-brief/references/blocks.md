# Optional briefing layout

Use an ordered `blocks` array with up to six distinct points. Choose formats to fit the evidence. Never repeat an item just to fill space.

- Reuse area, title, body (up to 200 characters), source and the optional paired action and href. Omit evidence on blocks. Verify claims independently.
- Set `type` to `timeline` for chronological events with local times, `compare` for options on equal terms, `trend` for comparable observations in one unit, `checklist` for dependent steps or `note` for a short explanation.
- For `note` omit rows and unit. Otherwise add 1–12 ordered rows containing only label (up to 26 characters) and value. A trend uses finite JSON numbers with an optional block unit up to six characters. Other values use text up to 48 characters including relevant units. Never impute missing observations as zero. Health rows contain administrative counts and dates only.
- Optional `order` includes finance, health and assets once each. The app places career separately. Prioritize the most useful snapshot for this edition only.
