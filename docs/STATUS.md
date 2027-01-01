# Status

December 31, 2026. One page: what works, what is provisional, what has not been done. The checks behind each line are in [VERIFICATION.md](VERIFICATION.md).

## Works, and is tested

| Part | Where | State |
|---|---|---|
| First minute | `/#start` | One choice, fourteen matched dates on a signed scale, $2 against recorded daily prices, then the same planner sized for the last known price (the sizing follow-up, with its cost and limits beside it), day 21 on the seven clean windows, one site's ledger. Before a choice: the steps ahead and each site's traffic, no empty chart. Stores nothing; state is in the link. |
| Challenge | `/#draft` | Six September 2026 teaching boards, forecast then funding. Old links, old saves and first attempts keep working. The held-out week stays hidden until a board is locked. |
| Funding lab | `/#lab` | 100 whole HNT across 20 sites; equal shares, your plan, the forecast plan and the perfect-information reference side by side; grants frozen when the replay price changes; re-planning is a separate, named step; infeasible requests are explained. The forecast plan can be sized for the $2 planning price or for the last known price; only that plan moves, and a missing price gives a reason, never another price. Its saves are separate from the Challenge. |
| Findings | `/findings.html` | 304-day network timeline, the matched comparison, payments, the week after funding, reporting gaps. Every visible figure is a field of `dist/evidence.json`; a stale figure fails the build. CSV and JSON downloads. A one-line contents bar stays with the reader and marks the current section. |
| Regions | `/#geo` | The geography view, the privacy gate and the presence-aware planner, on an **invented example region**. Cells with no figure are two closing rows of the table, not a row each. |
| One cash ledger | `dist/engine.js` `step` | The only daily cash step. Fixed price, daily prices and the week after funding all use it. |
| One comparison path | `research/compare.js` | Decisions made once, both grant vectors committed privately before any score, both price paths replayed against the commitment. |
| Clock and eligibility | `research/walkforward.js` `clock` | 00:00 UTC cutoff, 57 elapsed days, 56 verified days, reports on t−15 to t−2 with positive bytes. Future rows and late corrections cannot move a decision. |
| Custody and recovery | `pipeline/decode.py`, `research/evaluate.js`, `research/confirm.js` | Decoder, authorization-to-export handoff, receipt recomputed from verified files, exclusive run record, result saved before the completion mark, retry by dated link. Proven on invented sealed files only. |
| Full-chain rehearsal | `node research/rehearsal.js` | Released, withheld, interrupted after release, interrupted before any outcome. Invented files, temporary copies, real approvals left empty. |

## How it measures up

`docs/BENCHMARK.md` compares the build with the brief line by line, design included. The largest gaps: geography has only invented data (29 real days of heartbeats have been read; the first join has placed real sites, as counts only; the second has not run and the Regions screen is still the invented example), and no one outside the project has used the app. Start and the Funding lab now tell the sizing result; what is open there is research (no day-21 measurement, an assumed price timing).

## Provisional

- **The planner is not a recommendation.** Sized at $2 it leads at $2 and trails at recorded prices and through day 21. Sized at the last known price it leads at recorded prices on 14 of 14 dates, in one exploratory run on dates already studied. Equal shares stays the default.
- **Draft protocol 2.1 is not approved.** Protocol 1.0 is the frozen original. No approval exists.
- **The daily price** is the median over a day's payment records, a retrospective convention.
- **Closures are modeled.** A missing report is not a closure; the cash model's costs, reserve and fee are assumptions.
- **Geography uses invented data.** The real heartbeat table's metadata was read once, on December 31, 2026: column names, types, the partition rule and the snapshot list, and no rows. Its position is `lat` and `lon`, not the cell index the reader was written for, and trust is a number, not a label. The reader now has a latitude and longitude grid for the position and a numeric rule for trust, both tested on invented rows only. Richard approved the grid (0.1° cells, half-degree blocks), the trust rule (0.25 or more) and one day of data. On December 31, 2026 the heartbeats of September 7 were read and checked as counts: 1.35 million rows, 14,234 sites, every position valid. One stop rule was met: only 80.9% of that day's usage sites have a heartbeat. The reason, from Helium's code and documentation: the missing sites have a different kind of key and are very probably data-only hotspots, which are not expected to send heartbeats (an inference, not proven). Richard then approved a changed stop rule and the 28 earlier days. All 28 were fetched and checked: 38.3 million rows, every position valid, no stop rule met, and not one data-only-style site with a heartbeat on any day. Richard signed the three checks, and the grouping join ran once: 72% of eligible sites can be placed. The rest are almost all sites with the other kind of key, which never send heartbeats. What was found and what is still unverified: `research/GEOGRAPHY.md`.
- **The price-sizing experiment** (`research/SIZING-DESIGN.md`) was authorized by Richard and run once on the development records on December 31, 2026 (`research/reports/2026-12-31-sizing-1.md`, deviation D11). Last-price plan minus equal shares: +10,965.32 GB at recorded prices, 14 of 14 dates. It assumes the price of day t-2 was known at the decision, which is unverified. It funds 8.6 of 20 sites on an average board and spends more. Its day-21 behaviour was not measured.

