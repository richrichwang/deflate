# Deflate research: can you decide in advance?

The game's flexible planner finds the best grants for 14 days it has already seen. That is hindsight. This folder asks the harder question: **if the grants are fixed before the 14 days happen, does a clever plan still beat simply giving every site the same amount?**

The app serves static artifacts. The offline exhibit generator in [tools](../tools/build_findings.py) reads selected aggregate fields to make [Findings](../dist/findings.html). The week-three teaching replay uses dist/weekthree.json. Neither screen needs raw research inputs.

**Start with the [development comparison](reports/2026-12-30-development.md), [price diagnostic](reports/2026-12-30-development-prices.md), [gap study](reports/2026-12-30-gap-study.md) and [review](../tools/review/README.md).** The first-generation fixture commands below are supporting context. Do not use this reference as approval to access new data or run the reserved study.

## Run it

```sh
node research/run.js
```

That writes `research/reports/<today>-validation.md` (tables to read) and `.json` (every number). The run takes about five seconds and gives the same output every time.

| Command | What it runs |
|---|---|
| `node research/run.js price` | The price experiment only |
| `node research/run.js diagnostic` | The teaching diagnostic only |
| `node research/run.js walkforward` | The walk-forward benchmark on made-up panels |
| `node --test tests/research.test.js` | The checks for all of the above |

A second command, added later, takes the first results apart:

```sh
node research/study.js
```

It writes `research/reports/<today>-study.md` and `.json` in about three seconds. Neither command overwrites a report that already exists with different contents. Pass `--date`, `--out` or `--force`.

| Command | What it runs |
|---|---|
| `node research/study.js separation` | Hindsight against forecast on the same days, grants stopping after day 14, and the modelling assumptions |
| `node research/study.js design` | The study-design checks on a made-up panel with corrections |
| `node research/study.js gaps` | The reporting-gap method on a made-up panel |
| `node research/study.js pilot` | The totals from the two-day pilot, if `pipeline/pilot.json` exists |
| `node research/calendar.js --measured` | Which evaluation windows exist in the date range the pilot found |
| `node research/evaluate.js spec [fingerprint]` | The proposed specification for the reserved run, as data with its checksum. A draft: nothing is approved |
| `node research/development.js rehearse` | Both steps of the development comparison on a made-up panel |
| `node research/development.js plan --panel <private panel>` | Step 1 on development days: the configuration, the fifteen dates and the board counts, written down before anything is scored |
| `node research/development.js run --panel <private panel> --plan <plan file>` | Step 2: the paired comparison. Refuses unless the panel, the code and the boards match the plan file |
| `node research/prices.js --panel <private panel>` | A development-only diagnostic: the same frozen plans replayed at each day's recorded HNT price |
| `node research/study.js gaps --panel <private panel> --run-on-history` | The reporting-gap study on development days. A month that could not be watched to the end is marked incomplete |
| `node research/evaluate.js rehearse` | The runner of the reserved run, start to finish, on a made-up panel that follows the real calendar |
| `node research/qa.js --panel <private panel>` | Development days only: when reports arrive and how many sites each decision date could use. No plan, no score |
| `node research/run.js --buffer 1` | The made-up benchmark under the proposed clock (history ends two days before the decision) |
| `node research/weekthree.js` | Checks that `dist/weekthree.json` matches what the code computes. `--write` rewrites it |
| `node --test tests/separation.test.js tests/design.test.js tests/evaluate.test.js tests/review.test.js tests/review2.test.js tests/confirm.test.js tests/development.test.js tests/prices.test.js tests/gapwindow.test.js` | The checks for these |

### Since the second review (2026-12-30)

