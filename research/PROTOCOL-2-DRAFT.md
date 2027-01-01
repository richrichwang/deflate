# Protocol 2, draft

**Version 2.1-draft. DRAFT. Not approved. Not in force.** Written 2026-12-30 from Richard's eleven decisions of that day, revised the same day (list below). Protocol 1.0 ([`PROTOCOL.md`](PROTOCOL.md), [`protocol.json`](protocol.json), sha256 `c5784579…5efd`) is unchanged. Every departure from it is in [`DEVIATIONS.md`](DEVIATIONS.md). The same rules as data: [`protocol-2.draft.json`](protocol-2.draft.json). The earlier proposal, [`PROTOCOL-AMENDMENT-DRAFT.md`](PROTOCOL-AMENDMENT-DRAFT.md), is kept as it was written.

## Changes since 2.0-draft (2026-12-30)

Wording and custody only. No setting, date, method, price, tie rule or pin was changed, and no result was used to make these edits.

1. **Version label.** 2.0-draft becomes 2.1-draft. A report made under this draft names it ("2.1-draft, not approved") and never calls itself protocol 1.0. Protocol 1.0 is named as the preserved original.
2. **Eligibility, stated exactly.** A report visible for every day t−15 to t−2 **and** more than zero bytes over those 14 days. 2.0-draft left out the second half. The code has always applied both (DEVIATIONS.md, D9).
3. **The clock, stated exactly.** Decision at 00:00 UTC on day t. 57 elapsed days including one buffer day. 56 verified usage days, t−57 to t−2.
4. **Source custody.** The decoder of the sealed files now exists ([`pipeline/decode.py`](../pipeline/decode.py)). It has been built and tested on invented files only. A real panel must carry its custody record, and the run checks a receipt computed from that record.
5. **What the specification binds.** Also the Python steps, the price and comparison code and the files they load.
6. **Recovery.** The run record is reserved before the sealed files are decoded. The result is saved and checked before the run is marked complete. A retry is found by its own dated link.

Editing this draft changes the specification checksum, as it should: there is still no approval, and any approval must name the text as it stands.

## Read this first

This study is **a reserved retrospective replay with an acquisition deviation**. It does not claim to follow protocol 1.0.

- Helium's files for October 5 to December 20, 2026 have been on this computer, byte for byte, since 2026-12-29. That was before any lock (D1).
- File sizes for the reserved months were printed that day (D2).
- A checksum shows a file is the same file. It does not show that nobody opened it.
- The outcomes of the September 7 and September 21 decision dates were seen before any protocol existed. They are scored nowhere.
- On 2026-12-30 the development comparison below was run. Its outcomes are known to Richard and to the model that wrote the method (D5). The method was fixed before those scores. Any change made to it after that date is made with those outcomes known, and has to be written down as such.
- As far as the saved logs show, no value from a reserved day has been read. The logs cannot prove that nothing was.

## The eleven decisions

