# Deflate against its brief

Written December 31, 2026, after the price-sizing experiment was run. It compares the build as it stands with `DEFLATE-MASTER.md`: what Deflate should become (section 1), the finished experience and visual standard (section 4), the engineering gates (5), geography (6), research (7) and delivery (8 and 9). Each line was checked against the running app, a test, or a file, on this date. Screens were reviewed at 1440×900 and 390×844 in Chrome. Revised later the same day, after the gaps this review found on Start, the Funding lab, Findings and Regions were worked on: those lines now say what was built and what was left.

**Verdict.** The engineering, the first minute, the Funding lab, Findings and the research record meet the brief. The largest distance from the vision is geography: the operator in section 1 cannot yet look at a real region, because no real location row has been read. The metadata probe ran on December 31, 2026 and corrected the plan: the real table gives `lat` and `lon`, not a cell index, so the reader needs a change before the pilot. The second is that nobody outside this project has used it. The third was that Start and the Funding lab did not tell the sizing result. They now do, as a labelled follow-up with its cost and its limits on the same screen. What that leaves open is research, not display: the last-price plan has no day-21 measurement and its price timing is an assumption.

Ratings: **Met**, **Partly**, **Not met**, **Blocked** (needs data, access or a decision that is Richard's).

## 1. The three people (section 1)

| Who | The brief asks | Rating | Where it stands |
|---|---|---|---|
| First-time visitor | Play a round, make a funding choice, move time forward, explain the result | Met | Start does this in two choices; Challenge and Workshop are the longer version. No visitor has been observed doing it. |
| Researcher | Trace a displayed number to its source, cohort, cutoff, calculation and limits | Met | Every Findings figure is a field of `dist/evidence.json` (257 checked at build); each chart has a trace control; the research note is generated from the same file. |
| Network operator | Identify regions worth investigating; compare plans under constraints | Partly, Blocked | Plans can be compared on one board in the Funding lab. Regions works end to end on invented data only. |

"The clarity of a well-edited data story and the responsiveness of a good strategy game": the data story is there. Responsiveness is measured, not felt by anyone yet: a cold load of any screen is ready in about 0.1 s on this machine and a whole-board re-plan takes about 1.5 ms (see `docs/VERIFICATION.md`).

## 2. The finished experience (section 4)

| Requirement | Rating | Evidence, and what is short |
|---|---|---|
| One application, shared navigation, dates, data status, deep links, a way back | Met | Six links on every screen. Findings is a separate standalone page with the same navigation, by design (it must work as an offline export). |
| Old `#draft`, `#lab`, `#learn`, `#after` links, saves and spoiler protection kept | Met | `tests/saves.test.js`, `tests/start.test.js`, the browser tests. |
| **First minute**: the question, two choices, 14 matched dates on one signed scale, $2 to recorded prices, day 21 on the labelled seven-window subset, one site's ledger, two ways onward | Met | The reversal shows after two interactions (choose "Plan it", choose "Recorded daily prices"). |
| First minute tells the whole current story | Met | Three steps on one chart: the plan at $2, the same plan at recorded prices, and the same planner sized for the last known price (ahead on 14 of 14 dates). The third step has its own control and its own, labelled scale. Under it, always visible: what it paid out (91% of its HNT against 58%), that it funds 8.6 of 20 sites, that day 21 was not measured (that control is switched off), that the price timing is assumed, and that it is one exploratory run. Every figure is a field of `dist/evidence.json`. `tests/start.test.js`, `tests/start_smoke.py`. |
| **Network**: traffic, sites, HNT paid and price on one time axis with separate scales; keyboard date range; exact table; blank spans; downloads with sources, UTC dates, units, denominators; what a reporting gap is | Met | `tests/findings_smoke.py` at six sizes. |
| Event annotations | Not met, Blocked | None are shown. Each needs a checked primary source and no source could be checked offline. The page says so. |
| **Geography**: map beside a sortable table with a synchronized detail panel; phone layout; the whole comparison possible without the map | Met on invented data | See section 4 below for the real-data gap. |
| **Funding lab**: 100 whole HNT over 20 sites; four plans; the listed measures; grants frozen when the price changes; re-planning a separate named step; infeasible requests explained; no silent substitution | Met | `tests/lab.test.js`, `tests/lab_smoke.py`. Post-grant traffic stays hidden until that board's forecast is locked. Regional presence reads "Not available". |
| Funding lab reflects what the research found | Met | The historical-forecast plan has one setting: sized for the $2 planning price, or for the last known price (the recorded price two days before day 1, $0.60 for these boards). Only that plan moves. The setting is in the share link and the save; older saves and links mean $2. If that day has no recorded price the option is off with the reason, and a link that asks for it gets no plan in its place. One board cannot say which sizing is better, and the screen says so and links to Findings. |
| **Results and evidence**: what happened, which assumption mattered, what cannot be inferred; a negative result as prominent as a positive one; compare dates; inspect a ledger; export a sanitized summary; share a view | Met | The −1,412.79 GB figure is set at the same size as the +1,967.11 GB one. Exports are allowlisted and tested. |

## 3. Visual standard (section 4, last paragraph)

Checked on every screen at desktop and phone size.

| The brief asks | Rating | Finding |
|---|---|---|
| Off-white, ink and deep green, one warm loss colour | Partly | Those four carry almost everything. One more hue is in use: blue for "your plan" and your picks, from the original Challenge. The amber on "simulation" and "invented data" labels was removed in the January 1, 2027 redesign; those labels are now plain text. |
| Local licensed fonts | Met | DM Sans and Space Grotesk from `dist/fonts/`, licences beside them. No network font. |
| Strong editorial headlines, meaningful whitespace | Met | Headlines state the finding ("At $2 per HNT the plan wins 14 of 14 dates. At recorded prices it wins 1."). |
| Tabular figures, unit labels on axes | Met | Units sit on every axis and column head (GB, TB per UTC day, HNT, US dollars per HNT). |
| A primary visualization before a stack of metrics | Met | Start and Findings open on the by-date chart. In the Funding lab the 20-row table comes first and the comparison bars sit beside it, which is right for a screen whose first action is editing. |
| Legends near the values; patterns and text as well as colour | Met | Hatching marks "behind", "withheld" and "reference"; every bar carries its number. |
| No decorative maps, generic token cards, excess pills, unrelated gradients | Met | No decoration, no gradients, an abstract grid for the invented region. The January 1, 2027 redesign removed the boxes around sections, the site tiles and every pill. Regions still says "Example region · invented data" beside each figure, in plain text. |
| On a phone, the first action and the object being changed are visible without scrolling | Met | Start: both choices and the board. Lab: the first steppers and a fixed "Compare plans" bar. Regions: the metric, the period and the map. |
| Detailed assumptions one click away | Met | "Measured, modeled, not concluded", "Assumptions", "Limits for a re-plan", and the disclosures under each chart. |
| Direct manipulation over autoplay | Met | Nothing plays by itself. |

**Design problems found in this review, most important first.**

1. **Start opened on an empty chart. Fixed.** Before a choice the panel now lists the four steps that follow, and each board tile shows that site's 14 days of traffic as a bar on one scale. No result is drawn before a choice, and a test checks that.
2. **Findings is very long. Half fixed.** The contents list is now one line that stays at the top of the window, marks the section being read and scrolls sideways inside itself on a phone. The page is as long as it was (about 8,700 px on a desktop, 14,800 px on a phone; 9,100 and 15,000 since the January 1, 2027 redesign): every section is evidence that some other screen links to, and the secondary tables were already behind disclosures. Cutting it further is an editorial decision for a reader test, not for this pass.
3. **The phone header takes two rows. Kept, on purpose.** Since the January 1, 2027 redesign the name and help are on the first row and all six links on the second (the links take two rows below 375 px). Six destinations and the help button do not fit one 390 px row at a 44 px touch size. The one-row alternatives hide two or three destinations behind a menu or a sideways scroll. The header scrolls away with the page, and the first action and the board are on the first phone screen with it (tested), so the two rows cost nothing the brief asks for.
4. **Regions listed every withheld cell as its own row. Fixed.** Cells with no figure now close the table as two rows, "Withheld" and "No eligible sites", each with its count and a button for every cell in it. Fifteen rows became two; every cell can still be chosen from the table.
5. **The three-plan table on a phone** (the new sizing section) is four columns of two-decimal figures at 390 px. It fits without sideways scrolling, and it is dense.
6. **Fixed in this review:** a figure inside a table caption on Findings broke onto its own line (three tables). One CSS rule; the page was rebuilt and its browser test passes.

Not judged: how it reads with a screen reader, on a real touch device, or in Safari or Firefox. Only automated Chrome was used. Safari is installed on this machine; driving it would need a package this work was not allowed to install.

## 4. Geography (section 6)

| Requirement | Rating | Where it stands |
|---|---|---|
| Offline reader, tiny invented fixture, opt-in metadata probe, bounded pilot plan, default no network | Met | `pipeline/geo.py` and `pipeline/geo_join.py`, 104 tests. The probe ran once, on December 31, 2026: two metadata requests, no data rows. |
| Two separate joins with freshness, moves, duplicates, reconciliation of counts and bytes | Met on invented data | `pipeline/test_geo.py`. |
| Privacy: 20-site threshold, five on each side of a split, dominance, subtraction across totals, dates and filters | Met on invented data | Tested with planted attacks. |
| Metric toggles, ranking, an experimental presence-aware planner checked against exhaustive small cases | Met on invented data | `research/geo.js`, 17 tests. |
| Real schema, units, time zone, partitions, location encoding and trust semantics verified | Partly | Read from metadata: the 12 columns, the time zone typing, the one-day partition rule, availability. Corrected: the position is `lat` and `lon`, and trust is a number. The manifest list, read the same day, puts the pilot's 55 days inside one manifest that runs from October 2023: probably held, not proven. Still open: units, what the trust values mean, and each pilot day's size. `research/GEOGRAPHY.md` section 1. |
| Real regions an operator could act on | Not met, Blocked | The pilot is held by its own stop rule. The grid is built and approved, and the reader can apply a numeric trust rule; both are tested on invented rows only. Twenty-nine real days were read and checked as counts on December 31, 2026. Every position is valid; about one usage site in six is very probably a data-only hotspot, which sends no heartbeats. The first join has run once on real rows, as counts only: 72% of eligible sites can be placed, and 129 half-degree blocks hold 20 or more of them. Next is a decision on the remaining 26 days and the second join, and then Richard's approval. |

## 5. Engineering gates (section 5)

All six pass their tests in the acceptance run: one ledger, one manifest and comparison path, the executable clock and eligibility rule, source custody with the decoder, crash-safe recovery, and the full-chain rehearsal on invented sealed files. The two failures the review demonstrated have permanent regression tests. The decoder and the custody chain have never run on real sealed files, because the reserved days have never been opened. This pass re-ran the suites; it did not re-audit each sub-clause of section 5 by hand.

## 6. Research (section 7)

| Requirement | Rating | Where it stands |
|---|---|---|
| $2 benchmark, equal shares as provisional default, fixed $1 sensitivity, missing-report sensitivity, day-21 analysis, limits in plain language | Met | Unchanged, and shown. |
| Protocol 1.0 and the deviations preserved; the reserved block closed | Met | Protocol 1.0 byte-identical. Deviations D1 to D7 byte-identical, D8 to D11 appended. No reserved day read. |
| One exploratory experiment, designed before any fixture, one rule, run on real development records only under its own authorization | Met | `research/SIZING-DESIGN.md`, authorized and run once on December 31, 2026; a second run was byte-identical. |
| Availability evidence or a conspicuous revised-history assumption | Met | The assumption is the first bold line of the report and is printed on Findings and in the note. No evidence of publication time exists. |
| Tradeoffs per arm: HNT scheduled, paid, unpaid; dollars; traffic; GB over no grants; per paid HNT; share of demand; sites and site-days open | Met | In the report and on Findings. |
| **Post-grant service per arm** | Not met | The sizing design left the day-21 follow-up out. The $2 plan's lead reversed after funding stopped; whether the last-price plan's would is not known. |
| Sensitivity to concentration | Partly | Concentration is reported (8.6 of 20 sites funded, largest grant 22.1 HNT). No analysis varies it. |
| No search over rules, no new reserved candidate | Met | One rule. The draft protocol's candidate is unchanged. |
| Draft revision approved or rejected | Blocked | Draft 2.1 is unapproved. Richard's decision. |

## 7. Architecture and delivery (sections 8 and 9)

| Requirement | Rating | Where it stands |
|---|---|---|
| One ledger and one version of each policy; private, decision-time, outcome, export and display kept apart; the app runs from `dist` alone | Met | `docs/ARCHITECTURE.md`, with the data-flow diagram. |
| Aggregates with schema, range, clock, sources, kind, population, recipe; builds fail on stale numbers | Met | Four builders; `tools/test_builders.py` now also plants seven faults in the sizing report. |
| Acceptance list run from a disposable copy | Met | See `docs/VERIFICATION.md`. |
| Five sizes in Chromium | Met | Six sizes for Findings. |
| Other installed engines | Not met | Chrome only. |
| Observed performance for initial load and interactive planning | Met | Planning was measured earlier; page loads were measured in this pass. |
| Five-person usability test prepared; no invented feedback | Met as far as it can be | `docs/USABILITY-TEST-PLAN.md`. No session has been run. |
| One source tree, one sanitized download, README, status page | Met | The download is rebuilt after this pass so that it includes the sizing result. |
| Working experience, engineering evidence, research note, demo kit, closing report | Met | `docs/DEMO.md` now carries the sizing follow-up in the five-minute walkthrough and the interview guide. |

## What would close the distance, in order of value

1. **Real geography.** The metadata probe has run and gave a correction (position is `lat` and `lon`). The manifest list was read too: the pilot's days are probably held. The reader now has an approved latitude and longitude grid and a numeric trust rule, tested on invented rows. Twenty-nine real days have been checked (39.7 million rows, every position valid). The grouping join has run once and places 72% of eligible sites. Next: decide on the 26 later days and the second join, then run the bounded pilot (about 0.6 GB by estimate).
2. **Five people.** Run the usability plan. It is the only way to learn whether a visitor can explain the reversal, and it replaces this document's design opinions with observations.
3. **Tell the third act. Done** (Start and the Funding lab, above).
4. **Measure the last-price plan through day 21.** A new, separately written design. Without it the strongest result in the project has no answer to the question that undid the $2 plan.
5. **Design fixes 1 to 4 above. Done, except the length of Findings**, which waits for what readers do with it.
6. **Safari and a screen reader.** By hand, since no test driver for them may be installed here.