- **Draft of protocol 2:** [`PROTOCOL-2-DRAFT.md`](PROTOCOL-2-DRAFT.md) and [`protocol-2.draft.json`](protocol-2.draft.json). Not approved. Protocol 1.0 is unchanged, and [`DEVIATIONS.md`](DEVIATIONS.md) now runs to D7.
- **One scorer.** [`paired.js`](paired.js) adds whole bytes per date and decides every date win on pooled GB. `walkforward.js`, `evaluate.js`, `development.js`, `run.js` and `study.js` all use it. An average of board percentages is shown beside it and decides nothing.
- **`exact+topup`.** Every ordered pair of a board's usable past weeks, once each. The 200-random-draw `robust+topup` is kept as a labelled comparison.
- **Approvals** live in [`approvals.json`](approvals.json), outside the files a specification's checksum covers. It is empty.
- **The reserved run** would go through [`confirm.js`](confirm.js): every check before any day is opened, then one run with a receipt. It refuses today because nothing is approved.
- **Development results** (measured traffic, simulated outcomes): [`reports/2026-12-30-development.md`](reports/2026-12-30-development.md). The plan file beside it was written first.

The original [protocol](PROTOCOL.md) remains unchanged. Historical development results and gap results are available. [Protocol 2](PROTOCOL-2-DRAFT.md) is a draft. Review the [deviations](DEVIATIONS.md) before interpreting these data. The reserved outcomes remain outside this package.

### After the review of 2026-12-29

An independent review found that protocol 1.0 could not be carried out as written. The short version:

- **The clock.** 1.0 decides at midnight from the day that just ended. Helium's reports for a day arrive 1 to 20 hours after it ends, so on real data that rule finds no eligible site on any date. [`reports/2026-12-30-development-qa.md`](reports/2026-12-30-development-qa.md) has the counts. The harness now takes a `buffer` (how many of the newest days to leave out). `buffer: 0` is 1.0 and is still the default. `buffer: 1` is the proposal.
- **The lock.** A lock used to cover totals. Two different histories with the same totals had the same lock. It now covers every daily value a plan could use, the settings, the source and the roster.
- **The run.** Locking all five decisions before reading any outcome is impossible, because the second decision's history is the first one's outcome. The reserved run is now two stages: freeze the rule (`specFor`), then let one program apply it in date order and release nothing unless every date is complete (`sequence`). It is closed: no specification is approved.
- **The calendar.** One explicit list of dates in `calendar.js` (`MANIFEST`). A real panel is refused without it.
- **No quiet zeros.** A date with no usable comparison, a board that could not be filled, a plan that failed on one board, or unequal budgets now stop the comparison and say why.
- **Gap counts.** Monthly risk uses a fixed cohort and counts each site once. Shares stay between 0 and 100%. A return rate uses only gaps that could be followed for all 28 days.

1.0 is unchanged. What was done that 1.0 did not allow is in [`DEVIATIONS.md`](DEVIATIONS.md). What is proposed instead, and the eleven choices that are Richard's, are in [`PROTOCOL-AMENDMENT-DRAFT.md`](PROTOCOL-AMENDMENT-DRAFT.md). The tests written for the review are `tests/review.test.js` and `pipeline/test_review.py`.

## The three parts, and why they are kept apart

| Part | What is known in advance | What is uncertain | Evidence it gives |
|---|---|---|---|
| 1. Price experiment | Demand (the 14 visible days) | HNT price | Real boards, but demand is known, so it says nothing about forecasting |
| 2. Teaching diagnostic | September 7–13 only | Demand on September 14–27 | Real boards, one decision, cohort chosen in hindsight. Exploratory |
| 3. Walk-forward benchmark | Past reports as of the cutoff | Demand over the next 14 days | The initial fixture rehearsal is below. A separate historical development report is linked above. |

## The rules, written down before any result

These were fixed in the code before the first run, and have not been changed since.

**Money model.** The app's own: $5.00 starting cash, $1.25 daily cost, $0.10 per GB, 14 equal installments, a site that cannot pay one morning closes for good. Every figure comes from `runSite` in `dist/engine.js` and every optimum from `solve` in `dist/planner.js`. There is no second copy of the arithmetic.

**Budget.** 100 HNT over 20 sites. The limit is on HNT *scheduled*. HNT *paid* can be lower, because a closed site stops receiving installments.

**Price.** $2.00 per HNT for planning and for scoring, the same for every policy. The payout cutoff is off.

