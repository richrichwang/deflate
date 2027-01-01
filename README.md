# Deflate

**How should a wireless network spend 100 HNT when traffic is uncertain and the token price can fall?** Deflate lets you make that decision in a minute, then shows what the records say: which grants kept the most traffic served, where, for how long and at what cost.

**[Try it in your browser](https://richrichwang.github.io/deflate/)**. Nothing to install and no account. It replays past public records; no tokens move.

Deflate was called Signal until January 2027. Dated reports, frozen records and the browser's save keys keep the old name, so results stay traceable and earlier progress still opens.

[Status](docs/STATUS.md) · [Against the brief](docs/BENCHMARK.md) · [Research note](docs/RESEARCH-NOTE.md) · [Architecture](docs/ARCHITECTURE.md) · [What was verified](docs/VERIFICATION.md) · [Demo kit](docs/DEMO.md) · [Project brief](DEFLATE-MASTER.md) · [Data lab](pipeline/README.md) · [Python practice](practice/README.md)

## Run it

Python 3.9 or later. No install, no account, no wallet, no network. Serve only the `dist` folder.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Then open [http://127.0.0.1:8080/](http://127.0.0.1:8080/).

| Screen | Link | What it is |
|---|---|---|
| **Start** | [`/#start`](http://127.0.0.1:8080/#start) | The first minute. You have 100 HNT: split it evenly or plan it? See the result on fourteen dates, switch from a $2 token to the recorded daily prices, size the plan for the last known price (the exploratory follow-up, shown with its cost and limits), move forward to day 21, and open one site's ledger. |
| **Challenge** | [`/#draft`](http://127.0.0.1:8080/#draft) | Six September 2026 teaching boards. Pick five hotspots, reveal the next week, then decide which five to fund. |
| **Funding lab** | [`/#lab`](http://127.0.0.1:8080/#lab) | Hand out 100 whole HNT across 20 sites yourself. Compare equal shares, your plan, the forecast plan and the perfect-information reference. Change the replay price without changing a grant. Size the forecast plan for $2 or for the last known price. |
| **Workshop** | [`/#learn`](http://127.0.0.1:8080/#learn) | Write a selection rule in Python and see it in the app. |
| **Regions** | [`/#geo`](http://127.0.0.1:8080/#geo) | The geography view on an **invented example region**. No real location data is in this project yet. |
| **Findings** | [`/findings.html`](http://127.0.0.1:8080/findings.html) | The network over 304 days and the evidence: what happened, which assumption mattered, what cannot be concluded. Every chart traces to an aggregate field. |

Old links (`#draft`, `#lab`, `#learn`, `#after`) and saved progress keep working.

## What the records say

Planned allocation minus equal shares, GB served. Whole numbers here; the checked figures and their sources are in the [research note](docs/RESEARCH-NOTE.md), which is generated from `dist/evidence.json`.

| Comparison | Dates | Planned − equal |
| --- | ---: | ---: |
| Fixed $2 per HNT, all dates | 15 | +2,153 GB |
| Fixed $2, the dates with a full set of daily prices | 14 | +1,967 GB |
| Recorded daily prices, the same dates | 14 | −1,413 GB |
| Fixed $2 through day 21, the clean windows | 7 | −865 GB |
| Exploratory: the same planner sized at the last known price, recorded daily prices | 14 | +10,965 GB |

The planner wins at the price it was sized for and loses at the prices that were recorded. Its lead also reverses in the week after funding stops. One exploratory follow-up, designed before it was run, sized the same planner at the last known price instead of $2: it then led on 14 of 14 dates by funding fewer sites more deeply. That run assumes the price of two days earlier was known at the decision, and it does not change the default. **The traffic, payment and price records are historical. The funding decisions and the closures are modeled.** Fifteen dates from one network support no causal, commercial or investment claim. Equal shares remains the default.

The history covers December 5, 2025 to October 4, 2026. March 29, 2026 has usage records and no payment records, so it has no price and is never filled in. October 5 to December 20, 2026 is reserved for one future evaluation and has not been opened. Private hotspot histories, salts and reserved records are not in this repository.

## Optional walkthrough on a Mac

1. If using the download, open its Deflate folder in VS Code and go to step 2. For a remote checkout, use the branch containing this README. Press **⌘⇧P**, choose **Git: Clone** and enter `https://github.com/richrichwang/deflate.git`. Sign in to GitHub if prompted. Pick a parent folder and open the clone. If you’ve already cloned it, open the existing Deflate folder.
2. Choose **Terminal → New Terminal**. Check `python3 --version`. Use Python 3.9 or later for the lesson. If it is missing, use the [macOS installer](https://www.python.org/downloads/macos/) and restart the terminal.
3. Run the command below. Leave it running, then open [Deflate on your computer](http://127.0.0.1:8080/). Use Control+C to stop the server when done.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

The server makes the round data available to the browser. Opening index.html by double-clicking bypasses that server and can block data loading.

## Your first 15 minutes

**Make a prediction.** Open the Challenge. Pick five by hand. Before you reveal, decide whether you expect the fastest growers to beat last week's busiest five. Lock your picks to see how much of the following week’s recorded traffic they carried. Deflate ranks your five among all 15,504 possible lineups on that board. Try last week’s busiest five on Open field and Underdogs to see how much the same rule can vary.

**Then decide who gets funded.** Choose **Draft funding** after the reveal. This is a second, separate decision. Your forecast stays locked and its score never changes. You give 20 hypothetical HNT to each of five sites, starting from a copy of your forecast five. Swap sites in and out, then choose **Run funding simulation**. The simulator replays the first 14 days, which are different dates from the week that scored your forecast, and labels both.

The big number is the extra traffic your grants kept running, compared with a run where every grant is zero. Your five-grant rank compares your five with all 15,504 ways to give five 20 HNT grants on that board. It is separate from your forecast rank, and it says nothing about plans outside that set. A line under the result shows how far ahead of or behind equal shares you are. A table sets your grants beside your forecast five, equal shares, shares by traffic, a 15 HNT cap and no grants. Pick any row to see which sites gained and which gave up traffic, with one site's cash traced day by day. On Heavy hitters, fund last week's busiest five, then swap Aster for Neon and see what changes. Then move the HNT price from $2 to $1. Your first attempt is kept exactly as you submitted it. The Simulator tab also works on its own before you lock a forecast.

**Then choose the amounts.** After you submit five grants, choose **Try flexible grants**. Now any site can get any whole number of HNT, and you may leave some unspent. This screen is not ranked and it cannot change either score. Here is a 60-second walkthrough if HNT is new to you. HNT is the Helium network's token. In this model a grant is a promise of tokens, paid in 14 equal daily installments and turned into dollars at the price on the slider. A site needs $1.25 in cash each morning to open.

1. Open Round 3, Heavy hitters, submit any five grants, then choose **Try flexible grants**.
2. Choose **Apply suggested plan**. 13 HNT, split across five small sites, is enough to serve all recorded traffic. The other 87 HNT stay unspent.
3. Move **HNT price** from $2.00 to $1.75. The grants stay exactly as they were, but each token now buys less. Traffic served falls to 97.59% and one site closes.
4. Choose **Neon** in the table. Its panel says that on the morning of day 12 it held $0.98, $0.27 short of the daily cost. Press **+** once. The seventh HNT keeps it open and traffic served returns to 100%.

On Round 2, Middle mile, drag **Minimum online on day 14** to 17. Keeping four more sites alive costs 1.05 percentage points of traffic. At 18 the screen says no plan within 100 HNT can do it. That is the tradeoff a real funder faces: the most traffic today, or more sites still running tomorrow.

**Change one line.** Open another terminal tab with the plus button in VS Code. Run `git switch -c learn/three-days` once to start your own branch, then `python3 practice/lesson.py`. Open [my_strategy.py](practice/my_strategy.py). Change the last line from using only yesterday to adding the latest three days. The [lesson and hints](practice/README.md) explain list indexing and slicing. Save your edit. Then run the following command.

```sh
python3 practice/check.py
python3 practice/lesson.py --export
```

**See your code in the app.** Refresh the local page. Replay the round if needed. Quick pick now contains **My Python rule**. The export writes only the five IDs for each board into `dist/my-rule.js`. The hosted copy stays unchanged. Use Round 2 to see whether different lookback periods actually change your picks.

**Test your thinking.** Write down why your change might help. Then run `python3 practice/lesson.py --grade --all`. Compare the mean difference, wins and losses. The six groups are drawn from the same week. They do not establish which strategy is generally superior.

**Review your change.** Use `git diff -- practice/my_strategy.py` to read your edit. Stage just the rule with `git add practice/my_strategy.py`. [Finish your first pull request](FIRST-SESSION.md#6-send-the-change-to-github) when ready.

## Follow a number through the product

| Stage | File | What to inspect |
|---|---|---|
| Download | pipeline/source.py | Read the two public Iceberg snapshots. Only September 7–27 UTC is needed. |
| Clean | pipeline/ingest.py | Keep the latest usage record per hotspot and day. Check missing reports separately from zero readings. |
| Verify | pipeline/audit.json | Compare reported sites, payouts and matched keys by day. |
| Freeze | pipeline/rounds.py | Select on 14 visible days, then reject whole boards with missing outcomes. |
| Store | dist/rounds.json | Six boards of 20 aliases, each with 21 traffic values and 14 optional payout readings. |
| Score | dist/engine.js | Divide selected week-three bytes by total week-three bytes. |
| Simulate | dist/engine.js, dist/funding.js | Replay 14 days of cash for each site. Rank a set of five grants among all 15,504. |
| Optimize | dist/planner.js | Build each site's payoff for every whole grant with the same replay, then find the best plan within a budget. No screen code. |
| Display | dist/index.html, style.css, app.js, fundview.js, planview.js, modes.js, policy.js, policy.css, after.js, afterview.js, weekthree.json | Layout, visual design, forecast, funding draft, funding results, flexible grants, workshop and the optional week-three replay ("What happens after day 14?"), which reads no save and writes none. |
| Experiment | practice/my_strategy.py | Rank the visible fortnight, export five anonymous IDs per board. |

## What is real

The Helium Mobile traffic and transfer rewards come from [the public daily records](https://docs.helium.com/network-data/mobile-network-data/). Site names are aliases. Ranks compare possible lineups, not people. Hidden results are in the static files, so there is no competitive secrecy. Personal progress stays in browser storage. No external analytics, live transactions, remote account or real wallet is involved.

The simulator compares 20 hypothetical businesses. Daily grants use the recorded fortnight's traffic, held fixed across policies. Example site cost, token price, $5 starting cash, and $0.10/GB income are assumptions. Price and cost sliders are hypothetical. The model pays grants first, checks expenses, then collects fees. If a site cannot meet its costs it closes. The installment on the closing morning counts as paid and every later one stays unpaid, so each rule reports scheduled, paid and unpaid HNT separately. A site that stays open is not always covering its costs. It may be spending its $5 starting cash, so the ledger reports fee income, costs and cash used separately. Each site's result depends only on its own grant. That is why the five-grant rank can add up the extra traffic of each funded site, and why it counts every lineup that ties. A modeled closure is not evidence that a real business closed. It does not model switching carriers or real operator behavior. In the capped policy, surplus over 15 HNT is redistributed to other sites proportionally. With zero remaining weight it is split equally. Integer leftovers go to the largest fractional remainders, breaking ties in board order.

### How the best flexible plan is found

Because each site's result depends only on its own grant, the planner first asks the simulator one question per site and grant: with g HNT, how many bytes does this site serve, and is it still online on day 14? That is 20 sites times 101 grants, about two thousand replays of 14 days.

It then builds the plan one site at a time. Picture a table with one cell for every pair of HNT scheduled so far and sites online so far. Each cell holds the most traffic any plan can reach with exactly that pair. To add a site, try each of its grants from every cell, keep the better total where two routes meet, and note which grant got there. After the twentieth site the best cell within the budget is the answer, and the notes are followed backwards to read off each grant. This is dynamic programming on a multiple-choice knapsack: pick exactly one grant per site, stay within the budget. It is exact, including plans that leave HNT unspent. Ties go to the plan that schedules less HNT, then to the one with more sites online. A minimum number of sites online simply ignores cells with too few. In Chromium on an Apple M4 the whole search took about 5 ms on a fresh page and about 1 ms once warm, measured on each of the six boards, so it runs on every change without a background worker.

Under the standard settings equal shares, the simplest rule, serves more traffic than the best possible five-grant plan on five of the six boards. It matches the flexible optimum's traffic on two of them, Close call and Photo finish, while scheduling all 100 HNT where the optimum schedules 96 and 64. The other four boards show gaps of 21 to 93 GB.

The best plan is hindsight. It is told every site's traffic for all 14 days before it chooses, which nobody funding a real network can know. It measures what was possible on one recorded fortnight under an assumed cash model, so it is a yardstick for simpler rules and nothing more. It cannot show that the same grants would do well on days it has not seen. The separate development replay evaluates a rule that uses history visible at a decision cutoff.

## Deciding in advance

The [research folder](research/README.md) distinguishes the teaching experiment, synthetic rehearsals and measured development inputs. The retrospective replay uses report receipt times, which can differ from when data became publicly available. It does not establish the causal effects of paying operators.

The [draft protocol](research/PROTOCOL-2-DRAFT.md) remains unapproved. October 5 to December 20, 2026 is reserved. The documented acquisition happened before the lock and the logs cannot prove a negative. No reserved outcome is included here, and nothing in this repository may be used to open the block without a recorded approval. One further exploratory experiment is [designed and not yet run on real records](research/SIZING-DESIGN.md). Departures from the original protocol are in the [deviation log](research/DEVIATIONS.md).

## Check your work

Everything runs offline. Node 20 or later; Python 3.9 or later (the data-lab suites want `pyarrow` and `fastavro`).

```sh
node --test tests/*.test.js                       # engine, planner, research harness, app logic
for s in authorize seal panel history ingest pilot review decode geo; do python3 pipeline/test_$s.py || break; done
python3 pipeline/overlap.py --strict              # 21 shared days, 231 audit totals
python3 tools/build_evidence.py                   # dist/evidence.json matches the dated reports
python3 tools/build_findings.py                   # dist/findings.html matches its inputs
python3 tools/build_note.py                       # docs/RESEARCH-NOTE.md matches dist/evidence.json
python3 tools/scan_public.py .                    # no key, position, home path or salt in public files
node research/evaluate.js rehearse                # the reserved-run gate, on invented data
node research/development.js rehearse             # the development comparison, on invented data
node research/sizing.js rehearse                  # the price-sizing experiment, on invented data
# its one real run needs the private development panel: node research/sizing-run.js --panel .cache/dev/panel.json
sh tools/accept.sh                                # all of the above from a disposable copy
```

Browser checks need Playwright and a Chromium or Chrome binary (`CHROMIUM_PATH`). Each one starts its own throwaway profile and its own local server, so it cannot see or change a real saved game: `tests/browser_smoke.py`, `tests/start_smoke.py`, `tests/lab_smoke.py`, `tests/geo_smoke.py`, `tests/findings_smoke.py`. Set `SHOTS` to a folder outside the repository to save screenshots.

A builder run with `--write` regenerates its file. Do that only after checking the aggregates: the checks exist so that a page cannot show a number the reports no longer support.

- [The data lab](pipeline/README.md) walks through a full data rebuild. It is optional. Raw inputs stay out of this package. Never publish `.cache`.
- The app is static HTML, CSS and JavaScript with no build step. The planner is checked against a brute-force search on small made-up boards.

## First product test

Ask a friend to finish a round without instructions. Record whether they understand the score, how long it takes and the first place they hesitate. Make one change. Watch a second person try it. Keep the evidence with your commit. A five-person plan is in [docs/USABILITY-TEST-PLAN.md](docs/USABILITY-TEST-PLAN.md). No session has been run yet.

Fonts are DM Sans and Space Grotesk. Their open licenses are in dist/fonts.
