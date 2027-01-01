# Proposed amendment to the study protocol

> **Superseded on 2026-12-30** by [`PROTOCOL-2-DRAFT.md`](PROTOCOL-2-DRAFT.md), which records Richard's own eleven decisions. This file is kept as it was written. Where the two differ, this one is out of date: section 3.3 and item 6 of section 4 name `robust+topup` as the candidate (it is now `exact+topup`), section 4's other items are the earlier recommendations and not the decisions, and section 5 step 5 describes an approval list inside `evaluate.js` that no longer exists (the record is `research/approvals.json`).

**DRAFT of 2026-12-30. Not approved. Not in force.**

Protocol 1.0 ([`PROTOCOL.md`](PROTOCOL.md), [`protocol.json`](protocol.json), sha256 `c5784579…5efd`) is unchanged and still pinned by `tests/evaluate.test.js`. This file sits beside it. Nothing here replaces, re-pins or re-reads 1.0. Until Richard approves a version 2, the reserved run cannot start: the code that would run it (`research/evaluate.js`, `sequence()`) refuses real history unless the checksum of an approved specification is on its `APPROVED` list, and that list is empty.

It was written after an independent review of the pilot repository (2026-12-29) and after reproducing that review's findings. Every number below comes from a command in this repository. The ones about real data come from the development days only (December 5, 2025 to October 4, 2026). Nothing from October 5 to December 20, 2026 has been decoded, counted, summarized or used.

## 1. Why 1.0 cannot be carried out as written

Three separate reasons. Any one of them would be enough.

**a. Its clock admits no sites.** 1.0 decides at midnight on day *t* from the 14 days ending at *t*−1 and needs a report for every one of them. Helium's reports for a day arrive after that day has ended:

| Development days, all 4,449,213 usage reports | |
|---|---|
| Received before their own day ended | 0 |
| Received 1 to 2 hours after | 4,375,600 |
| Received 2 to 6 hours after | 29,958 |
| Received 6 to 24 hours after | 43,655 |
| Received more than 24 hours after | 0 |
| Earliest and latest, hours after day end | 1.04 and 19.85 |

Six of the 304 days had any report two or more hours late. Hours after the day ended, earliest to latest report:

| Day | Earliest | Latest |
|---|---|---|
| 2026-02-04 | 12.60 | 12.73 |
| 2026-02-05 | 1.11 | 14.90 (a second batch) |
| 2026-04-14 | 3.23 | 3.40 |
| 2026-04-30 | 2.07 | 2.23 |
| 2026-06-23 | 1.90 | 2.07 |
| 2026-09-17 | 19.73 | 19.85 |

15,584 hotspot-days carried two reports, all of them on February 5. Both arrived before the same midnight every time, so no site-day shows a different amount on a later morning than on an earlier one, and no two reports with different amounts share a timestamp.

So at midnight the newest day is never there. On all 17 development decision dates, 1.0's rule finds **0 eligible sites**. Between 10,115 and 11,853 sites per date had in fact reported all 14 days, just not in time. With history ending one day earlier (*t*−2), 10,087 to 11,806 sites are eligible on every date. The full table is [`reports/2026-12-30-development-qa.md`](reports/2026-12-30-development-qa.md) (`node research/qa.js`). It makes no plan and scores nothing.

**b. Its lock cannot be made.** 1.0 says all five decisions are locked "before any outcome is read". But the October 19 decision uses October 5 to 18 as its history, and those same days are the outcome of the October 5 decision. Either the second decision is made without its history, or the first outcome is read before the lock. There is no order that satisfies the sentence.

**c. Its second condition is already broken.** 1.0 §5 requires that no outcome from October 5 onward "has been downloaded or examined". On 2026-12-29 the files for all 77 reserved days were downloaded, at Richard's instruction, byte for byte into a locked folder. They have not been decoded. This is recorded as deviation D1 in [`DEVIATIONS.md`](DEVIATIONS.md), with times. D2 records that file sizes for those months were printed. Compliance with the "downloaded" half of that condition cannot be claimed and is not claimed.

## 2. What has already been seen

A fair test needs an honest list of what the people and programs choosing the rule have looked at.