**Whole HNT only.** Every policy hands out whole HNT, so all of them choose from the same set of possible plans and the hindsight bound applies to each. The app's two by-traffic rules use fractions of an HNT; here they are rounded with largest remainders (no site moves by a full HNT).

**Decision day and cohort.** A decision on day *t* sees only reports that had arrived before day *t*. A site is eligible if it has a known value on each of the previous 14 days and some traffic among them. Boards are random draws of 20 eligible sites, seeded. **Nothing after day *t* is used to choose sites.** A site that later goes quiet or stops reporting stays in.

**Site-day outcome.** Scoring uses the reported bytes for each of the next 14 days. A site-day with no report is scored as no recorded traffic and counted. The site is not assumed to have shut down: it keeps paying its cost while it has cash. **This project does not define "quitting".** Fourteen silent days, or a missing data file, is not proof an operator left.

**Original synthetic fixture windows.** The early rehearsal uses 14-day steps with a separate final block. The active research calendar and the reserved study follow the later protocol documents.

**Main comparison.** Each policy against equal shares, on the same board and the same realized days (a paired difference), in GB and in percentage points of traffic served.

**Unusable periods.** If any of the 14 history days has no verified source, no decision is made. If any of the 14 scored days has no verified source, the window is not scored. Both are counted and listed.

### The policies

| Name | How it chooses |
|---|---|
| No grants | Nothing |
| Equal shares | 5 HNT each |
| By trailing traffic | In proportion to the last 14 days |
| By trailing traffic, capped | The same, with no site above 15 HNT |
| Five grants of 20 | The five sites the forecast says gain most |
| Flexible, forecast | The exact optimizer, run on a forecast in which each weekday repeats last week |
| Flexible, scenario average | The exact optimizer, run once on the average of many resampled futures |
| …leftovers spread | Either flexible plan, then unspent HNT handed out one at a time to whichever site has least (ties by ID). Reported separately |
| Hindsight bound | The best plan for the days that actually happened. Not a policy. It marks the ceiling |

### How the scenario average works

1. Take the past weeks (up to 8) in which every site on the board reported all seven days.
2. Build a possible future by drawing a past week for week one and another for week two. One draw moves all 20 sites together, so weekday patterns and network-wide swings survive. 200 draws, seeded.
3. For each site and each grant from 0 to 100, add up the bytes served across all the futures.
4. Run the optimizer **once** on that table. Maximizing the sum is the same as maximizing the average.

Step 4 is the whole idea. Solving each future separately and averaging the plans would be hindsight 200 times over. Here there is one plan, chosen before any future is known.

The price experiment uses the same trick with prices in place of weeks.

## What came out

Full tables: [reports/2026-12-29-validation.md](reports/2026-12-29-validation.md).

### 1. Price experiment (real boards, known demand)

**Round 4, Underdogs.** The best plan at $2.00 gives fifteen sites exactly 6 HNT each (plus 7 to one and 3 to another) and serves 91.64% with 16 online. Replayed at $1.75 it serves 64.15% with **one** site online.

Why: these sites earn only about 5 to 8 cents a day in fees against a $1.25 cost, so the grant is paying nearly the whole bill. Six HNT is the smallest grant that lasts 14 days at $2.00, and it lasts with between 2 and 52 cents to spare. At $1.75 each installment is 10.7 cents smaller, $1.50 less over the fortnight, which is more than any site's spare cash. All fifteen run dry on day 11 or 12. Each would have needed 7 HNT. The optimizer spent exactly enough and no more, so a 12.5% price drop broke almost every grant at once.

**One plan for both prices** (7 HNT to ten sites, 6 to five) serves 87.35% with 15 online at $2.00 and 84.01% with 10 online at $1.75. It gives up 4.3 points if the price holds to gain 19.9 points if it falls. These match the independent reference figures.

**All six boards, five price sets (30 cases).** Against equal shares, on average traffic across the prices in each set:

