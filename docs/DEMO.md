# Demo kit

Everything here describes what the project is and does today. It claims no users, no adoption, no production use and no savings, because there are none.

Start the app: `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist`, then open `http://127.0.0.1:8080/`.

## One-paragraph description

Deflate is a decision tool and a small research project about how a wireless network should spend a limited incentive budget. It takes public Helium Mobile records, gives two funding policies the same 100 HNT for 20 hotspots, and replays 14 days through one cash ledger to see how much traffic stays served. On 15 historical decision dates a planner beat an even split at the $2 token price it was sized for, lost at the prices that were actually recorded, and gave back its advantage in the week after funding stopped. The traffic and payment records are historical. The decisions and closures are modeled.

## 60 to 90 seconds

| Time | Do | Say |
|---|---|---|
| 0:00 | Open the Start screen | "A network has 100 HNT to keep 20 hotspots online for two weeks. Split it evenly, or plan it?" |
| 0:10 | Choose "Plan it" | "The plan gives each site what its recent traffic says it needs. At a $2 token it beats the even split on every one of the fourteen comparable dates." |
| 0:25 | Switch the price to recorded daily prices | "Same sites, same grants, same traffic. I only changed what each morning's payment was worth. Every recorded price was below $2, and now the plan wins once in fourteen." |
| 0:40 | Press "Size the plan for the last known price" | "The plan had been sized for a $2 token, and no recorded price was that high. I wrote down one follow-up before running it: same planner, sized for the last price it could have known. It leads on fourteen of fourteen. It pays out 91% of its tokens against 58%, to about nine of the twenty sites, and I have not measured it past day 14." |
| 0:60 | Back to "$2 token", then day 21 | "For the $2 plan I can follow the week after funding stops, in seven windows. Its lead reverses." |
| 0:70 | Open the ledger | "Here is why, for one site: the morning it could not cover its daily cost, it closed, and the later payments never went out." |
| 0:80 | Open "measured and modeled" | "The traffic and payments are real records. The closures are a model. So this is a result with its limits attached, not a product claim." |

## Five minutes

1. **The decision (1 min).** The 60-second flow above, slower. Point at the denominators: 15 dates, 14 comparable, 7 clean 21-day windows, never mixed.
2. **Do it yourself (1 min).** Funding lab: hand out the 100 HNT, compare your plan with equal shares, the forecast plan and the perfect-information reference. Switch the replay price and show that the grants stay frozen; then re-plan on purpose and show what information that used. Under the forecast plan's bar, switch "Sized for" to the last known price and watch that one plan concentrate its grants; say that one board proves nothing either way.
3. **The network (1 min).** Findings: reported traffic, sites with traffic, HNT paid and the daily price on one time axis. Show March 29, 2026: usage but no payment records, drawn as a gap, never as zero. Open a chart's trace to the aggregate field and source file.
4. **Why the numbers can be trusted (1 min).** One ledger function for every replay. One comparison path that writes a private commitment before any score. Decisions made only from what was visible at 00:00 UTC. A reserved block of later data that is sealed and has not been opened. Show the test count and the review checks.
5. **The follow-up (1 min).** The price-sizing experiment: one question and one rule, written down before any code. Sized at the last known price instead of $2, the same planner beat equal shares on 14 of 14 dates at recorded prices (+10,965 GB) by funding about 9 of 20 sites. Say the three caveats: the price timing is assumed, it spends more, and these dates had already been studied. Regions: the geography pipeline works end to end on invented data, with privacy thresholds, and waits for permission to fetch real coverage data.

## Technical interview guide

Short answers Richard can give in his own words. Each one points at the file that proves it.

