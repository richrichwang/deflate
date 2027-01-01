# Development plan, written 2026-12-30

Real development days. **No funding plan was made and no outcome was scored when this file was written.**

Configuration `development-1` (ec4024d5c17225f2…), decided 2026-12-30. Candidate: Flexible, every demand-week pair once, leftovers spread (`exact+topup`). Baseline: Equal shares. Shown beside it: Flexible, demand-week scenarios, leftovers spread (`robust+topup`, the older random-draw version).
Clock: decided at 00:00 UTC, history ends 2 days before. 10 boards of 20 per date, 100 HNT per board, planning price $2.00, cost $1.25 a day. Model research-3, code 1a7c9e22e1228444…, tie rules 8acba082c0e541fe….
Panel: 2025-12-05 to 2026-10-04, 28,428 sites, 0 days without a usage source, sampling identity `a0aa486f609b3ad5`. Basis: revised-history replay.

| Decision | Lookback from | History ends | Scored | Lookback days verified | Sites with any report | All 14 days | Eligible | Share eligible | Boards | Usable past weeks (boards×weeks) | Day-21 follow-up |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-02-09 | 2025-12-14 | 2026-02-07 | 2026-02-09 to 2026-02-22 | 56 | 19,177 | 10,987 | 10,933 | 57.0% | 10 | 7×2, 1×3, 1×4, 1×7 | clean |
| 2026-02-23 | 2025-12-28 | 2026-02-21 | 2026-02-23 to 2026-03-08 | 56 | 19,166 | 11,812 | 11,762 | 61.4% | 10 | 7×2, 1×3, 1×4, 1×7 | clean |
| 2026-03-09 | 2026-01-11 | 2026-03-07 | 2026-03-09 to 2026-03-22 | 56 | 18,955 | 11,800 | 11,771 | 62.1% | 10 | 5×2, 1×3, 3×4, 1×5 | clean |
| 2026-03-23 | 2026-01-25 | 2026-03-21 | 2026-03-23 to 2026-04-05 | 56 | 18,834 | 11,794 | 11,760 | 62.4% | 10 | 4×2, 4×3, 2×5 | clean |
| 2026-04-06 | 2026-02-08 | 2026-04-04 | 2026-04-06 to 2026-04-19 | 56 | 18,767 | 11,667 | 11,636 | 62.0% | 10 | 4×2, 2×3, 1×4, 3×6 | clean |
| 2026-04-20 | 2026-02-22 | 2026-04-18 | 2026-04-20 to 2026-05-03 | 56 | 18,686 | 11,691 | 11,656 | 62.4% | 10 | 4×2, 4×3, 1×5, 1×7 | clean |
| 2026-05-04 | 2026-03-08 | 2026-05-02 | 2026-05-04 to 2026-05-17 | 56 | 18,589 | 11,838 | 11,806 | 63.5% | 10 | 3×2, 1×3, 1×4, 2×5, 2×6, 1×7 | clean |
| 2026-05-18 | 2026-03-22 | 2026-05-16 | 2026-05-18 to 2026-05-31 | 56 | 18,529 | 11,588 | 11,559 | 62.4% | 10 | 2×2, 1×3, 1×4, 4×5, 1×6, 1×7 | clean |
| 2026-06-01 | 2026-04-05 | 2026-05-30 | 2026-06-01 to 2026-06-14 | 56 | 18,411 | 11,703 | 11,673 | 63.4% | 10 | 5×2, 3×3, 1×4, 1×6 | clean |
| 2026-06-15 | 2026-04-19 | 2026-06-13 | 2026-06-15 to 2026-06-28 | 56 | 18,302 | 11,574 | 11,546 | 63.1% | 10 | 5×2, 4×3, 1×4 | clean |
| 2026-06-29 | 2026-05-03 | 2026-06-27 | 2026-06-29 to 2026-07-12 | 56 | 17,870 | 11,820 | 11,795 | 66.0% | 10 | 6×2, 1×3, 2×5, 1×7 | clean |
| 2026-07-13 | 2026-05-17 | 2026-07-11 | 2026-07-13 to 2026-07-26 | 56 | 17,386 | 11,510 | 11,487 | 66.1% | 10 | 6×2, 1×3, 2×4, 1×6 | clean |
| 2026-07-27 | 2026-05-31 | 2026-07-25 | 2026-07-27 to 2026-08-09 | 56 | 17,022 | 11,129 | 11,112 | 65.3% | 10 | 2×2, 2×3, 4×4, 2×5 | clean |
| 2026-08-10 | 2026-06-14 | 2026-08-08 | 2026-08-10 to 2026-08-23 | 56 | 16,763 | 11,142 | 11,134 | 66.4% | 10 | 2×2, 2×3, 1×4, 1×5, 3×6, 1×7 | clean |
| 2026-08-24 | 2026-06-28 | 2026-08-22 | 2026-08-24 to 2026-09-06 | 56 | 16,356 | 10,850 | 10,834 | 66.2% | 10 | 2×2, 3×3, 2×4, 2×5, 1×6 | runs into days already seen (September 7-13): flagged, not in the clean subset |

Over the 15 dates: 172,464 eligible site-dates of 272,813 with any report in the 14 days (63.2%). The boards sample 3,000 places, 1.74% of the eligible site-dates. One hotspot can be counted on several dates.
Boards by usable past weeks: 64×2, 31×3, 19×4, 17×5, 12×6, 7×7 (150 of 150 boards). A board with k usable weeks plans over k×k week pairs.
Day-21 figures are read on the dates whose follow-ups share no day and touch no day already seen: 2026-02-09, 2026-03-09, 2026-04-06, 2026-05-04, 2026-06-01, 2026-06-29, 2026-07-27.

