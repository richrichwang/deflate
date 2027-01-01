# Protocol for the first historical study

**Version 1.0, frozen 2026-12-29.** Approved by Richard before any history beyond two pilot days was read.

The same choices are in [`protocol.json`](protocol.json), which the code reads. Its checksum is pinned in `tests/evaluate.test.js`, so an edit fails a test on purpose. To change anything: raise the version, add a dated line under "Changes" at the bottom saying what changed and why, and update that checksum. No change is allowed once the reserved outcomes have been opened.

What has and has not happened:

| | Status |
|---|---|
| Real history read | Two pilot days only: 2026-09-07 and 2026-05-02 |
| Reporting-gap study on real history | **Not run. Not yet approved to run.** |
| Reserved evaluation outcomes (October 5 to December 20, 2026) | **Not downloaded. Not opened.** |
| Default recommendation | Equal shares, provisionally |

The study asks two questions:

1. Which groups of hotspots stopped reporting and later returned, and what share of earlier usage did they represent?
2. When grants have to be chosen in advance, how much simulated service does a plan preserve during funding and after payments end, compared with a simple equal split?

Neither answer says what a real grant would cause. Grants here change nothing in the real world.

## 1. What a study may claim about time

A decision made on morning *t* may use only what could be seen that morning.

- The pipeline keeps every usage report it finds for a hotspot and day, with the time Helium **received** it, before it reduces them to the latest one (`pipeline/history.py`, column `reports`).
- A received time is not a publication time. Publication can only be later.
- A value Helium rewrote between two snapshots is invisible inside one snapshot.

What the pilot found (two days, so treat it as a first look):

- Every usage report for a day carried a received time within about ten minutes of the others, 1.3 to 1.6 hours after the day ended. It looks like one daily batch. There were no duplicate or corrected reports on either day.
- Publication times could not be recovered. The catalog lists only the last seven daily snapshots, so the snapshot that first added an old file is no longer named.
- The payments files were written to storage about one hour after each day ended. The usage files for both May 2 and September 7 were written on **September 24, 2026**. The usage table was rewritten or published as a whole that day. Nothing shows when a usage day first became public before then.

So every study on days before late September 2026 is a **revised-history replay**: it shows what the table says now, not what could have been read then. The panel says so itself (`availability: "received"`, `revisionsKept: false`) and the harness prints the label on every result. Whether days after September 24 were written daily, which would make the reserved block closer to a true as-of study, is checked from metadata before the reserved outcomes are opened.

## 2. Who is in the study

Membership is decided from data before the decision day only.

- A site is eligible on day *t* if, as seen that morning, it has a report for each of the last 14 days and carried some traffic in them. This is the game's own rule. A decision is skipped if any of those 14 days has no verified usage source. The 56-day lookback is only used to draw past weeks as possible futures.
- A site is never dropped because later measurements are missing.
- Four things stay separate in the data and in every table: a recorded zero, a site that sent no report, a day whose usage table could not be verified, and a day with no payments table.

**Scoring a day with no report: count it as no traffic.** It is the rule that cannot flatter a plan. Every result is also shown under two others: the same weekday from the week before the decision, and leaving the site out. If the sign of the main comparison changes between rules, the report says the result is not established.

A scored window with any day of unverified usage is not scored. It is listed, not filled in.

## 3. Reporting gaps

Use the phrase "reporting gap". A gap is a run of missing reports. It is not a closure, and no cause is inferred.

| Choice | Approved rule | Sensitivity check |
|---|---|---|
| Gap | 14 calendar days in a row with no usage report from the hotspot, with the usage source verified on every one of those days | 7 days and 28 days |
| Recorded zero | Counts as a report | – |
| Return | Any usage report in the 28 calendar days after the gap qualifies | The next 28 covered days |
| Earlier usage | The 28 days before the silence began | – |
| Groups | no traffic; under 1 GB a day; 1 to 12.5 GB a day; 12.5 GB a day or more | – |

- A day that could not be verified breaks the run. The count of days starts again the next day. One silence is still counted once.
- A site must have reported at least once before the silence.
- **Unknown outcomes.** If no return is seen and any of the 28 follow-up days is past the end of the data or could not be verified, the outcome is unknown. It is left out of the return rate. It is never counted as "not returned".