1. **Reserved dates.** The five dates stay: October 5 and 19, November 2, 16 and 30, 2026. Protocol 1.0's text stays. D1, D2 and D3 stay on record. If comparative outcomes ever reach whoever chooses the method, that is recorded and the affected results are exploratory.
2. **The clock.** A decision is made at 00:00 UTC on day t. It needs 57 elapsed days before day t (t−57 to t−1). One of them is the buffer day, t−1, which is never read: at 00:00 UTC its reports are not yet all in. The other 56 are the usage days, t−57 to t−2, and every one of them must have a verified usage source. The newest day used is t−2. Eligibility looks at t−15 to t−2, as known at the cutoff. A late report is never moved backward. A day with no verified source and a single missing report are different things and are counted apart. Every study on this data is a revised-history replay.
3. **Lookback.** The freshest eight weekday-aligned weeks, t−57 to t−2. The first inputs are December 14, 2025 for February 9 and August 9, 2026 for October 5. Each target weekday is forecast from the newest visible day with the same weekday: the first Monday from the last visible Monday, the Sunday from t−8. A run checks that all 57 days are present and that the usage source was verified on every lookback day. If not, it is refused.
4. **Thin boards are kept.** A board with k jointly complete past weeks (2 to 8) plans over every ordered pair of them, k×k pairs, each once, equal weight. One allocation is solved on the summed table. Grants are the same in every scenario. The older 200-random-draw version (`robust+topup`) is shown only as a labelled development comparison. Reports say how many boards have each k, their share of demand and what they add to the difference.
5. **Eligibility.** A site is eligible on day t when a report was visible at the cutoff for every one of the 14 days t−15 to t−2 **and** those 14 days add up to more than zero bytes. A site with 14 visible reports of zero bytes is complete but not eligible. On the development plan: 172,905 complete site-dates, 172,464 eligible, 441 complete all-zero site-dates left out. Ten disjoint boards of 20 per date. Reports show the attrition and the population each date samples from.
6. **One challenger.** `exact+topup` (decision 4, then leftover HNT handed one at a time to the least-funded site) against equal shares. Both schedule exactly 100 whole HNT per board. "No grants" and the hindsight bound are references. Money: $2 a token, $1.25 a day cost, $5 reserve, $0.10 a GB, **an explicitly hypothetical fixed-price model**. $1 is a secondary check and is not a worst case. Equal shares stays the provisional default.
7. **Support**, on the five reserved dates only. All of: complete prespecified paired data; pooled bytes above zero; at least four dates above zero; above zero without any one date; pooled carry result above zero. A tie is not a win. Anything invalid (source, pair, setting, identity, check, carry) gives no verdict and no comparison. Complete but failing is "not supported". Passing is "supported on these five dates under these assumptions". Development dates use the same arithmetic and never those labels.
8. **Day 21 is secondary.** Read on October 5, November 2 and November 30, whose windows do not overlap. All five are shown with the overlap labelled. A missing secondary figure stays missing. Tie rules are written below, before any score.
9. **Development comparison.** Fifteen dates, February 9 to August 24, 2026, every 14 days, as an explicit list. September 7 and 21 are not scored. August 24's day-21 follow-up runs into September 7 to 13 and is left out of the clean day-21 subset.
10. **Reporting gaps.** Development days only. Fixed pre-month cohort, unique incidents, one baseline denominator. A month has a rate only if it could be watched to the end. Otherwise it is "incomplete", never zero. Silence is not called a closure.
11. **Sampling identity.** The private salt was made once on 2026-12-30 with the project's generator, before any development score. Its fingerprint is `a0aa486f609b3ad5`. The salt is in the private cache with one verified private copy outside the repository, and is written nowhere else. The QA salt is a different one. The sample is not redrawn.

## Tie rules

Written before any real score. The code that applies them is pinned by checksum and the checksum of this text is in every specification.

1. Sites on a board are kept in the plain text order of their aliases. An alias comes from the private salt, so the order is fixed by the sample and by nothing in the traffic.
2. Boards for a date are drawn by a seeded shuffle of that date's eligible aliases, then cut into consecutive groups of twenty.
3. The solver takes the plan that serves the most forecast traffic. Among equal plans it takes the one that schedules the least HNT, then the one with the most sites online on day 14, then the one that gives the highest alias the least, then the next highest, and so on.
4. Leftover HNT is handed out one at a time to the site holding the least so far. Among equals the lowest alias goes first.
5. Equal shares splits the budget in whole HNT. A remainder goes to the largest fractions, lowest alias first.
6. A tie on the forecast is not a tie in what happens. Two plans that tie on forecast traffic can serve different amounts in the 14 scored days and leave different numbers online on day 21. Every figure is "under these tie rules".

## What an approval is, and what it covers

A **specification** is one block of data with a checksum. It holds: the candidate and baseline; the five dates; every setting; the checksum of protocol 1.0 and of this draft's data file; one checksum over every file that can change an outcome between Helium's sealed files and the released report (the Python steps `source`, `ingest`, `history`, `panel`, `authorize`, `seal`, `decode`; the research code `lib`, `walkforward`, `evaluate`, `confirm`, `paired`, `separation`, `calendar`, `price`, `compare`, `prices`, `development`, `fixtures`; and the model files `engine`, `planner`, `funding`); the tie rules; the sampling fingerprint; and the data it may be run on (the two pinned snapshot IDs, their generation name, the file format, and the checksum of the sealed-file ledger).

An **approval** is a separate record in [`approvals.json`](approvals.json): which specification, who, and when. That file is not covered by any checksum, so recording an approval cannot change the thing approved. **It is empty.**

Before any reserved day is listed, opened or decoded, two checks must pass. The Python check ([`pipeline/authorize.py`](../pipeline/authorize.py)) stands in front of the files. The JavaScript check (`E.preflight`) stands in front of the run. Each rebuilds the specification from what is on this computer today and compares. An edit to the method, the settings, the dates, the pins or the sealed ledger after approval closes both again. `node research/evaluate.js spec` prints the full list of bound files. What is deliberately not bound, and why, is `NOT_COVERED` in [`evaluate.js`](evaluate.js).