| Plan | Ahead | Level | Behind | Average gap |
|---|---|---|---|---|
| Best plan at $2.00 | 15 | 0 | 15 | +1.54 pts |
| Best plan at $2.00, leftovers spread | 15 | 10 | 5 | +3.25 pts |
| Best plan at the lowest price | 24 | 4 | 2 | +6.78 pts |
| Best plan for the average | 26 | 4 | 0 | +7.53 pts |

The plain $2.00 optimum is a coin flip against equal shares, and at the worst price in each set it is behind in 19 of 30. Planning for the average was never behind equal shares in these 30 cases.

**Read this carefully.** Demand was known here. This shows that *price* uncertainty can be handled by planning for several prices. It does not show that anything can be forecast. And 30 cases on six boards are not independent.

### 2. Teaching diagnostic (real boards, exploratory)

Planning on September 7–13 and scoring on September 14–27 at $2.00:

- **Equal shares beats the flexible forecast plan on five of six boards.** Middle mile: 92.08% equal, 80.41% flexible. The exception is Underdogs: 85.79% flexible, 70.55% equal.
- Spreading the leftovers helps: that version is ahead on two boards, level on three and behind on one (Middle mile, where there were no leftovers to spread).
- Rechecked at other prices, flexible is ahead of equal on 4 of 6 boards at $1.50, 1 of 6 at $1.75 and 0 of 6 at $2.50.

**Where equal wins: Middle mile.** One site, Birch, carried half a gigabyte in the planning week, so the forecast plan gave it nothing. Over the next 14 days it carried 52 GB. The flexible plan let it close on day 5 and lost 50.4 GB there. Equal shares had given it 5 HNT and it stayed open throughout. The flexible plan was ahead on 11 other sites, by 16.6 GB in total, and still finished 47.7 GB behind. A plan tuned tightly to a forecast has no cover for a surprise. An equal split is a kind of insurance.

**Where flexibility wins: Underdogs.** Traffic is so low that 5 HNT saves nobody: under equal shares every site closes by day 12. The flexible plan gives 6 or 7 HNT to sixteen sites and keeps 15 open to the end. It still guessed wrong on four sites and lost 16.1 GB there, but gained 40.6 GB on the rest. When an equal split leaves every site just short, spreading it evenly is the worst option.

This is a negative result for the simple forecast-then-optimize approach, and it is reported as one.

### 3. Walk-forward benchmark (SIMULATED)

This subsection describes the earlier three synthetic panels. The December 30 development results use recorded historical inputs and a simulated cash ledger.

On those panels equal shares already served about 99% of traffic, leaving little to gain. The scenario-average plan finished between 0.2 and 1.1 points ahead of equal shares; the forecast-only plan between 1.2 behind and 0.8 ahead. Rewriting every future record moved 0 of 27 decisions.

### 4. Hindsight, forecasting and persistence, taken apart

The first report compared a hindsight plan on September 7–20 with a forecast plan on September 14–27. Different days, so the two could not be compared directly. `study.js` scores both on the same days (September 14–27) across the five price sets, 30 cases in all.

| Plan (100 HNT, scored September 14–27) | Mean traffic served | At the lowest price | Ahead / level / behind equal shares |
|---|---|---|---|
| Equal shares | 86.49% | 78.35% | – |
| Best plan with hindsight, several prices | 93.54% | 91.23% | 25 / 5 / 0 |
| Same method on last week's forecast | 84.03% | 80.09% | 7 / 0 / 23 |
| Forecast plan, leftovers spread | 85.94% | 82.50% | 7 / 9 / 14 |

The method is the same in rows two and three. Only the information changed, and the result went from ahead of equal shares to behind it. Five of the forecast plan's seven wins are one board, Underdogs.

**Where the loss came from (exploratory).** With leftovers spread, the forecast plan served 7,259.92 GB against 7,307.87 for equal shares, both scheduling 600 HNT. Two sites account for more than the whole difference. Birch was forecast at 1 GB and carried 52, so it was given nothing. Ember was forecast high enough to pay its own way, came in lower, and ran out of cash on 1 HNT. The other 118 sites together did 36.47 GB better than under equal shares. A forecast can underfund a site by expecting too little traffic or by expecting too much.

