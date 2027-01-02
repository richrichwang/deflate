# What was verified

December 31, 2026. Everything below was run; nothing is quoted from memory or from a plan. A check is called passed only if it ran and exited 0. Where something was not checked, it says so.

Machine: Apple M4, 10 logical cores, 16 GB memory, macOS (Darwin 25.6), Node v24.22.1, Python 3.13.5 with pyarrow 25.0.1, fastavro and Playwright, the installed Google Chrome for browser checks.

## How to repeat it

```sh
PYTHON=/path/to/python CHROMIUM_PATH="/path/to/chrome" sh tools/accept.sh /path/to/evidence
```

`tools/accept.sh` copies the source (the files Git tracks plus untracked files that are not ignored) into a temporary folder, checks that the copy has no `.cache` folder, runs every step there, and deletes the copy. Private data, salts and receipts are ignored by Git, so they are never in the copy. Nothing is downloaded. Each browser test starts its own throwaway profile and its own local server on a free port.

## The acceptance list

Run from the disposable copy. 32 steps, all passed on the final files. (This line first said 31. The run log lists 32 steps; the count was corrected on December 31 and no result changed.)

| Step | What it proves | Result |
|---|---|---|
| `node --test tests/*.test.js` | 390 tests in 30 files: engine, ledger, planner, comparison path, clock, custody, recovery, sizing, geography, Start, lab, Findings, old saves | passed, 390 of 390 (see the note below) |
| `pipeline/test_*.py`, nine suites | authorize 10, seal 12, panel 9, history 34, ingest 4, pilot 11, review 11, decode 18, geo 48 | passed |
| `pipeline/overlap.py --strict` | 21 shared days and 231 audit totals reconcile between the teaching boards and the history | passed |
| `tools/build_evidence.py`, `build_findings.py`, `build_note.py`, `build_geo.py` | the shipped files match their inputs; 202 figures on the Findings page checked against their fields | passed |
| `tools/test_builders.py` | a changed report figure, a dropped day, a zero in place of a missing price or a stale page stops the build and writes nothing | passed |
| `tools/review/matched.py`, `gap-audit.cjs`, `threshold.cjs` | the independent review's recomputation of the totals from the dated reports | passed |
| `node research/evaluate.js rehearse`, `development.js rehearse`, `sizing.js rehearse` | the gate, the development comparison and the price-sizing experiment on invented data | passed |
| `node research/rehearsal.js` | the whole chain on invented sealed files: released, withheld, interrupted after release, interrupted before any outcome | passed |
| `tools/review/usage-gap.cjs` must now be refused | first reviewed failure | passed (refused by name) |
| `tools/review/receipt.cjs` must show a recoverable result | second reviewed failure | passed |
| Two clean builds | evidence, Findings page, research note and geography file rebuilt twice: byte-identical to each other and to the shipped files | passed |
| `tools/scan_public.py . --bundle` | no home path, key-shaped string, position field, salt, receipt or unexpected field in any public file; no `.cache` | passed |
| `tests/browser_smoke.py` | Challenge, funding, flexible grants, saved state, Workshop, held-out week | passed at five sizes |
| `tests/start_smoke.py` | Start: keyboard-only run, deep links, bad links, 200% zoom, failed evidence file, saves untouched, reset | passed at five sizes |
| `tests/lab_smoke.py` | Funding lab: allocation, four plans, frozen grants, re-plan, infeasible request, ledger, export, share link, hidden days | passed at five sizes |
| `tests/findings_smoke.py` | Findings: both price views, date range by keyboard, table, blank day, downloads, links | passed at six sizes |
| `tests/geo_smoke.py` | Regions: metrics, selection, table, withheld cells, unavailable states, reduced motion | passed at five sizes |

Sizes: 1440×900, 1280×800, 768×850, 390×844, 320×680 (Findings also 881×855).

**Note on the first full run.** The first acceptance run passed 31 of 32 steps. The one failure was real: in `tests/recovery.test.js`, four processes race to start one run, and a losing process was once told the run record was *damaged* when it was simply being created by the winner. The loser was still refused and nothing ran twice, but the message was wrong. A deterministic test of that exact interleaving was written and failed (`a record that appears between two looks at the folder…`), `research/confirm.js` `chain` was changed to read the folder until two looks agree, and the race test then passed 12 of 12 repeated runs. The acceptance list was run again on the final files; that run's summary is the one packaged with the download (`VERIFICATION/summary.txt`).