- **What does it do?** Compares funding policies for a wireless network by replaying historical traffic through a cash model. `dist/engine.js`, `research/compare.js`.
- **What is the model?** A site starts with $5, pays $1.25 a day, earns $0.10 per GB and gets its grant in 14 equal daily instalments. The first morning it cannot pay, it closes for good. One function, `step`, does one day. Everything else calls it.
- **How is the plan made?** For each site, find the smallest grant that keeps it open for the 14 days in a forecast built from its own past weeks, then spend the 100 HNT where it preserves the most traffic. It is an exact whole-HNT allocation, not a heuristic. `dist/planner.js`.
- **How do you stop the future leaking into a decision?** A decision is made from a copy of the data that only contains what had arrived by 00:00 UTC that day. Tests change every later value and every late correction and check that the decision's hash does not move. `research/walkforward.js`, `tests/clock.test.js`.
- **What was the hardest bug?** Two copies of the same ledger. The daily-price replay had its own, and it accepted a window with a missing day that the main scorer refused, reporting +113 GB that did not exist. Fix: one ledger, one comparison path, and a regression test written before the fix. `tests/compare.test.js`, `tests/ledger.test.js`.
- **Why do you trust a negative result?** Because the same boards and the same grants are replayed under both prices against one commitment written before scoring, and an independent script recomputes the totals from the reports. `tools/review/matched.py`.
- **What is a commitment here?** A sha256 over the ordered sites of every board, the last history day, the settings, both grant vectors, the budget, the dates and the code fingerprint. If any of those changes after it is written, the replay refuses to run.
- **What is the reserved block?** Eleven weeks of later data downloaded, sealed and never read, for one future test of one pre-written rule. The code that could open it needs a recorded approval, a typed phrase and the private key file, and keeps a crash-safe record so a result cannot be computed twice. `pipeline/authorize.py`, `research/confirm.js`.
- **Why whole bytes and BigInt?** Traffic totals exceed what a double can add exactly across many boards. Scores are integer bytes; rounding happens only for display. `research/paired.js`.
- **What about privacy?** Hotspot keys are replaced by salted aliases inside a private folder. Only totals leave it. Builders refuse unexpected fields. The geography export suppresses any region with fewer than 20 sites and is tested against subtraction attacks. `pipeline/geo.py`.
- **Why did the plan lose at real prices, and how do you know?** It sized every grant for a $2 token and no recorded price was that high, so it spread the budget too thin. I wrote down one test before running anything: size the same planner at the last known price. It then led equal shares on 14 of 14 dates. I call that consistent with the explanation, not proof: the price timing is an assumption, one rule was tried, and the dates were not fresh. `research/SIZING-DESIGN.md`, `research/reports/2026-12-31-sizing-1.md`.
- **What would you do with more time?** Check when daily prices were actually published and measure the last-price plan through day 21; finish the geography pilot on real heartbeats (29 real days have been checked as counts; the first join places 72% of eligible sites; the second, on silent sites, has not run); run the five-person usability test.
- **What can you not claim?** That funding causes anything, that the plan is better in general, or that anyone uses this. Fifteen dates, one network, modeled closures.

## Résumé bullets (pick one or two; all are literally true of this repository)

- Built Deflate, a static web app and research harness that replays public Helium Mobile traffic records through a cash-flow model to compare incentive-allocation policies; found and documented that an optimizing planner's 14-of-14 advantage at its planning price reversed to 1-of-14 under recorded daily token prices.
- Designed a leakage-controlled backtest (as-of data views, pre-committed boards and grant vectors, a sealed holdout that remains unopened) in JavaScript and Python, verified by an automated test suite and independent reconciliation scripts.
- Replaced duplicated simulation code with a single ledger and a single comparison path after a review found a scorer that accepted incomplete data; wrote the failing regression tests first.

Numbers to quote only as they appear in `docs/RESEARCH-NOTE.md`. Do not say "production", "users", "customers", "saved" or "deployed".

## Screenshots

In `docs/screenshots/`, taken by the browser tests at 1440×900 (one at 390×844) from the app as built. They show public aggregates, the six teaching boards with alias names, and the invented example region. Nothing private.

| File | Shows |
|---|---|
| `01-start.png` | The first screen: one question, two choices, each site's traffic, and the four steps that follow |
| `02-start-fixed-price.png` | "Plan it" at a fixed $2 per HNT |
| `03-start-recorded-prices-and-ledger.png` | The same plans at recorded daily prices, and one site's ledger with the morning it closed |
| `04-start-day-21.png` | Day 21 on the seven clean windows |
| `05-funding-lab-compare.png` | Four plans side by side in the Funding lab |
| `06-funding-lab-recorded-price.png` | The replay price changed with the grants frozen |
| `07-findings.png` | Findings: the matched comparison by date |
| `08-findings-network.png` | The 304-day timeline with March 29 drawn as a gap |
| `09-regions-invented.png` | Regions, labelled "Example region · invented data" |
| `10-start-phone.png` | Start on a phone |
| `11-findings-sizing-follow-up.png` | Findings: the exploratory sizing follow-up, three plans at recorded prices |
| `12-start-sized-last-price.png` | Start, third step: the plan sized for the last known price, on its own labelled scale |
| `13-funding-lab-sized-last-price.png` | Funding lab: the forecast plan sized for the last known price on one board |
| `14-regions-cells-without-figures.png` | Regions: a withheld cell chosen from the table's closing rows |

Every other state, at all five sizes, is saved by the browser tests when `SHOTS` names a folder.
