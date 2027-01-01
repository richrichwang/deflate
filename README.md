# Deflate

**You have 100 tokens to keep 20 wireless hotspots running. Who gets them?**

Deflate replays real traffic and token prices from the Helium Mobile network to test one decision: split a grant budget evenly, or plan it? The plan looks great until you use the prices that were actually recorded.

### [Try it in your browser →](https://richrichwang.github.io/deflate/)

Nothing to install, no account, no wallet. Your progress stays in your browser.

[![The Start screen comparing a planned split with an even split on 14 past dates](docs/screenshots/12-start-sized-last-price.png)](https://richrichwang.github.io/deflate/)

*Green bars: an exploratory plan sized for the last known token price. Dashed outlines: the original plan, sized for a $2 token that never occurred.*

## What I found

Extra traffic served by the plan compared with an even split, when both hand out 100 HNT (Helium's token) to the same 20 sites. Each date adds up 10 different groups of 20 sites:

| Test | Dates | Plan minus even split |
| --- | ---: | ---: |
| Token assumed to be worth $2 | 15 | +2,153 GB |
| Recorded daily prices | 14 | **−1,413 GB** |
| $2 token, followed for a week after the grants stop | 7 | −865 GB |
| Exploratory: plan sized at the last known price, recorded daily prices | 14 | +10,965 GB |

**A plan is only as good as the price it assumes.** Sized for $2, it lost to a simple even split at the real prices, and its lead disappeared once funding stopped. Sizing it for the last known price fixed the first problem, by funding fewer sites more deeply.

**What this does not show.** Traffic, payments and prices are historical records. The grants and the site closures are simulated. It is one network, on a few dates, and the last result assumes the price from two days earlier was already known. It is not investment advice, and no tokens move.

Every figure comes from the [research note](docs/RESEARCH-NOTE.md), which is generated from the saved results.

## What's in the app

| Screen | What you do |
| --- | --- |
| **Start** | Make the choice, then change the token price and move time forward. Takes about a minute. |
| **Challenge** | Pick five hotspots from two weeks of traffic, then see the week that followed. |
| **Funding lab** | Hand out the 100 HNT yourself and compare with the best possible plan. |
| **Workshop** | Write your own selection rule in Python. |
| **Regions** | See a map view. This screen uses an **invented example region**, not real locations. |
| **Findings** | Explore 304 days of network records and trace each chart to its source. |

## How it works

- **Data pipeline (Python).** Reads public Helium records, checks every day, and keeps a missing payment as missing instead of counting it as zero.
- **Simulator (JavaScript).** Replays each site's cash day by day. A site closes on the first morning it cannot pay its costs.
- **Planner (JavaScript).** Finds the best way to split the budget exactly, using dynamic programming. It is checked against a brute-force search on small boards.
- **Research rules.** The price follow-up was designed before it was run. October 5 to December 20, 2026 is reserved for one final test and has not been opened.
- **App.** Plain HTML, CSS and JavaScript, with no framework, build step or tracking.

## Run it yourself

You need Python 3.9 or later.

```sh
git clone https://github.com/richrichwang/deflate.git
cd deflate
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Then open [http://127.0.0.1:8080/](http://127.0.0.1:8080/). To run the main tests, with Node 20 or later:

```sh
node --test tests/*.test.js
```

## Read more

- **Learn it:** [guided walkthrough and how the planner works](docs/GUIDE.md) · [Python practice](practice/README.md)
- **Check it:** [what was tested](docs/VERIFICATION.md) · [changes from the original research plan](research/DEVIATIONS.md)
- **Build on it:** [architecture](docs/ARCHITECTURE.md) · [data pipeline](pipeline/README.md) · [project status](docs/STATUS.md)

Deflate was called Signal until January 2027, so older reports use that name. The fonts are DM Sans and Space Grotesk, under the open licenses in `dist/fonts`.