## The two reviewed failures, before and after

| Failure | On the code as received | Now |
|---|---|---|
| The daily-price replay scored a window that was missing a usage day | `usage-gap.cjs`: "Regular scorer unscoreable… Daily price scorer replayed 10 boards 113223225075 bytes" | Exit 1: "The scored days of 2026-08-24 include 2026-09-06, which has no verified usage source. Nothing was compared." |
| A run could be marked complete with no result to give back, and a retry could be approved by appending a line | `receipt.cjs`: a completed journal with no recoverable result | "complete released" with the record and its `result.json`; an appended approval is answered "This specification has already been run once… It is not run again." |

The failing regression tests were written before each fix. Their first, failing output is kept with the evidence: ledger (6 of 7 failing), comparison path (7 of 7), recovery (2 of 2), custody (a copied checksum claim accepted), decoder (did not exist), Findings (6 of 15 on the old page).

Mutation checks: 56 guards in `confirm.js`, `evaluate.js`, `decode.py` and `authorize.py` were each flipped once in a scratch copy. 52 were caught at once. Four survived; a test was added or tightened for each, and all 56 are now caught.

## Reproduction of the dated figures

Two different things were done, and they are kept apart.

- **Erratum.** `research/reports/2026-12-31-errata.md` corrects labels and descriptions in the December 30 reports (the protocol label, the eligibility wording, which dates a total covers). No number changes.
- **Rerun as a regression check.** After the ledger and comparison path were unified, the unchanged development comparison and the daily-price replay were run again on the private development panel (December 5, 2025 to October 4, 2026; the reserved block is not in it). Output went to a scratch folder. Every aggregate field was compared with the December 30 records: the plan and board counts, the per-date and pooled comparison, the accounting, the leak check, the daily-price dates and totals. **All identical.** The only differences are the label (`1.0` then, `2.1-draft, not approved` now) and the code fingerprint. The new comparison path's matched set gives +1,967.11 GB at $2 and −1,412.79 GB at recorded prices on the same 14 dates, as the independent review computed.

The dated reports remain the reference. No new result file was added to the repository.

## Measured runtimes

`node tools/bench.js`, invented data, one 20-site board, 14 days, 100 whole HNT. Other programs were running on the machine at the time (the one-minute load average was about 13), so these are observations, not guarantees.

| Operation | Repetitions | Median | Slowest |
|---|---:|---:|---:|
| One site, 14 days, one ledger run (fixed price) | 20,000 | 0.0004 ms | 0.21 ms |
| One site, 14 days, one ledger run (daily prices) | 20,000 | 0.0004 ms | 0.48 ms |
| Replay a 20-site board under one plan | 5,000 | 0.021 ms | 0.57 ms |
| Build a board's payoff table (20 sites × 0 to 100 HNT) | 200 | 1.30 ms | 6.27 ms |
| Solve the exact whole-HNT allocation from a table | 200 | 0.17 ms | 2.23 ms |
| One decision: as-of view, eligibility, 10 boards, 3 plans each | 5 | 225 ms | 234 ms |

Suite times from the acceptance run: the JavaScript tests about three minutes, the Python suites under a minute together, the five browser tests about four and a half minutes together.

## What changed

Against the source as it stood before this work: 66 files added, 28 changed, none removed (the ten demo screenshots are extra).

- **App.** New: `dist/start.js`, `dist/findings.js`, `dist/geoview.js`, `dist/geo.css`, `dist/lab.css`, `dist/evidence.json`, `dist/geo.json`. Changed: `dist/engine.js` (one ledger step), `dist/app.js`, `dist/index.html`, `dist/style.css` (shell, routes, navigation), `dist/policy.js`, `dist/planview.js`, `dist/fundview.js` (Funding lab), `dist/findings.html` (generated).
- **Research.** New: `compare.js`, `sizing.js`, `rehearsal.js`, `geo.js`, `SIZING-DESIGN.md`, `GEOGRAPHY.md`, `experiments.json`, `drafts/`, `reports/2026-12-31-errata.md`. Changed: `lib.js`, `prices.js`, `walkforward.js`, `evaluate.js`, `confirm.js`, the draft protocol (now 2.1-draft), `DEVIATIONS.md` (D8 to D10 appended).
- **Pipeline.** New: `decode.py`, `geo.py`, their tests, the invented geography fixture. Changed: `authorize.py`, `panel.py`.
- **Tools and tests.** New builders, the scanner, the acceptance and packaging scripts, the timing script, ten JavaScript test files and three browser tests.
- **Documents.** This folder, the README, the work log.

