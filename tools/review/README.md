# Review checks | December 30, 2026

These five checks are independent of the project suites. Run from the repository root on a copy with no private data. No downloads are needed.

```sh
python3 tools/review/matched.py .
node tools/review/gap-audit.cjs .
node tools/review/threshold.cjs
node tools/review/usage-gap.cjs
node tools/review/receipt.cjs
```

The first two reconcile **aggregate reports**. They cannot reconstruct the private input panel or establish that every grant vector was identical. The third uses invented site histories to verify the cash example. The last two are **failure demonstrations on synthetic records**. They print behavior rather than indicating a pass by exit status. The receipt check cleans up the temporary folder it creates. No command needs a real approval, key or real receipt.

## What to review before the next study

- With the same 14 dates and 140 boards the candidate leads at a fixed $2 by 1,967.11 GB. It trails by 1,412.79 GB under the recorded daily price assumption. Leaving out any one date preserves both signs. March 23 was omitted from both because March 29 lacks a reward price. The gap is 3,379.91 GB between scenarios. No single-date omission demonstrates independence.
- On the seven clean windows at $2, the day-14 difference is +1,101.48 GB and the next week contributes −1,966.76 GB. A full-period comparison gives −865.28 GB. Never mix 15 dates with this subset.
- Both policies schedule 15,000 HNT on the 150 boards. The candidate disburses 11.83% more under the fixed-price model. Relative to no grants, the policies serve 2.97 and 3.16 extra GB per paid HNT respectively. Realized payments depend on modeled closure.
- Of 128,839 at-risk hotspot-months in seven complete months, 15,507 have an incident 14-day gap. The busiest class represents 767 of these and 80.14% of affected pre-month GB. It already accounts for 69.92% of all at-risk prior GB. Gap episodes, monthly incident sites and unique hotspots have different denominators.
- The daily repricing code can accept a synthetic missing usage day rejected by the primary scorer. It regenerates allocations without enforcing identity. The supplied history summary shows the March 29 gap was in payments only.
- An interruption at release can leave a completed journal without recoverable results. Appending an approval for an interrupted run can still select the original entry. Neither test uses an actual study.
- The real decoder is missing. The panel export and evaluation receipt contracts differ. The written eligibility rule omits the positive-traffic condition. A draft-2 report still carries a protocol 1.0 label.

[Implementation brief](../../DEFLATE-MASTER.md) · [Original deviation log](../../research/DEVIATIONS.md) · [Aggregate exhibit](../../dist/findings.html)
