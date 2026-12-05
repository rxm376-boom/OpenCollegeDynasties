# Save size

A dynasty save is one JSON world. It is largest in the offseason, when the finished season's box
scores, the open transfer portal and the next recruiting class all exist at once. The long-run
scripts (`management-balance`, `dynasty-long-run`, `history-career`) hold a world under 50 MB of
JSON: browser storage takes that easily, and account saves are packed and compressed well below it. Three things keep
it down without changing any simulated result:

- **Settled box scores.** When the season settles, careers and record books already hold every
  player line. Box scores of games between computer-run schools then keep only team totals
  (`summarized: true`), and the season's player lines are kept once in `statistics.season`, in the
  same order, so leaders, the draft and record pages read exactly what they read before. Games of
  human schools keep their full box scores; their play logs stay only for postseason games.
- **Closed markets.** When signing day ends (the `review` phase), the portal keeps only signings
  and the entries of players still on a roster. Remaining portal and recruit entries keep only offers
  from human schools and the signing school, which is all that class rankings, budgets and signing
  reports read. Online leagues trim after every member's signing report is written.
- **Worker upload.** The Worker decodes the save while inflating it, so it never holds the gzip
  output and the text at the same time.

Measured with seed `measure-1`, Coral Gables, delegated, play-by-play engine:

| Year 3 offseason | Before | After |
| --- | --- | --- |
| Largest save (transfer window) | 27.2 MB | 22.4 MB |
| Signing-day review save | 28.7 MB | 20.8 MB |

After three seasons the world at the start of 2029 matched the earlier code exactly (ignoring the
random dynasty id and creation time). An eight-season run peaked at 26.7 MB in the 2033 transfer
window before the play-log trim, and grows by roughly 0.2 MB a season until history stops keeping
full schedules after ten seasons. The remaining bulk is live data: the open portal (about 5 MB, each
entry carries a copy of the player), rosters, the recruiting class, alumni (capped at ten years),
careers and record books.

## Speed and uploads (October 2026)

- **Steps in the worker change the world in place.** `act(world, action, owned)` used to copy the
  whole world (JSON round trip, about 0.4–0.8 s at 15–20 MB) before every action. The Web Worker
  already receives its own copy with each message, so it now passes `owned = true` and skips that
  copy, except at signing deadlines, whose report compares the world before and after. Same-seed
  results are identical (checked over 70 steps, a full season and offseason; only timestamps
  differ). Regular-season weeks run about 15–25% faster; offseason stages are dominated by
  recruiting and change little.
- **Geography is cached across steps.** A prospect's distance and geographic fit depend only on
  the hometown and preferences, so `geographicFit` keys its cache on those instead of the
  recruit object, which was rebuilt every step.
- **Cloud backup uploads settle.** Every change still saves on the device at once. The cloud copy
  uploads right after a sim step and otherwise eight seconds after the last change, so a burst of
  offers is one upload instead of one per click (`persist` in `components/dynasty/app.tsx`).
- **Budget for new data.** At the 2027 transfer window (seed `measure-1`) the world is about
  23 MB: statistics 6.3 MB (careers 2.5, record books 2.2, box scores 1.1), the open portal
  5.8 MB, rosters 3.6 MB, the recruiting class 3.0 MB and alumni 2.2 MB. Each school's ledger is
  0.22 MB in total across all schools. A few numbers per school per season (fan history, tree
  picks) add well under 0.1 MB a decade, so they fit easily; per-player additions are what grow
  saves (11,730 players plus about 6,000 recruits and portal entries).

## Speed and size, full worlds (October 29, 2026)

Measured with seed `perf-1`, Coral Gables, delegated, Node 22 on a 4-core cloud machine, two runs side
by side. "Full world" is FBS + FCS football with basketball.

| Season | FBS-only before | FBS-only after | Full world before | Full world after |
| --- | --- | --- | --- | --- |
| 2026 | 75 s, 17.6 MB | 56 s, 17.4 MB | 197 s, 38.1 MB | 117 s, 36.2 MB |
| 2027 | 95 s, 21.8 MB | 69 s, 21.8 MB | 348 s, 46.7 MB | 185 s, 45.2 MB |
| 2028 | 113 s, 24.8 MB | 75 s, 24.8 MB | 335 s, 51.2 MB | 223 s, 50.1 MB |
| 2029 | 119 s, 26.6 MB | 85 s, 26.6 MB | 361 s, 53.3 MB | 200 s, 52.1 MB |

Sizes are the largest save of the season as JSON. Same-seed worlds match the old code step by
step (two FBS seasons, one full-world season), apart from the unsigned portal entries that review
now drops.

- **CPU offers** scan each position's open prospects once per pass and score fewer prospects: a
  second, geography-aware ceiling skips prospects that cannot reach the cut.
- **Signings** memoize each school's commitments and returning roster (a signing forgets the
  school) and look players up by id. Delegated offers run in a memo scope.
- **TV projections** index games by school and total each time slot once. Payout previews in
  the conference membership window were 11% of a full-world season.
- **Schedules** check past meetings in a matrix (a full world's dynasty creation was 33 s).
- **Checkpoints** reuse the bytes packed for the last cloud upload.

A full world's largest save is the open transfer window (about 9,400 portal entries, each with
a copy of its player).

## Packed saves and unread cloud storage (October 29, 2026)

Cloud backups and checkpoints use a packed form (`lib/dynasty/save-format.ts`): each portal
entry's player is written as the fields that differ from its roster record, and long lists and
maps of records are written as columns. `loadWorld` rebuilds the world exactly, key order
included. The game keeps the full world in memory and
on the device, so simulation is untouched.

| Full world, largest save | JSON | Packed | Packed, gzipped (uploaded) |
| --- | --- | --- | --- |
| 2026 | 36.2 MB | 25.1 MB | 4.8 MB |
| 2027 | 45.2 MB | 31.7 MB | 6.0 MB |
| 2028 | 50.1 MB | 35.7 MB | 6.7 MB |
| 2029 | 52.1 MB | 37.7 MB | 7.0 MB |

The account server never parses packed uploads: it reads from the gzip footer that they inflate within 160 MB
and reads id, name, school and year from the `X-Dynasty-Meta` header. Parsing a full world needed
more than a Worker's 128 MB. Every client validates a world when it loads one, shared links
included. Uploads must be packed.
Online league worlds travel in the same packed format: the member's device that plays a turn
writes `compactWorld` before gzipping, and every reader expands it. The league server stores the
gzip bytes as one R2 object per turn without reading them, under its 48 MB cap; a full world's biggest league
snapshot is about 9.3 MB.