## Protected inputs: unchanged

Compared byte for byte with the copy taken before the work began:

- `research/protocol.json` (sha256 `c5784579…5efd`) and `research/PROTOCOL.md`
- every dated report in `research/reports/` (one new file, the erratum, beside them)
- `dist/rounds.json`, `dist/weekthree.json`, `dist/audit.json`, `pipeline/audit.json`
- `pipeline/snapshots.json`, `pipeline/sealed.json`, `pipeline/history.json`
- `practice/`
- `research/DEVIATIONS.md` D1 to D7 (the first 10,184 bytes; three entries appended after them)
- `research/approvals.json`: still `"approvals": []`. `research/experiments.json`: empty through the acceptance run above; one entry for `sizing-1` was recorded afterwards on Richard's instruction (see "After the acceptance run"). There is no `research/receipts/` folder.

The reserved block, October 5 to December 20, 2026, was not searched, listed, checksummed, decoded, exported or analyzed. The sealing tool's commands were not run. The private salt was not printed or copied. Nothing was downloaded. Nothing was committed, pushed, merged or deployed.

## After the acceptance run: the sizing experiment and the benchmark

Recorded December 31, 2026, later the same day.

- **Authorization.** Richard instructed the run in the working session. One entry was written to `research/experiments.json` against the design's sha256 (`a57548ef…`). Before the run, `research/SIZING-DESIGN.md` and `research/sizing.js` (sha256 `683fb688…`) were byte-identical to the copies in the backup taken before the authorization.
- **The run.** `node research/sizing-run.js --panel .cache/dev/panel.json --date 2026-12-31`, once, about two minutes. It wrote `research/reports/2026-12-31-sizing-1.json` and `.md` and one private commitment file. A second run into a scratch folder produced byte-identical files.
- **Regression inside the result.** The $2 plan against equal shares in the new report is −1,412.794 GB, and the two arms served 227,295.61 and 225,882.82 GB: the same figures as the December 30 recorded-price report, which a new test and the evidence builder both check.
- **Builders.** `dist/evidence.json` gained a `sizing` section with nine checks (design file unchanged, same fourteen dates, the $2 arm equal to the recorded-price column date by date, the three contrasts consistent, planning price taken from the second day before each decision). `tools/test_builders.py` plants seven faults in the sizing report and each stops the build. Findings: 257 figures checked against their fields (202 before). The privacy scanner refused the new field until it was added to its allowlist, which is what it is for.
- **Tests.** 392 of 392 JavaScript tests (390 before: two added, one changed because the authorization record is no longer empty).
- **Page loads, measured.** Cold load in a new Chrome profile over loopback, 1440×900, ten repetitions each, Apple M4, other programs running (load average about 7). "Ready" is the time until the screen's headline is on the page.

| Screen | Requests | Transferred | Ready, median | Ready, slowest |
|---|---:|---:|---:|---:|
| Start | 25 | 767 kB | 98 ms | 126 ms |
| Start with a plan chosen | 25 | 767 kB | 112 ms | 162 ms |
| Funding lab | 26 | 767 kB | 123 ms | 137 ms |
| Regions | 26 | 805 kB | 110 ms | 192 ms |
| Findings | 7 | 379 kB | 115 ms | 123 ms |

- **Benchmark against the brief.** `docs/BENCHMARK.md`. One display defect found and fixed while reviewing the screens (a figure inside a table caption broke onto its own line on Findings).
- **Acceptance after these changes: two runs, each from a fresh disposable copy.** The first passed 31 of 32 steps. The one failure was in `tests/browser_smoke.py` (the Challenge screen, which this change did not touch) at 320×680: after a refused amount was typed into a grant box, the box showed the old amount without its "invalid" mark. The same test then passed alone, the failing scenario passed 12 of 12 repeats at that size, and a second full acceptance run passed 32 of 32. The cause was not found. It is recorded as an intermittent failure, not as fixed.
- **Still protected.** Protocol 1.0, the dated December reports, the boards, audits and pins are unchanged. `research/approvals.json` is still empty. The reserved days were not opened.

## After the benchmark: the third act, the lab's sizing setting and the design fixes

Recorded December 31, 2026, later again. No experiment was run and no private record was read for this work: it uses `dist/evidence.json`, the six teaching boards and the invented example region, all of which were already in the app.