| Seen | By whom | Where it is recorded |
|---|---|---|
| The six teaching boards, September 7 to 27, 2026, day by day | Richard, Claude, the reviewer | `dist/rounds.json`; both September audits |
| Hindsight plans and their week-three results on those boards (18, 28 or 40 sites left on day 21, and the rest) | the reviewer, then Richard and Claude | the review; `research/weekthree.js` |
| Two pilot days: September 7 and May 2, 2026, totals only | Richard, Claude | `pipeline/pilot.json` |
| A listing of which days exist, and file sizes by day and month, **including the reserved months** | Richard, Claude | `pipeline/coverage.json` (development sizes only); D2 |
| Daily totals for all 304 development days: reports, payments, bytes, HNT | Richard, Claude | `pipeline/history.json` |
| Oddities in the development days: a double batch on February 5, 2026; about 5,400 extra zero-reporting hotspots a day on December 9 to 23, 2025; March 29, 2026 has usage and no payments | Richard, Claude | `pipeline/README.md` |
| When reports arrive, and how many sites are eligible on each development date (the tables above) | Claude, now Richard | `reports/2026-12-30-development-qa.md` |
| Results on made-up panels | everyone | `reports/*-validation.md`, `*-study.md`, marked SIMULATED |

Not seen by anyone, as far as the logs show: any value inside a reserved-day file; any plan scored on real days other than the six teaching boards; the reporting-gap study on real days.

What is not known: whether any program outside this project opened the sealed files. The folder has been locked (mode 000) since 23:54:04 MST on 2026-12-29 and its 154 checksums still match.

## 3. What is proposed

Each item says what 1.0 has, what would replace it, and whether the code already does it. "Rehearsed" means it runs today on made-up panels, with tests.

### 3.1 The decision clock

| | 1.0 | Proposed |
|---|---|---|
| Decision time | 00:00 UTC on day *t* | the same |
| Newest day used | *t*−1 | ***t*−2**, the last day that has both ended and reported (`buffer: 1`) |
| Eligible | a report on each of days *t*−14 to *t*−1, some traffic | a report on each of days ***t*−15 to *t*−2**, visible by 00:00 on day *t*, some traffic |
| Forecast for each weekday | the same weekday last week | the newest visible day that **is** that weekday: *t*−7 to *t*−2 for six of them, *t*−8 for the seventh |
| Lookback | 8 weeks: *t*−56 to *t*−1 | 8 weekday-aligned weeks: ***t*−57 to *t*−2** |
| First day needed for the first development date (February 9, 2026) | December 15, 2025 | **December 14, 2025** (usage starts December 5, so it is there) |

A late report is never moved backward to make it fit. A report received at 01:24 is not visible until the next midnight (`pipeline/panel.py`, `mornings`). Rehearsed: `tests/review.test.js` (three tests), `pipeline/test_review.py` (`Clock`), which runs the Python export and the JavaScript decision together.

### 3.2 Two stages in place of "lock, then read"

1. **Freeze the rule.** One specification, written as data and hashed: the candidate, the baseline, the five dates, the three independent dates, every setting that can change a decision or a score, the checksum of the code, and the fingerprint of the private sampling salt. `node research/evaluate.js spec` prints the draft. Richard approves it by its checksum. This happens before any reserved day is decoded.
2. **Let one program apply it, in date order.** For each date it is handed only the days before that date, decides, and freezes the decision in a journal. Only when all five decisions are frozen does it read outcomes. It releases the comparison only if every date is complete. Otherwise it releases dates and counts and no comparative number. Nobody chooses anything between the two stages.

A later decision does use earlier outcome days as history. That is what a real planner would have had. What matters is that no person and no changed rule stands between them.

Rehearsed: `node research/evaluate.js rehearse` runs this exact runner on a made-up panel that follows the real calendar. `tests/review.test.js` checks the order, the journal chain, that the first decision cannot see its own outcome, and that a refused attempt is written down.

### 3.3 One candidate, named before any score

| | Proposed |
|---|---|
| Candidate | `robust+topup`: the flexible plan solved over **demand-week scenarios**, with leftover HNT then spread one at a time to the least-funded site |
| Baseline | `equal`: equal shares |
| Budget | 100 HNT per board for both, so the primary measure exists |
| Scenarios | 200 draws per board; each draws week one and week two of the next fortnight, with replacement, from the usable past weeks of that board |
| Planning price, cost, fee, reserve | $2.00, $1.25 a day, $0.10 per GB, $5.00. Cutoff off |
| Boards | 10 boards of 20 sites per date, drawn without overlap from the eligible sites by the seeded shuffle (`signal-research-1`) |
| Ties | whatever `research/lib.js` `solve` and `topUp` return today. The specification pins the code by checksum, so the tie-break cannot change afterwards |

Two plans in this project have been called "robust". They are different. This one averages over resampled **demand weeks** at one price. The app's teaching plan averages over **prices** for one demand forecast. The labels in `research/lib.js` now say so.

