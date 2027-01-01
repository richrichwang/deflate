# Historical concept note

The active assignment lives in [DEFLATE-MASTER.md](DEFLATE-MASTER.md). This document records the early idea and its original data assumptions. Its progress labels, acquisition commands and decision points are obsolete. A gap in reports cannot prove that an operator quit. Do not execute the instructions below as part of the new build.

# The plan

**The question:** when the money dropped, which Helium hotspots quit, and who should get help?

Think of hotspots as lemonade stands. In 2026 the price of a cup dropped, then a big customer left. We want to see which stands closed, then work out the best way to spend a small pot of money to keep the useful ones open.

## What happened in 2026

| Date | What changed | Source |
|---|---|---|
| June 4 to 5 | Carriers' price fell from $0.50 to about $0.10 per GB | [Towards Finance](https://blog.towardsfinance.com/who-pays-helium-a-depin-revenue-check-for-late-2026-bab4ef37923c) |
| July 5 | Last day of rewards for just being switched on | [Helium docs](https://docs.helium.com/network-data/mobile-network-data/) |
| August 31 | A carrier with 47% of July and August traffic left. A vote also raised minimum payouts | [Solana Compass](https://solanacompass.com/news/helium-q3-2026-tokenholder-report-data-credits-fall-to-718k-as-venue-wi-fi-lifts-access-points-33-and-hnt-issuance-hits-1358m) |

These overlap, so we can show **what** happened around each date. We can't fully prove **why**.

## The parts

### 1. Get the data
- **Does:** downloads May to September 2026, one row per hotspot per day.
- **Needs:** a Mac, Python 3.12 and internet. No account or wallet.
- **Point:** the game only has 3 weeks. You can't see who quit without a before and an after.
- **Status:** code written and tested on fake data. Not yet run on the real data.
- **Done when:** `pipeline/history.json` exists and every skipped day has a known reason.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python pipeline/test_history.py
python pipeline/history.py --dry-run
python pipeline/history.py
```

### 2. Draw the timeline
- **Does:** charts daily traffic and working hotspots, with a line on each date above.
- **Needs:** part 1.
- **Point:** you see the story, and you catch broken data before trusting it.
- **Done when:** September 7 to 27 matches `pipeline/audit.json`, and you can explain each big jump or say it's unexplained.

### 3. Find who quit
- **Does:** groups hotspots by how busy they were in May, then counts how many in each group stopped.
- **Needs:** part 1, and a definition of "quit" that Richard picks **before** seeing results. Starting idea: no usage report in the last 14 days.
- **Point:** this is the finding. It's the thing you talk about in an interview.
- **Watch out:** less traffic is not the same as quitting. Some hotspots quit in any normal month, so compare with the weeks before the price drop.
- **Done when:** one chart and one plain sentence answer "who quit?"

### 4. Test ways to share the money
- **Does:** compares paying everyone the same, paying by traffic, and paying by traffic with a cap.
- **Needs:** part 3. Use realistic numbers: about $0.10 per GB, and the HNT price in the data instead of the simulator's $2.
- **Point:** turns "here's what happened" into "here's what I'd do", which is the PM part.
- **Done when:** Richard can name his pick and what it gives up, and it still holds in a different month.

### 5. Put it in the app
- **Does:** adds a page with the timeline and the finding, plus game rounds from other months.
- **Needs:** parts 2 to 4.
- **Point:** people can play it and get it in a minute.
- **Done when:** a friend can use it with no help and tell you the main point.

### 6. Share it
- **Does:** a one-page write-up, a public link and one resume bullet.
- **Needs:** Richard's OK before anything goes public.
- **Point:** nobody can give you credit for a private repo.
- **Done when:** Richard can explain it in 60 seconds and answer "how do you know?"