- **Start, third step.** Every figure it shows is a field under `sizing` in `dist/evidence.json`, checked the same way as the rest of Start (`tests/start.test.js` compares each tagged figure with its field in every state: 24 states, more than 1,000 figures). `start.js` now refuses an evidence file whose sizing section is on other dates, whose $2 arm differs from the recorded-price column above it, whose counts do not add up, or whose planning price comes from the decision day itself. A file with no sizing section shows the first two steps and offers no third. Checked in Chrome at five sizes: the verdict, 14 marks all right of zero with an outline each, a different and labelled scale, the day-21 control switched off, the cost and limits text, the teaching board re-planned to 100 whole HNT on fewer sites, and the way back.
- **Start, first paint.** No chart rows and no result before a choice; four steps listed; each tile's bar within 2% of that site's share of the largest site's traffic.
- **Funding lab, sizing setting.** On all six boards the last-price plan equals the planner's own answer for week one repeated, at the recorded price two days before day 1, and the other three plans and the no-grant baseline are unchanged. Days 8 to 14 and the replay price cannot move it. With that day's price missing, zero, absent or listed twice: no plan, a reason, three plans still shown, and nothing sized at $2 in its place, on screen and in the export. Links and saves carry the setting; a save written before it existed restores as $2; any other value is refused. Checked in Chrome at five sizes, including the figures against the engine at recorded prices.
- **Findings contents bar.** At six sizes: one link for each section in order; after each jump the bar is at the top of the window on one line, exactly one link is marked, the heading is not under the bar, and the page has no sideways scroll. 257 figures still checked against their fields.
- **Regions table.** The ranked rows are the shown cells; two closing rows list the withheld cells and the empty cells in cell order with their counts; each cell there is a labelled button that opens the same detail as before, with no figure. Sorting never moves the closing rows.
- **Three faults the new tests caught before they shipped:** the third step's answer landing off-screen, a sideways overflow at 320 px in the lab, and a class name on Regions that picked up another element's style.
- **Protected files.** Protocol 1.0 (sha256 `c5784579…`), `research/PROTOCOL.md`, the dated reports, the sizing design and its code, the experiment record (still one entry), `research/approvals.json` (still empty), the boards, both audits, the pins, `dist/engine.js`, `dist/planner.js`, `dist/funding.js`, `dist/evidence.json` and the research note are byte-identical to the backup taken before this work. Deviations D1 to D7 are unchanged. The reserved days were not opened. Nothing is staged, committed or pushed.
- **Acceptance after these changes: 31 of 32, then 32 of 32.** Two runs, each from a fresh disposable copy, 399 of 399 JavaScript tests in both. The first run failed one step: the Challenge browser test's hidden-week check reported that the lab's comparison panel "changed when only the held-out week changed". The panel had not read the hidden week. This work made it change for another reason: the new sizing option names the last known price only once the recorded prices have loaded, so the panel's text differs before and after that moment, and the check read it once on each side. The check now waits for the prices before reading. The second run passed every step. The fault was not reproduced on purpose; the explanation comes from the code and from the lab test that covers the still-loading state.
- **The earlier intermittent failure** (a refused amount in the Challenge's flexible-grants box, at 320×680) did not occur in either run. It is still unexplained.

## The geography probe (December 31, 2026)

Authorized by Richard: "Make the two metadata requests, no data rows, and record what the real table holds."

- **What was contacted.** The public catalog the project already uses, twice: table metadata for `hotspots.heartbeats` (521,129 bytes) and `rewards.covered_hexes` (19,417 bytes). No data file, no manifest, no other address.
- **A first attempt received nothing.** The Python used has no certificate list, so the connection was refused on this side before any answer. The second attempt named the system's certificate list; verification stayed on.
- **What is kept.** Both answers byte for byte, a request log with sizes and SHA-256 values, and the probe's record, in a private folder outside the repository. None of it is in the repository or the download.
- **What it found** is in `research/GEOGRAPHY.md` sections 1 and 2. In short: the position is `lat` and `lon`, not a cell index; trust is a number; the partition rule is one day of `received_timestamp`; the snapshot summaries' totals repeat the last write and cannot size the table; nine daily rewrites put a settled recent day at about 10.4 MB.
- **Failing tests first.** Seven tests were added to `pipeline/test_geo.py` and failed (four errors, three failures) before `pipeline/geo.py` was changed. The suite is now 54 tests, all passing. The made-up catalog documents in the tests are still made up.
- **The private record was rebuilt offline** from the kept answers after the fix, with the network function replaced by one that fails. No third request was made.
- **The reserved block.** None of the 712 listed snapshots was written between October 5 and December 20, 2026. The probe now counts any that are and reads no figure from them. No usage or payment file was touched.
- **Not done.** No heartbeat row was read. The reader was not extended to the real layout. The pilot's steps 2 to 4 did not run.

- **Acceptance after these changes: 32 of 32** from a fresh disposable copy, with 399 of 399 JavaScript tests and 54 of 54 geography tests. The acceptance run contacts no network; the probe's tests use made-up catalog documents.

## The manifest list (December 31, 2026)

Authorized by Richard: "Read one more metadata file to learn whether Aug to Oct is still held. No rows."

- **What was fetched.** One file, 13,559 bytes: the manifest list of the heartbeat snapshot the probe saw, from the same public bucket the usage and payment files came from, with the project's existing anonymous read-only reader. No manifest and no data file was opened. The file is kept privately with its SHA-256.
- **The answer.** Probably, not proven. The table's days run from October 3, 2023. All 55 pilot days lie inside one manifest that spans most of that history; no entry names them one by one. `research/GEOGRAPHY.md` section 2 has the table.
- **Failing tests first, twice.** Four tests for `days_held()` failed before it was written. Then the first real reading showed a fault: the function skipped the wide entry whole and called all 55 days "not held". A fifth test was added, failed, and the function was corrected. The suite is now 59 tests.
- **The reserved block.** The wide entry also covers October 5 to December 20, 2026. Only its first and last day were used; its file and row counts were not read, a bound inside the block is never reported, and a question that touches the block is refused (tested).
- **Not done.** The wide manifest itself was not opened, so no pilot day is confirmed or weighed.

- **Acceptance after these changes: 31 of 32, then 32 of 32** after the change described below, each from a fresh disposable copy (399 JavaScript tests, 59 geography tests). The first run failed one step, the Funding lab browser test, in a part this work did not touch.

### A second intermittent fault, found by that failure

- **What was seen.** In the lab test's re-plan scenario, after a re-plan was correctly refused, all six grants of the test's plan read 0. It happened in the acceptance run (at 768×850) and once in eight repeats of the lab test (at 1280×800). It did not happen in 146 further passes: 60 of the scenario alone, 70 of the four scenarios in order, 16 of the complete test.
- **What was shown.** Just before that point the test dismisses a "Replace your plan?" sheet that the "Load a plan" menu opened. Focus then went back to the Undo button, because Undo was the last thing pressed and the test's menu choice does not move focus. With focus there, one Enter key steps Undo back past the opened link and empties the plan: the same six zeros, with the note "Undone: Opened from a shared link". This was reproduced on purpose.
- **What was not shown.** Why, twice, the test's next Enter key (meant for the cap field) reached Undo. The likely cause is the order in which the browser hands focus back after the sheet closes, but that was not observed.
- **The change.** The menu now takes focus when it is used, so the sheet hands focus back to the menu, where a stray key cannot change the plan. This also matters outside the test: some browsers do not focus a menu that is used with a pointer. A check that focus returns to the menu was added to `tests/lab_smoke.py` and failed before the one-line change in `dist/planview.js`. The failing assertion now also prints which boxes changed and the lab's state.
- **What this does not prove.** A fault seen twice in 28 complete runs cannot be shown gone by a few passes. The cause of the destructive outcome is removed; the stray key itself is unexplained.

## The latitude and longitude grid (December 31, 2026)

Richard asked for the plain grid. No network request, no package, no real row.

- **The rule.** `grid_cell()` in `pipeline/geo.py`: row and column by floor, in whole-number arithmetic on the value as stored. The reader takes a `latlon-grid` declaration and a heartbeat table with `lat` and `lon`, turns each pair into a cell as it is read and keeps only the cell. Full account: `research/GEOGRAPHY.md` section 8.
- **Failing tests first.** Twelve tests were written before the rule and failed (2 failures, 6 errors, one of them a whole test class). One of my own test examples was wrong: I claimed ordinary arithmetic misplaces 0.05. It does not. A search found real cases, such as −64.2 at 20 cells per degree, and the test now uses one.
- **Geography tests: 75, all passing** (59 before).
- **End to end.** The whole invented example region was run as abstract cells and again as made-up coordinates in the open South Pacific. Both joins, the privacy gate and every published number are identical for all three periods.
- **Broken on purpose.** Seventeen breaks, and the tests catch all seventeen. On the first pass they caught 13 of 15. One miss was a real gap (a repeated row judged by its cell, not by the row), now covered by a new test. The other was a break that could never be reached, replaced by two that can.
- **Speed.** 1.12 million invented rows with 40,000 distinct points convert in under half a second on this laptop.
- **Not shown.** Anything about real coordinates: whether they wobble, whether any are 0, 0, how many cells would pass the 20-site rule at the proposed size.
- **Acceptance after this change:** 32 of 32 from a fresh disposable copy (399 JavaScript tests, 75 geography tests).

## The trust rule and the first day of data (December 31, 2026)

Richard approved the grid, reading Helium's trust documentation, and downloading the heartbeats of September 7, 2026 only.

- **Documentation read.** Helium's public oracle code, its protocol file, HIP 119 and one documentation page, through an automated page reader. Not cross-checked by a person. The trust number takes three values (1.00, 0.25, 0) by distance from the asserted location. The code and HIP 119 give different distances, and neither is dated to September 2026. Table: `research/GEOGRAPHY.md` section 9.
- **A trust rule, proposed before any row was read:** trusted at 0.25 or more. Not approved.
- **The reader applies a numeric rule.** Failing tests first (2 failures, 2 errors). With the fixture's labels turned into numbers, both joins give the same answer.
- **September 7 was not downloaded.** Its file name is needed first. Listing the day's folder returned nothing, and listing folders known to exist was refused, so the storage does not list. The catalog offers no server-side filter. The only route left is the one wide manifest, which also lists files of October 5 to December 20. That read was flagged earlier as needing its own approval, and it was not made.
- **Network requests made for this step,** all metadata: one manifest covering December 31 only (4,827 bytes, read in memory, not saved); seven folder listings (one empty, six refused); the catalog's list of supported requests (693 bytes, asked twice by mistake). No data file was opened. Nothing dated October 5 to December 20 was requested.
- **Built for the approval, on invented input:** `day_files()` keeps one day's entries from a manifest and nothing else; `day_check()` reports one day as counts, with no key, coordinate or cell. Five tests failed first. Ten deliberate breaks of these and of the trust rule are all caught.
- **Geography tests: 83, all passing** (75 before).
- **Acceptance after this change:** 32 of 32 from a fresh disposable copy (399 JavaScript tests, 83 geography tests).

## Step 2 of the pilot: one real day (December 31, 2026)

Richard approved the filtered manifest read for September 7 only, the download of that day, and the trust rule at 0.25.

- **Manifest.** 315,951 bytes, read in memory through `day_files()`, not saved. One entry kept, for September 7.
- **Data.** One file, 13,274,284 bytes, 1,351,747 rows, kept in a private folder outside the repository with its SHA-256. This is the first real heartbeat data read.
- **The check.** `day_check()` with the approved grid and rule. Every position is a place on Earth; none at 0, 0; no repeated row; 30 of 14,234 sites in more than one cell. Full table: `research/GEOGRAPHY.md` section 10; the same numbers are `STEP_2` in `pipeline/geo.py`.
- **A stop rule was met.** 80.8% of that day's usage keys have a heartbeat; the line is 90%. A count by key length, made after the rule was met and not in the plan, shows why: long keys match at 97.3%, and none of the 2,061 short keys has a heartbeat. The pilot is stopped before step 3.
- **Added after the first run, test first:** block-level coverage and the traffic share of matched keys in `day_check()`.
- **Not shown.** Why short-key sites have no heartbeat (a likely reason is named in the notes and is not verified). Anything from the two joins on real rows. The odd timings are counted, not explained.
- **Geography tests: 83, all passing.**
- **Acceptance after this change:** 32 of 32 from a fresh disposable copy (399 JavaScript tests, 83 geography tests).

## Why some usage sites have no heartbeat (December 31, 2026)

Richard asked for Helium's documentation on the two kinds of site key. No data was downloaded.

- **Read,** through an automated page reader and not cross-checked by a person: Helium's key library, its oracle's heartbeat code, its protocol file, HIP 130 and its onboarding pages for converted Wi-Fi networks. Table and caveats: `research/GEOGRAPHY.md` section 11.
- **Built, tests first:** `key_kind()` reads the type written inside a key and checks its check bytes; `day_check()` counts usage sites and heartbeat sites by kind. Four tests failed first.
- **Counted on the one day held:** all 14,234 heartbeat sites have RSA keys. Usage sites: 10,075 RSA (9,800 with a heartbeat), 2,061 ed25519 (none). The earlier count by key length gives the same split.
- **Broken on purpose:** ten breaks of the key reader and the new counts in a scratch copy. Nine were caught at first; the tenth showed a test in which no site had two heartbeats. The test was strengthened, and all ten are caught.
- **Not shown.** That the ed25519 sites are data-only hotspots is an inference from three things that fit, not a proof: nothing read gives a usage site's device type. The 275 RSA usage sites with no heartbeat are not explained.
- **Geography tests: 87, all passing** (83 before).
- **Acceptance after this change:** 32 of 32 from a fresh disposable copy (399 JavaScript tests, 87 geography tests).

## Step 3 of the pilot: 28 more real days (December 31, 2026)

Richard approved the changed stop rule and the download of the 28 earlier days.

- **Manifest.** 315,951 bytes, read in memory through `day_files()` once per day, not saved. Twenty-eight entries kept, August 10 to September 6.
- **Data.** 28 files, 365,291,346 bytes, 38,307,542 rows, kept privately with each SHA-256. Each size matched the manifest, and each file's checksum was checked again before it was read.
- **The check.** `day_check()` on each day. Row counts match the manifest on every day. No repeated row, no position out of range or at 0, 0, at most 0.34% of sites in more than one cell.
- **Stop rules.** None met. Under the approved rule, 97.2% to 97.5% of RSA-keyed usage sites have a heartbeat each day.
- **Key kinds.** Every heartbeat site on every day has an RSA key. Of 70,298 ed25519 site-days, none has a heartbeat.
- **Not run.** The grouping join. The reader needs a verification record a person has completed; none was written on a person's behalf.
- **Geography tests: 88, all passing** (87 before).
- **Acceptance after this change:** 32 of 32 from a fresh disposable copy (399 JavaScript tests, 88 geography tests).

## The sign-off (December 31, 2026)

Richard asked for the verification record to be built and tested, and for the three checks to be shown to him.

- **Built, tests first.** Seven tests failed before the code was written. Shown on the real probe record; not signed at this point (Richard signed later the same day). Run with no person typing, it refused, and nothing was written.
- **The gate is stricter.** A record for a real table now needs a sign-off in the current wording, for the days that were checked. Editing "checked" to true is no longer enough.
- **The trust rule was checked against the rows.** All 39,659,289 rows of the 29 days held: trust is 1 up to 300 m, 0.25 from 301 to 400 m, and 0 beyond that or without a validation time. No exception.
- **Broken on purpose:** fourteen breaks in scratch copies, all caught.
- **No network request was made.** The grouping join has not run.
- **Geography tests: 95, all passing** (88 before).
- **Acceptance after this change:** 32 of 32 (399 JavaScript tests, 95 geography tests). The same 32 steps as before, run side by side in five fresh disposable copies instead of one after another in one.

## The grouping join on real rows (December 31, 2026)

Richard signed the three checks at a terminal and asked for the join to be run once, as counts only, with no download.

- **Signed.** The record is private. It opens the reader for August 10 to September 7 and no other day. An earlier message said it was signed when no file existed; nothing was run until it did.
- **A mistake found and corrected.** Earlier usage-site counts included rows that were paid without a usage report: 37 on September 7 and 1,029 over the 28 days. 80.8% becomes 80.9%. No conclusion changes. `research/GEOGRAPHY.md` section 14.
- **Built, tests first.** `pipeline/geo_join.py` splits the sites into parts, sends each through the full reader and adds them up. Eight tests failed first.
- **Broken on purpose.** Thirteen breaks. Eight were caught at first. Five were missed and showed real gaps in the tests, on block counts and the strict trust rule; two tests were strengthened or added before any real row was read, and all thirteen are now caught.
- **Rehearsed** on 38.4 million invented rows. The first rehearsal used too much memory and was stopped. The second passed: 236 seconds, at most 1.3 GB a worker.
- **Rules written before the run:** section 15. **Result:** section 16. 11,556 of 15,978 eligible sites located.
- **A second count,** written without the reader or the join, agrees on heartbeat rows, eligible sites and bytes, sites with no trusted position, and sites seen in one cell or several. It does not cover the split by key, the strict trust rule or the cell and block table.
- **Geography tests: 104, all passing** (95 before).
- **Acceptance after this change:** 32 of 32 steps pass, run side by side in three disposable copies: 399 JavaScript tests, 104 geography tests and the five browser tests. Only this line was filled in afterwards.

## Renamed to Deflate (January 1, 2027)

- **Test first.** `tests/name.test.js`: three of its four checks failed before the change. They cover the screens, the files the app saves, the documents, and the browser save keys, which did not change.
- **No figure moved.** The built pages were regenerated. `dist/evidence.json` changed only in its format name, and `dist/geo.json` in its format name and one sentence that says the name.
- **A fault found by looking.** A longer name was tried first. On a phone it printed over "Start". The header test compared the links with each other and not with the name, so it would have passed. It now covers the name, the links and the help button on both pages; it failed first, and the phone header was rearranged.
- **Acceptance after this change:** 32 of 32 steps pass: 403 JavaScript tests, 104 geography tests and the five browser tests. The screenshots in `docs/screenshots/` were retaken in that run, except number 11, which does not show the name.

## The funding table on a tablet (January 1, 2027)

- **The fault.** Between 701 and 1040 pixels wide the funding table had six cells and five columns. Two headings overlapped and each row's button fell to a second line. The browser tests visit 768 pixels and had not measured it.
- **Test first.** The browser test now measures the table at fifteen widths from 540 to 1150 pixels: one line for each site, and no heading touching the next. It failed at 1040 before the change and passes at all fifteen after it.
- **The change.** Beside the side panel, 881 to 1040 pixels, the table shows five columns and leaves out the typical day, which is still shown when a site is opened. From 701 to 880 all six fit.
- **Acceptance after this change:** 32 of 32 steps pass: 403 JavaScript tests, 104 geography tests and the five browser tests.

## A plainer design on every screen (January 1, 2027)

- **The change.** Sections are separated by space and one thin line in place of boxes. Only things that can be pressed or typed in have an outline. A choice between views is a row of words with a line under the one in use. The site tiles on Start are a list with bars. Labels such as "Simulation" and "invented data" are plain text in the same places. The header's "Methodology" button is gone; the link in the footer stays.
- **No figure moved.** No calculation file, data file or save key changed. `dist/evidence.json` and `dist/geo.json` are untouched, and the builder still checks 257 figures on Findings against their fields.
- **One fault fixed.** On Findings, the scale above the "week after funding stopped" chart did not line up with its bars.
- **Tests changed for the layout.** Start's ledger has one row for all the mornings after a closure, which the tests now check by date range and count. On a phone at least 375 pixels wide the six links take one row. One colour left the replay's style block.
- **Faults the existing tests caught on the way.** The link to the replay had moved off the Challenge's first screen, the second row of the funding results fell below the first phone screen, and the budget buttons were too narrow for a thumb. All three were put right and those tests were not changed.
- **Acceptance after this change:** 32 of 32 steps pass: 403 JavaScript tests, 104 geography tests and the five browser tests. All fourteen screenshots in `docs/screenshots/` were retaken from this build.

## A wrong sentence on Regions (January 1, 2027)

- **The fault.** Regions said that no real location data had been read for Deflate. That stopped being true when 29 real days of heartbeats were read, as counts only. The sentence and the matching error message now say what is true of the screen: nothing on it comes from real location data. The region is still invented and every label still says so.
- **Acceptance after this change:** 32 of 32 steps pass: 403 JavaScript tests, 104 geography tests and the five browser tests. Pictures 09 and 14 were retaken.

## Not checked

- Why the Challenge browser test failed once (see above). It may be a timing fault in the test or a rare fault in the grant box; neither was shown.

- No real screen reader and no real touch device: keyboard and pointer through automated Chrome only.
- No browser other than Chrome. No print layout.
- 200% zoom was checked as a 640×400 layout at device scale 2.
- The geography reader has never met a real heartbeat row. The reader and the first join have run once on 28 real days, as counts only. The second join has read made-up rows only. Its H3 arithmetic is not checked against the H3 library, which is not installed.
- Each pilot day one by one (the manifest list makes them probable, not proven), what a pilot day weighs, the unit of `distance_to_asserted`, and what the trust values mean.
- The decoder, the custody record and the recovery path have run on invented sealed files only.
- No person has used the app in a test session.
- Why a key meant for the lab's cap field twice reached the Undo button in the browser test (see above). Its harmful effect is removed; the cause is not shown.
