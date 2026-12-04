# Past rounds

Rounds a member played before (or outside) the app, shown on the Rounds page (Clubhouse, tap the handicap under your name).
In V2 they live in `press.past_rounds` (with the index going into each round in `press.handicap_history`), loaded by the
`V2 import rounds` job (`v2/scripts/ghin-import.mjs` and `v2/db/ops/import-ghin.sql`). Each round is saved as an adjusted
total from the handicap service, with its GHIN id, so it is never loaded twice.

## The CSV format

One row per round. Lists are space separated, one entry per hole of the side played, in hole order
(`front` = holes 1-9, `back` = 10-18, `all` = 1-18); `-` means not recorded (or, in `scores`, not played). Leave a list empty when nothing was recorded.

| column | meaning |
| --- | --- |
| `played_on` | date, `YYYY-MM-DD` |
| `course`, `tees` | as text (the course does not need to be in the app's library) |
| `side` | `front`, `back` or `all` |
| `holes`, `holes_played` | 9 or 18, and how many were actually played |
| `gross` | adjusted gross score |
| `course_rating`, `slope`, `differential`, `index_before` | as posted; `index_before` is the index going into the round |
| `pars`, `stroke_index`, `scores`, `putts` | numbers per hole |
| `fairways`, `greens` | `Y`, `N` or `-` per hole |
| `source`, `source_ref` | `ghin`, `manual` or `scan`, and the outside id (one round is never loaded twice) |

`paul-ghin.csv`: Paul's 37 GHIN scores, April to November 2026, converted from his GHIN export. GHIN's hole-by-hole scores are adjusted
(net double bogey); greens count only on holes where putts were recorded, because GHIN marks untracked greens as missed.