On ties: the review showed that among plans with identical results through day 14, the day-21 outcome on the teaching boards ranged from 18 to 40 sites online. The primary measure stops at day 14, so it is not affected. The day-21 figures are, and they should be read as "under this tie-break", not as a property of the plan.

### 3.4 The primary measure and what counts as support

Primary measure, unchanged from 1.0: pooled GB served over the 14 funded days, candidate minus equal shares, summed over all 50 boards (5 dates × 10 boards), a missing report counted as no traffic.

1.0 did not say what result would count for or against the candidate. Proposed, to be fixed before the run:

- **No verdict** if any of the five dates is not scored, any date has fewer than 10 boards, the candidate failed on any board, the two arms did not schedule the same HNT on every board, the settings or the source differ from the specification, or the panel was sampled with a different salt. The code enforces each of these and releases no comparative number.
- **Supported on these five dates** only if all of these hold: the primary measure is above zero; the candidate is ahead on at least 4 of the 5 dates; the sign survives removing any one date; and the sign is the same when a missing report is filled with the same weekday from before the decision (`carry`).
- **Not supported** otherwise. Equal shares stays the default.
- These three bullets are a proposal in words. The "no verdict" conditions are coded and tested. The "supported" conditions are **not** coded, because the thresholds are yours to set (question 7). Once set they go into the specification, so they are hashed with everything else.
- Whatever happens, the report gives the number, every per-date figure and every secondary figure. Five dates cannot show that one plan predicts better than another, and the report will not say so.

### 3.5 Missing data

| Case | Rule |
|---|---|
| A site-day with no report inside a scored window | counted as no traffic (primary). `carry` is the one sensitivity check with a like-for-like budget |
| Leaving a site out (`drop`) | reported, but it removes the site's grant too, so budgets differ. The report marks it and gives no equal-budget reading |
| A scored day with no verified usage source | the date is not scored. No verdict |
| A decision date missing from the data | no verdict. No other date takes its place |
| One of October 5, November 2, November 30 cannot be followed to day 21 | shown as missing. Its neighbour is not promoted |
| March 29, 2026 | has usage, has no payments file. Its usage is kept. Payments are unknown that day, never zero |
| Two different amounts for one hotspot at the same instant | the build stops, whatever order the rows come in. There are none in the 304 development days |

Every rule uses one cohort, built once (`walkforward.js`, `cohort`), for traffic, site-days and the day-21 follow-up alike.

### 3.6 One calendar

`research/calendar.js` `MANIFEST` is the only list of dates. The harness no longer steps through a panel to find its own on real history.

- 17 development dates, 14 days apart, from 2026-02-09 to 2026-09-21
- 2 of them exposed: 2026-09-07 and 2026-09-21 (their scored days are the teaching boards). Run, but reported apart
- 5 reserved dates: 2026-10-05, 10-19, 11-02, 11-16, 11-30
- 3 independent day-21 windows: October 5 to 25, November 2 to 22, November 30 to December 20

Before the review the harness started at January 30, scored 14 windows and held back 3 relative ones. That disagreed with the protocol's own table.

### 3.7 What a decision is bound to

A frozen decision's hash now covers: the eligible roster, the boards, every plan, the newest history day, and a fingerprint of **every daily value** the board's plans could use. Swapping 21 GB and 19 GB between two days used to leave the hash unchanged. A lock or a run also records the full settings, the source (pinned snapshots, generation, salt fingerprint) and the code. Scoring under a different cost or price, from a different generation, or over a changed past is refused.

### 3.8 Kept out of this evaluation

- Results at the HNT prices that actually held each day. No daily price reaches the scoring code. A path for it would need a unit, an availability rule and a rule for when an installment converts. Not built.
- Grants promised in dollars, and costs or reserves that differ by site. Rehearsed on the teaching boards only (`separation.js`), not part of the reserved run.
- The four fixed price scenarios other than $2.00, except the one declared what-if at $1.00, which is reported beside the primary measure and never in its place.

1.0 lists some of these under "reported beside". The proposal is to say plainly that they are not in the first run.

### 3.9 Reporting gaps

The approved definition of a gap does not change. Three things about how gaps are **counted up** do:

- Monthly risk uses one cohort fixed before the month (a report in the 28 days before it, all 28 verified), without sites already 14 days into a silence. Each site counts once. Repeat gaps are counted apart.
- A share of earlier traffic uses the same 28 days for both halves and is always between 0 and 100%, or undefined when the baseline carried nothing. The old code could return 200%.
- A return rate is taken only over gaps whose whole 28-day follow-up could be watched. The old code counted a gap that returned early and left out its slower neighbours, which reported 100% on a two-site example with one day of follow-up.

