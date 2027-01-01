# Price-sizing experiment: design

Written December 31, 2026, before any code for it existed and before any fixture was run. Status: **design only. Not authorized on real development records. Not a protocol.** Experiment name: `sizing-1`.

## The one question

Under recorded daily prices the planned allocation served 1,412.79 GB less than equal shares on the 14 comparable development dates. At a fixed $2 token the same plans served 1,967.11 GB more. Every recorded daily price was below $2.

**Is the loss under recorded prices explained by sizing the grants for a price that never occurred?**

Two different things happen to a grant, and this experiment separates them:

- **Sizing**: when the plan is made, each site's grant is chosen so that the site can stay open if a token is worth the *planning price*.
- **Valuing**: when the days are replayed, each morning's instalment is worth that morning's *recorded price*.

The development comparison sized at $2 and, in the diagnostic, valued at recorded prices. This experiment changes the sizing price for one arm and nothing else.

## What is held fixed

The decision dates (the same 15 fortnightly dates, February 9 to August 24, 2026), the boards and the order of their sites, the forecast (the seasonal scenarios the planner already uses), the eligibility rule, the clock (decision at 00:00 UTC on day t, newest usable report t-2), the 100 HNT budget in whole HNT, the 14 equal daily instalments, the $1.25 daily cost, the $0.10 fee per GB, the $5 reserve, the closure rule, the tie rules, the missing-report rule (a missing report is scored as no recorded traffic; the site still pays its cost) and the scorer (`research/paired.js` through `research/compare.js`). The ledger is the production ledger, `dist/engine.js` `runSite`, with one price per day.

## The three arms

| Arm | How the grants are sized | How every arm is valued |
|---|---|---|
| Equal shares | 5 HNT to each of the 20 sites. No price is used. | Recorded daily price of each scored day |
| $2 plan | The planned allocation, sized at the fixed $2 planning price. This is the development candidate, unchanged. | the same |
| Last-price plan | The same planner, sized at ONE constant price for the whole plan: the recorded price of day t-2, the last day of the plan's own history. | the same |

There is exactly one new rule. No other price rule (an average, a discount, a quantile, a forecast) is tried, compared or reported. Choosing among rules by their results would be a search, and this experiment is not one.

Only the evaluator sees a price from a scored day. The last-price plan is given one number, the price of day t-2, and nothing later.

## The availability assumption, stated plainly

The price of day t-2 is the median of the price field on that day's payment records. This project has **no evidence of when those records were published**. Using day t-2's price at 00:00 UTC on day t is therefore a **revised-history assumption**, not a demonstrated real-time input. Every output of this experiment carries that sentence at the top. If publication times are later verified, the rule keeps its definition (the newest price demonstrably available by the cutoff) and the day it points at may move earlier; that would be a new version of this design, not an edit.

## Missing values, decided in advance

- A scored day with no recorded price: the date cannot be valued. It is **unavailable for all three arms** and leaves every matched total. (March 29, 2026 has usage and no payment records, so the March 23 date is out.)
- Day t-2 has no recorded price: the last-price plan cannot be sized. The date is **unavailable for that arm and leaves the three-arm matched set**. No older price is carried forward and none is filled in.
- A scored day with no verified usage source, a board without both plans, a plan that does not add up to 100 HNT: the whole run is refused, as in every other comparison.
- Zero paid HNT: GB per paid HNT is reported as "not defined", never as zero.

One matched set is used for every three-arm figure: the dates that all three arms can be sized and valued on. Its size is printed next to every figure.

## What is reported

For each arm, over the one matched set: HNT scheduled, paid and unpaid; dollar value disbursed (each paid instalment at its own day's price); GB served; GB above no grants; GB above no grants per paid HNT; share of demand served; sites open on day 14; site-days open. Contrasts in pooled GB with dates ahead, level and behind: last-price plan minus $2 plan (the sizing effect), last-price plan minus equal shares, $2 plan minus equal shares. By date and pooled. Sign stability with each date left out in turn. Strata by usable weeks of history (thin history: two usable weeks). Influence of the highest-traffic boards (the contrast with the top tenth of boards by demand left out). The same contrast with a missing report filled from the same weekday before the decision. How concentrated each plan is (mean number of funded sites per board and mean largest grant). The planning price used on each date. The number of dates, prominently.

The day-21 follow-up is not part of this experiment.

## How the answer will be read, decided before seeing it

- Last-price plan ahead of the $2 plan AND not behind equal shares, pooled and on most dates: *consistent with* sizing at an unrealistic price explaining the loss.
- Last-price plan ahead of the $2 plan but still behind equal shares: sizing explains part of the loss and not all of it.
- Last-price plan not ahead of the $2 plan: sizing at an unrealistic price does not explain the loss.

Whichever it is, the result is exploratory, from development dates that have already been used to study this candidate. It supports no causal, commercial, profitability, investment or national-coverage claim. It does not change the $2 benchmark, the provisional default (equal shares), the draft protocol's primary rule, its five reserved dates or its candidate, and it introduces no new candidate for the reserved days.

## What may be run

- **Fixtures**: `node research/sizing.js rehearse`. Invented traffic and invented prices. This is the only run this assignment permits.
- **Real development records**: only under a separate, explicit authorization for this experiment, recorded in `research/experiments.json` against the sha256 of this file. That record is empty. The code refuses real history without it. The reserved days (October 5 to December 20, 2026) are never part of this experiment under any authorization.