## Not done, and why

| Not done | Why |
|---|---|
| The reserved evaluation, October 5 to December 20, 2026 | Not authorized. The block was not opened, listed, checksummed or decoded in this work. |
| Day-21 follow-up for the last-price plan | Not part of the sizing design. Running it would be a new, separately designed experiment. |
| Checking when daily prices were published | Needs a source outside this repository. Until then the sizing result rests on a revised-history assumption. |
| Real geography: the bounded pilot | Step 1, the metadata probe, ran on December 31, 2026. Step 2 ran on December 31, 2026 on the one day September 7 (13.3 MB, 1,351,747 rows; `research/GEOGRAPHY.md` section 10). It met a stop rule: 80.9% of usage sites have a heartbeat, under the 90% line. Sites with RSA keys match at 97.3%; the 2,039 sites with ed25519 keys (20% of traffic) have no heartbeat at all, and are very probably data-only hotspots (section 11). Step 3's 28 days (August 10 to September 6; 365 MB, 38,307,542 rows) were fetched and checked day by day the same evening, and no stop rule was met (section 12). Its grouping join ran once (section 16): 11,556 of 15,978 eligible sites located. Step 4 is held. The table's manifest list was also read: the pilot's 55 days are probably held (they lie inside one manifest that runs from October 2023), not proven day by day. |
| Event annotations on the timeline | Each needs a checked primary source; none could be checked offline. |
| Usability sessions | A five-person plan is written (`docs/USABILITY-TEST-PLAN.md`). No session was run and no result is claimed. |
| Merge, deploy | Merged into `main` on December 31, 2026 at Richard's request. `main` had held the archive this build started from; every file that differed there was that older version, so this branch's files were kept. Published on January 1, 2027, at his request: the code at `github.com/richrichwang/deflate`, as one commit without the earlier history, and the app at `richrichwang.github.io/deflate` from the `gh-pages` branch, which holds only the contents of `dist/`. |

## Decisions that are Richard's

1. Merge the pull request, or keep the branch open. Pushing the branch does not authorize a merge.
2. Approve, revise or reject draft protocol 2.1. Until then nothing reserved can run.
3. What to do with the sizing result: leave it as an exploratory finding, design a day-21 follow-up for it, or propose a price-aware plan as a candidate in a new protocol version. The last two each need a new written design before anything runs.
4. Geography. Step 3 is finished: 72% of eligible sites can be placed (`research/GEOGRAPHY.md` section 16). Decide whether to run step 4, which asks if silent sites were still sending heartbeats. It needs 26 more days (about 0.35 GB) and a new signature, and can only speak for the three sites in four that send heartbeats. Separately, decide whether the main study should look at data-only sites apart from the rest: they earn nothing for coverage, so a pay cut reaches them differently. Going on also needs the filtered manifest read approved for the other 54 days. Separately: at 0.1° cells only 31% of sites sit in a cell that passes the 20-site rule; at half-degree blocks 76% do.
5. Whether a new visitor should land on Start (current) or the Challenge.
6. Run the five usability sessions.
7. Any later release. The public repository and the site change only when Richard asks.