1.0 §3 describes the old summaries, so this is a change to 1.0 and needs approval too. The study has still not been run on real history.

## 4. Decisions that are Richard's

Each is a scientific choice, not an engineering one. A recommendation is given, with the reason.

1. **Keep the reserved block, or replace it?** The five dates were downloaded before a lock (D1). They are sealed and undecoded. *Recommendation: keep them, with D1 and D2 printed at the top of the final report.* Nothing newer is long enough to replace them, and what leaked is file sizes, not outcomes.
2. **The clock.** One buffer day (*t*−2). *Recommended.* It covers every one of the 4.4 million development reports. The margin is not large: on September 17 the whole batch arrived 19.7 hours late, 4.2 hours before the midnight that buffer 1 relies on. If a batch in the reserved block is more than 24 hours late, that date's newest history day is missing for every site, the date has no eligible sites, and under 3.4 the run has no verdict. That outcome should be accepted in advance, not repaired afterwards. The alternative, deciding later on day *t* instead of at midnight, would need a cutoff hour chosen from the same data.
3. **Which eight weeks.** The proposal reads the freshest weekday-aligned days (*t*−57 to *t*−2). The alternative is eight whole calendar weeks ending at *t*−8 (*t*−63 to *t*−8): simpler to say, a week staler. *Recommendation: the freshest.*
4. **Thin scenario sets.** A past week is usable for a board only if all 20 of its sites reported all 7 days. On every development date at least one of the 10 boards had only **2** usable weeks; the best had 4 to 8. With 2 weeks there are only 4 possible futures, and the "scenario" plan is close to the plain forecast plan. Options: accept it and report the count; require a minimum number of usable weeks per board; or require the 56-day history for eligibility (a smaller, steadier cohort). *No recommendation without looking at development scores, which has not been authorised. This is the most important open question.*
5. **Attrition.** About 16,000 to 19,000 sites have some report in the 14 days and about 10,000 to 12,000 have all of them. The study describes the steadier 60%. Say so in the report, or change eligibility. *Recommendation: say so.*
6. **The candidate.** `robust+topup`, as the reviewer suggested. 1.0 named no single candidate. If you had one in mind earlier, that commitment comes first.
7. **The support conditions in 3.4.** In particular "4 of 5 dates" and the `carry` check. Stricter or looser is your call. They must be fixed before the run.
8. **Day 21.** Keep it secondary and read under the pinned tie-break (proposed), or define a day-21-aware tie-break first. The second would be a new method and should be tried on development dates only.
9. **May the development walk-forward run?** Scoring plans on the 15 unexposed development dates is what development data is for, and items 4 and 6 are hard to settle without it. It has not been run. It needs your go-ahead, and the clock in item 2.
10. **May the gap study run on the development days?** The definition is approved; the run is not.
11. **The sampling salt.** The private salt decides every site's alias and so which sites share a board. Changing it changes the sample (39 of 200 sites in common in the reviewer's test). It should be created once, backed up privately, and its fingerprint written into the specification before approval. The counts in this draft used a separate throwaway salt (`.cache/qa/qa-only.salt`), so the real one does not exist yet.

## 5. If approved

In this order, and nothing before step 1:

1. Richard answers the eleven questions. The answers go into this file, dated.
2. `protocol-2.json` and `PROTOCOL-2.md` are written from it. 1.0 stays in the repository unchanged. A new checksum is pinned in a test.
3. The salt is created and its fingerprint recorded.
4. If item 9 is approved: the development walk-forward runs, and any change it prompts is made now.
5. `node research/evaluate.js spec <fingerprint>` prints the final specification. Richard reviews it. Its checksum is added to `APPROVED` in `research/evaluate.js`, in its own commit.
6. The rehearsal is run once more on a made-up panel with that exact specification.
7. Only then: the sealed days are checked against their checksums, decoded, exported, and `sequence()` is run once. Its journal is kept.

## 6. What the rehearsal shows today

```
node research/evaluate.js rehearse
```

On a made-up panel (420 invented sites, August 3 to December 20, 2026): five decisions in date order, each with history ending two days before it; five outcomes read only after the fifth decision was frozen; 50 of 50 boards; a journal in which every entry carries the hash of the one before. The number it prints is about invented sites and means nothing about Helium.

The same runner handed a real panel writes one journal entry and stops: "The reserved outcomes stay closed: this specification has not been approved. Nothing was read." (`tests/review.test.js`, "closed by default").