**How the two follow-up rules differ.** The approved rule watches a fixed window of 28 calendar days. The sensitivity rule skips each unverified day and watches one day longer for each, so its window can be longer than 28 calendar days, it calls fewer outcomes unknown, and it can see a return the approved rule cannot count. On the made-up panel in the report, with one unverified day, 18 of 127 gaps moved from "unknown" to "not returned" and every affected window ran one day longer. The report prints these counts every time.

The report gives, for each threshold: gaps, returned, not returned, unknown, the return rate, days to return, rates by earlier-usage group, the earlier traffic that went silent, and the same figures month by month so a period can be set against comparable earlier ones.

`research/gaps.js` carries the approved definition and still refuses a real panel unless it is told on purpose to run on history. That run is a separate decision.

## 4. The calendar

`node research/calendar.js --measured` prints it.

- Daily usage in the pinned snapshot runs from **December 5, 2025** to December 26, 2026. Payments go back to May 2023.
- May 2, 2026 is present, with usage and payments. The earlier suspicion was wrong.
- Development windows are stepped back from the reserved block: 17 fit, first decision February 9, 2026, last window ending October 4, 2026.
- Two of them, September 7–20 and September 21–October 4, contain days the six teaching boards already used. That leaves **15 development windows that touch no day already seen**.
- These counts assume no usage day is missing inside the span. That is not yet known. One missing day would cost up to 2 windows as the harness runs, or up to 5 if a complete 56-day lookback is required. A metadata-only listing of every day settles it.

## 5. The reserved evaluation block

Everything through October 4, 2026 is development data: rules may be tried on it.

**Reserved: decisions on October 5, October 19, November 2, November 16 and November 30, 2026.** Each is scored on the following 14 days, so the primary outcomes need data through December 13. The 21-day outcomes need data through December 20.

The reservation holds only if two conditions are met, and both are checked before the lock:

1. The source verifiably holds every day from the first lookback day (August 10, 2026) to December 20, 2026.
2. No outcome from October 5 onward has been downloaded or examined. As of this version none has.

Before any outcome is read, `research/evaluate.js` makes a lock. Each decision is made from a copy of the panel that ends the day before it, so the outcomes are not in memory. The lock records the protocol version and checksum, the model version, the five dates and the hash of each decision, which covers the eligible population, the boards, every plan and the forecast inputs. Scoring refuses a lock that was edited, a protocol that changed after the lock, or a real panel that it has not been told to open.

**The seven-day overlap.** Decisions are 14 days apart and the persistence endpoint looks 21 days ahead, so each 21-day window shares its last week with the first week of the next. Those five results are not five independent readings. The day-21 result is therefore headlined on October 5, November 2 and November 30, whose windows share no days. All five are shown beside it, marked as overlapping, and no interval is computed that treats them as independent.

Results at the HNT prices that actually held are reported separately from results at fixed price scenarios, and never averaged together.

## 6. What is measured

**Equal shares stays the provisional default.**

**Primary measure: pooled incremental GB served over the 14 funded days, against equal shares, with identical scheduled HNT.** A plan that schedules less than equal shares has no primary result; its leftovers-spread version does. Comparisons are paired by decision date.

Reported beside it, none of them eligible to become the headline afterwards:

- average board-level traffic share (every board counts the same)
- the worst period
- the outcome at the lowest price scenario ($1.00; scenarios are $2.00, $1.75, $1.50 and $1.00, planning at $2.00)
- HNT actually paid, beside HNT scheduled
- GB served per HNT paid
- sites online on day 14, and site-days
- survival after funding ends: sites online on day 21 and week-three traffic
- hindsight regret: how far the plan is from the best plan for the days that happened
- the primary result with each evaluation date left out in turn
- the gain over no grants; the three missing-day rules; the same plan promised in dollars; costs and reserves that differ by site

**What five periods can support.** Five evaluation periods cannot establish that one plan predicts better than another. The report will say which plan served more on these five dates, by how much, whether that holds with any one date removed, and nothing stronger.

## 7. What is out of scope

No operator response, no coverage, no rerouting, no price forecast, no causal claim. Whole-HNT grants are a rule of the game, not of any network. No new forecasting model is tuned to the six teaching boards.

## Changes

- 2026-12-29, version 1.0. First frozen version. Compared with the proposal of the same day: the gap is counted in consecutive calendar days with every day verified (the proposal skipped unverified days); the return window is 28 calendar days with unverifiable outcomes marked unknown, and the covered-days window became a sensitivity check; the calendar uses the date range the pilot measured; the 21-day endpoint is headlined on the three non-overlapping reserved dates.