**Where the data comes from.** The sealed files are opened by one step, [`pipeline/decode.py`](../pipeline/decode.py), once, under an authorization. It checks every file against the ledger before it reads a row, and the ledger against the checksum this specification pins. The panel it writes carries a custody record: the specification, the run record, the checksum of the ledger file, every sealed file with the checksum of the bytes that were parsed, the fingerprint of the salt and the checksum of each Python step. The run recomputes the receipt from that list. A checksum that a panel merely claims is not read.

The run happens **once** ([`confirm.js`](confirm.js)). It creates a run record that cannot be created twice, and it creates it before the sealed files are decoded. It writes each step to the record as it happens, freezes all five decisions and the list of boards before reading any outcome, and releases either the full comparison or no comparative number at all. The result, or the decision to withhold it, is saved and read back before the record is marked complete, so a crash at the end loses nothing: the saved bytes are returned later with no rescoring. A refusal uses nothing up. A run that stops part-way is interrupted. It is never resumed and never repeated automatically. A retry needs a new dated approval entry that names the last entry of the interrupted record, and it is found by that link alone.

## How the reserved run would be started

**Do not run these. Nothing is approved.** Every step below has been built and tested on invented files only (`node research/rehearsal.js` runs all of them in a temporary folder). None has been run on the real block.

1. Richard reads this draft and `node research/evaluate.js spec a0aa486f609b3ad5`, which prints the specification and its checksum.
2. Richard adds one entry to `research/approvals.json`, in a commit of its own: `{"spec": "<checksum>", "actor": "Richard Wang", "date": "<date>"}`.
3. The run record is reserved: `reserve(spec, {authorization})` in [`confirm.js`](confirm.js). It returns the record, the hash of its first entry and a one-time token.
4. The sealed files are decoded under that record: `python pipeline/decode.py --spec <checksum> --phrase "<phrase>" --reservation <record>`. This passes `authorize.grant` first, and writes the panel inside the private cache.
5. `confirm(panel, spec, {authorization, reservation})` runs it once and saves the result.

There is no single command for steps 3 to 5 on the real block yet. That is deliberate until the steps have been reviewed.

## What the development comparison showed (2026-12-30)

Full tables: [`reports/2026-12-30-development.md`](reports/2026-12-30-development.md), plan written first: [`reports/2026-12-30-development-plan.md`](reports/2026-12-30-development-plan.md), prices: [`reports/2026-12-30-development-prices.md`](reports/2026-12-30-development-prices.md), gaps: [`reports/2026-12-30-gap-study.md`](reports/2026-12-30-gap-study.md).

Traffic, reports and prices are measured. Which sites stay online, and so what is served, is simulated by the project's model.

- **Primary, at the fixed $2:** the candidate served 2,153 GB more than equal shares over 150 boards (99.54% of demand against 98.75%). Ahead on 15 of 15 dates. Carry: +2,280 GB.
- **At a fixed $1, same plans:** 2,088 GB **less** than equal shares.
- **At each day's recorded price, same plans:** 1,413 GB **less**, behind on 13 of 14 dates (one date has no price for March 29).
- **After the grants stop:** on the seven clean periods the candidate has 3.97 sites online on day 21 against 4.80, and serves 1,967 GB less in week three. Its 14-day gain on those same periods is 1,101 GB. Over 21 days it is behind.
- **HNT actually paid:** both schedule 15,000. Equal shares paid 13,329 (payments stop when a site goes offline). The candidate paid 14,906.
- **Exact pairs against random draws:** 19 GB apart. The exact count changed almost nothing.
- **Thin boards:** 64 of 150 boards had only two usable past weeks. They hold 47% of the demand.

## Open points for Richard

- **The price.** Decision 6 keeps $2 as a hypothetical. Every recorded development day is below $2, and at recorded prices the candidate is behind. This draft does not change the price or the method in response. Whether the reserved run is still worth making at $2 is Richard's call.
- **A lookback day with no verified source** refuses the whole run. That is this draft's reading of "test actual source coverage".
- **A retry after an interrupted run** needs a new dated approval entry that names the interrupted record. That design is this draft's. So is the rule that a decode which stops part-way is not repeated without such a retry.
- **A sealed file that fails a content check** (for example one payment listed twice) makes that table unknown for that day, as on the development path. It does not stop the decode. The run then withholds any date it cannot score.
- **A month's return rate** does not need the 28-day baseline, so January 2026 has one while its risk does not.
- **The price figure** is read as dollars per HNT with 8 decimal places. It has not been checked against an outside source.
- **The Python check** needs Node on the computer, because it rebuilds the specification with it.