**Three experiments, not one.** The original replay plans and scores September 7–20. The hindsight row plans and scores September 14–27. The forecast row plans on September 7–13 and scores September 14–27. A figure from one must not be quoted under another: the Middle mile, set C example of 87.50% against 82.60% belongs to the original replay. On the forecast comparison the same board and set give 72.28% against 69.04% at $2.00 and 61.22% against 66.84% at $1.50.

**When grants stop.** One run from September 7 for 21 days at $2, grants paid for 14 days and nothing after. Sites online, of 120:

| Plan | HNT scheduled | Day 14 | Day 15 | Day 21 |
|---|---|---|---|---|
| No grants | 0 | 16 | 16 | 13 |
| Equal shares | 600 | 70 | 65 | 29 |
| Most traffic in the first 14 days | 467 | 108 | 71 | 17 |
| The same, leftovers spread | 600 | 108 | 80 | 28 |

The plan that looks best on day 14 gives each site just enough to reach day 14. A week later it has fewer sites online than equal shares. Being online on day 21 does not show a site pays for itself either: it shows the cash lasted 21 days.

**Assumptions.** Whole-HNT grants are a rule of the game. In tenths of an HNT, Middle mile can keep 18 sites online for 95.5 HNT; in whole HNT 18 is out of reach. The smallest grant each site needs was worked out a second way, with a formula, and agrees with the ledger in every case tried.

These are the same six boards, chosen with knowledge of all 21 days. They are not independent trials and not a holdout.

## What this does and does not show

- **Measured, on real frozen data:** parts 1 and 2. Six boards, one three-week span, sites chosen with knowledge of the future. Enough to teach from. Not enough to generalize.
- **Simulated:** part 3. The numbers are invented.
- The measured development experiment is exploratory. No reserved score, future guarantee or causal result is available.
- **Nothing was tuned to the six boards.** Price sets, policies, seeds and fixture settings were fixed before the first run.
- The hindsight bound is a yardstick. No policy can reach it without seeing the future.
- Scenario survival is strict: a site counts as online only if it is online in every scenario. It affects tie-breaks only.
- With few past weeks the resampling has few distinct futures (*k* weeks give *k*² pairs).
- The rough 95% range treats periods as interchangeable. With four periods it is a guide, nothing firmer.
- Grants here change nothing in the real world. There is no operator response, no coverage, no causation and no forecast of returns.

## Files

| File | Job |
|---|---|
| `lib.js` | Shared helpers: scenario blending, whole-HNT rules, leftover spreading, seeded random numbers |
| `price.js` | Part 1 |
| `diagnostic.js` | Part 2 |
| `walkforward.js` | Part 3: the as-of copy, cohorts, frozen decisions, scoring, the leak check |
| `fixtures.js` | Made-up panels for part 3 |
| `run.js` | The command and the report writer |
| `separation.js` | Part 4: same-days comparison, grants stopping, whole against tenths, fixed dollars, mixed costs |
| `gaps.js` | Reporting gaps: the proposed definition and the counting |
| `calendar.js` | The evaluation calendar, and `MANIFEST`: the one list of decision dates |
| `qa.js` | Development-only timing and eligibility counts. Makes no plan and scores nothing |
| `weekthree.js` | Works out the figures for the app's week-three replay and checks `dist/weekthree.json` against them |
| `study.js` | The command and report writer for part 4, the design checks, gaps, the calendar and the pilot totals |
| `evaluate.js` | The lock, the measures, the specification, the two-stage runner and its rehearsal. Real history stays closed |
| `protocol.json` | The frozen choices, as the code reads them |
| `PROTOCOL.md` | The same choices in words, version 1.0 |
| `DEVIATIONS.md` | What was done that 1.0 did not allow, with times |
| `PROTOCOL-AMENDMENT-DRAFT.md` | The proposed changes. A draft for Richard. Not in force |
| `reports/` | Dated output |
