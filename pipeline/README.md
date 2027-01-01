# Deflate data lab

The game works from frozen rounds. Try this lab to follow a number from a Helium file to the board. The raw files stay on your computer.

**Current scope.** The [master brief](../DEFLATE-MASTER.md) governs new work. These are reference procedures. Do not run a download, repin a source, regenerate frozen boards or open sealed data for the handoff. The public exhibit uses existing aggregates and works offline.

## Rebuild the pilot

Use Python 3.12 and run these commands at the project root. The first download reads about 130 MB of historical data. Later runs reuse the same local files.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python pipeline/test_ingest.py
python pipeline/ingest.py
python pipeline/rounds.py
```

The tests exercise the join and deduplication without a download. Ingestion writes the private file `.cache/daily.parquet` and replaces the aggregate `pipeline/audit.json`. Running the round generator replaces `dist/rounds.json`. Keep a copy of the originals if you want to compare versions. Publish only the anonymized rounds and aggregate statistics. Keep the entire `.cache` directory out of source control and deployment.

[Helium Mobile Network Data](https://docs.helium.com/network-data/mobile-network-data/) describes the public catalog, column meanings, anonymous storage settings and partition rules. The two pinned Iceberg snapshots are in `snapshots.json`. If a pinned file expires, run `python pipeline/ingest.py --latest` to read the current catalog for the **same dates**. That may change historical counts if Helium corrects a report. Compare the new audit's snapshot IDs and totals before refreshing any rounds.

## Follow a single number

1. Open `audit.json` and find September 14. Of the 12,279 distinct keys with a transfer payout, 12,255 had a usage report. Calculate the percentage yourself. Which number is the denominator?
2. Look for the recorded zeros in the usage report. A missing row is different. The former means observed zero rewarded bytes. The latter means the measurement is unknown.
3. Run this short exercise. Change the day to September 21, predict whether the match percentage will rise, then rerun it.

```python
import json
from pathlib import Path

audit = json.loads(Path("pipeline/audit.json").read_text())
day = next(row for row in audit["days"] if row["day"] == "2026-09-14")
print(round(100 * day["both"] / day["rewarded"], 2))
print("No usage report", day["rewards_only"])
print("Zero usage recorded", day["recorded_zero"])
```

## How the tables fit together

| Output | Input or interpretation |
|---|---|
| key | Usage hotspot_pubkey and reward hotspot_key identify the same reporting device. These keys remain private in the local build. |
| day | Usage epoch_start_timestamp and reward start_period, matching UTC midnight through the next UTC midnight. |
| bytes | Usage rewarded_bytes_transferred_total. This is the sole traffic measure for scoring. Divide by 1,000,000,000 for GB. |
| bones | Transfer payout dc_transfer_reward. Divide by 100,000,000 for HNT in this period. |
| rewardable_bytes | The reward system's separate count for that period. Keep this for accounting only. |
| price_raw | Recorded HNT price from the reward table. Divide by 100,000,000 for USD per HNT. |

A missing measurement is stored as null. The reader keeps the newest received daily usage report per key and rejects unexpected duplicate payouts. The full outer join retains unmatched records on both sides. The narrow Iceberg reader accepts the source's current daily partition layout with ordinary Parquet data and stops on unsupported delete files.

Across September 7–27, 2026, 263,106 usage records and 257,624 payouts matched on 256,499 key-days. Of the matches, 208,821 had different byte counts between the two sources. Matching a key does not make two measurements interchangeable. The data alone do not tell us why those counts differ.

Of the keys reporting every day in September 7–20, 10,092 had positive total traffic. Of those, 9,762 reported every day of September 21–27. The board generator uses the first period to choose candidates, then rejects an entire proposed board if outcome reports are incomplete or its combined outcome is zero. This creates a challenge about consistently reporting hotspots. It cannot measure what a grant would cause in the real world.

## Get a longer history

`history.py` reads May to September 2026 by default and saves one small file per day in `.cache/history`. Check the download size first. If it stops, run it again and it picks up where it left off.

```sh
python pipeline/test_history.py
python pipeline/history.py --dry-run
python pipeline/history.py
```

Use `--start` and `--end` for other dates. Daily usage begins in December 2025. The totals go to `pipeline/history.json`, along with any days that were skipped and why. This does not change the six game rounds.

### How a saved day is trusted

A file being on disk does not prove it is good. So `.cache/history/manifest.json` keeps a note for every day: whether the usage table and the rewards table were each checked, a code for the exact source files it was built from, and the size and SHA-256 checksum of the saved file. A day is reused only when its note says `valid` and the file still matches its checksum. Anything else is downloaded again. A note that is missing, damaged or in an older format means nothing is trusted.

### Generations: two versions of Helium's data never mix

Helium sometimes republishes a day with corrected numbers. Each pair of snapshots (one for usage, one for rewards) therefore gets its own folder, called a generation, named like `u123-r456`.

- The first build pins the current pair. Later runs read that same pair, so every day in `history.json` comes from one version of the data.
- `--refresh` pins Helium's current pair and works on the dates you ask for, in that pair's own folder. **The earlier generation stays on disk exactly as it was.**
- A refresh downloads only what changed. Helium never edits a data file in place, so if a day's source files have the same names and sizes as before, the checked copy is copied across instead. If the snapshots have not moved at all, nothing is downloaded.
- If the pinned snapshot can no longer be read, the run stops and tells you to use `--refresh`. It never guesses a new one.

`--dry-run` prints the plan first: how many days will be reused, copied or downloaded and why, roughly how many megabytes, and any day the snapshot has no files for. It creates and changes nothing.

### One build at a time

Two terminals building into the same cache could each save an out-of-date copy of the notes over the other's. So a build takes a lock first and reads the notes only once it holds it. A second build stops straight away with a clear message and changes nothing, or waits if you pass `--wait SECONDS`.

The operating system holds the lock and releases it the moment the process ends, even if it crashes or is killed. The `.lock` file is only a label: it is still there after a crash, and the next run simply carries on. A day that was mid-download when a run died is marked `pending` and is downloaded again.

`history.json` sorts each day into one of three places.

| Where | Meaning |
|---|---|
| `days` | Complete. Both tables were read and checked. |
| `partial` | One table was checked and the other was not. `coverage` says which. Totals for the unchecked table are `null`. |
| `skipped` | Every day that is not complete, with the reason. Partial days are listed here too. |

A `null` total means unknown. It is not zero, and it does not mean hotspots were quiet. A partial day's file has empty columns for the unchecked table, so read `manifest.json` before using a file by hand and use only the tables marked `ok`.

### Use the history in a study

Three small tools connect a history build to the offline benchmark in [`research/`](../research/README.md). None of them downloads anything.

```sh
python pipeline/test_panel.py
python pipeline/overlap.py
python pipeline/panel.py --generation u123-r456
node research/run.js walkforward --panel .cache/panel.json
```

- `overlap.py` compares `history.json` with the game's `audit.json` for the days they share (September 7–27). With the same snapshots every day must match exactly. With different snapshots it lists each difference and says Helium may have revised the data.
- `panel.py` exports one generation as a private table, one row per hotspot, into `.cache/panel.json`. You must name the generation: `history.evidence()` refuses to pick one for you and never fills a gap from another generation. Hotspot keys are replaced by aliases made with a private random salt. A day whose usage table was not checked is marked as having no source, and every value in it stays unknown.
- Each saved row keeps every usage report found for that hotspot and day (`reports`), oldest first, with the time each one reached Helium. The latest is still the value, as in the game. The panel exports the older ones as `earlier`, so a study can tell what was knowable on a given morning.
- Those times are when Helium **received** a report. They are not when it was published, which can only be later. The panel says so (`availability: "received"`), and the benchmark then labels its results a revised-history replay.

### A two-day pilot before anything larger

`pilot.py` reads two days from the exact snapshots the game was built from: September 7, 2026, which must reproduce `audit.json` total for total, and May 2, 2026, which was suspected to have no usage files. `snapshots.json` is only read.

```sh
python pipeline/test_pilot.py
python pipeline/pilot.py plan
python pipeline/pilot.py probe --online
python pipeline/pilot.py run --online
```

- `plan` uses no network. It prints what would be asked for and the totals September 7 should give.
- `probe` reads metadata only and saves nothing. It says whether the pinned snapshots still exist, how many files and bytes each day has, the first and last day each table covers, when storage says each file was written, and whether publication times can be recovered. If Helium's current snapshot is a different one, its file counts are listed beside the pinned ones for comparison. Data is never read from it.
- `run` downloads the two days, builds them in their own generation, and writes totals to `pipeline/pilot.json`. The generation a plain `history.py` run reads is left alone.
- Without `--online` the last two steps refuse to start. If the snapshot has expired the pilot stops with `EXPIRED OR UNREACHABLE`. It never falls back to a different snapshot.

If Python reports `CERTIFICATE_VERIFY_FAILED`, it has no list of trusted certificates. Point it at the one macOS ships. Checking stays on:

```sh
SSL_CERT_FILE=/etc/ssl/cert.pem python pipeline/pilot.py probe --online
```

#### What the pilot found (run once, 2026-12-29)

Totals are in `pilot.json` and `pilot-probe.json`. Neither holds a hotspot key.

| | September 7, 2026 | May 2, 2026 |
|---|---|---|
| Hotspots reporting usage | 12,099 | 14,914 |
| Hotspots paid | 11,841 | 14,620 |
| In both | 11,804 | 14,589 |
| Usage only / payments only | 295 / 37 | 325 / 31 |
| Recorded zeros | 232 | 266 |
| Usage bytes | 48,683,721,018,041 | 114,944,230,916,303 |
| Duplicate or corrected reports | 0 | 0 |

- September 7 matches all 11 totals in `audit.json`. May 2 has both tables. It is not missing.
- 13.42 MB downloaded in 4 files, 4.5 seconds, 6.99 MB saved. The probe read 0.56 MB of metadata.
- Usage covers December 5, 2025 to December 26, 2026. Payments go back to May 10, 2023.
- The catalog lists only its last seven daily snapshots. The pinned pair was made on December 27, 2026, so it can be expected to drop off that list around January 3, 2027. Whether its files are deleted then is not known.
- Publication times could not be recovered. Payments files were written about an hour after each day ended. Both usage files were written on September 24, 2026, so storage says nothing about when usage first became public.
- Every usage report for a day was received inside a ten-minute window, about 1.3 to 1.6 hours after the day ended. It looks like one daily batch.

#### Which days exist (metadata only, 2026-12-29)

`coverage.json` lists every day from December 5, 2025 to December 20, 2026 in the pinned snapshots. It was made by reading manifests only: 480 small files, 2.6 MB, 24 seconds. No data file was read.

- Usage: all 381 days are present, one file each. No usage day is missing.
- Payments: 380 of 381 days. **March 29, 2026 has no payments file.** The manifest list has no entry for that day at all, so it was never added, not deleted. Usage for that day is present and is kept.
- No delete files, no day split over several files, largest file 5.7 MB.
- Download size by range: development (December 5, 2025 to October 4, 2026) 2,213 MB; reserved outcomes (October 5 to December 20, 2026) 427 MB; everything 2,640 MB.

To print the same listing as totals:

```sh
SSL_CERT_FILE=/etc/ssl/cert.pem python pipeline/history.py --dry-run --pins pipeline/snapshots.json --start 2025-12-05 --end 2026-12-20
```

### The development days (built 2026-12-29)

```sh
SSL_CERT_FILE=/etc/ssl/cert.pem python pipeline/history.py --pins pipeline/snapshots.json --start 2025-12-05 --end 2026-10-04
python pipeline/overlap.py
```

Totals for every day are in `history.json`. It holds no hotspot key.

- 304 days asked for: 303 complete, 1 with usage only, none lost. 2,200,018,862 bytes downloaded for the 302 days not already saved, in 3 minutes 46 seconds. 1.15 GB on disk.
- All 21 days the game was built from (September 7 to 27) match `audit.json` on all 11 totals.
- **March 29, 2026** has no payments file. Its 14,640 usage rows are kept. Its payment columns are empty, which means unknown. They are never filled with zero.
- **February 5, 2026** was reported twice: once about an hour after the day ended and again 13 hours later. 15,584 hotspots have two reports. 15,561 pairs are identical and 23 were raised (283.2 GB became 317.4 GB). Both reports are kept; the later one is the day's value. No other day has a second report.
- **December 9 to 23, 2025**: about 5,400 extra hotspots a day appear with a recorded zero and no payment (about 20,000 reporting against about 15,000 on the days around it). The pipeline keeps them as they are. Any study that counts "a recorded zero is a report" should look at this fortnight before trusting a count.
- Reports for a day are received 1.0 to 1.6 hours after it ends on most days. Measured over all 304 days on 2026-12-30: no report arrived before its day ended, and six days had reports two or more hours late: February 4 (12.6 hours), February 5 (the second batch, 14.9), April 14 (3.4), April 30 (2.2), June 23 (2.1) and September 17 (19.9). None was more than 24 hours late.
- No hotspot has two different amounts at the same instant on any of the 304 days. If one ever does, `ingest.py`, `history.py` and `panel.py` all stop with "Conflicting reports at the same time", whatever order the rows come in.

#### Checks added after the review of 2026-12-29

```sh
python pipeline/test_review.py
python pipeline/overlap.py
```

- `overlap.py` is now strict. It passes only if the pins are the same, all 21 days are present on both sides and all 231 totals (21 days × 11 fields) are equal. Anything else prints `FAILED` and exits with an error. Before, a run with different pins or a missing day could look like a pass.
- `panel.py` writes the export one site at a time and reads one day at a time. The 304 development days (28,428 sites) take about 38 seconds, 97 MB on disk and 419 MB of memory at the peak. The panel records a fingerprint of the private salt (`provenance.identity`) and of the day files it was built from (`days_sha256`). A study binds to both, because a different salt gives every site a different alias and so a different sample.
- The offline test of an expired snapshot no longer reaches for the network: the catalog is replaced inside the test, and `test_review.py` proves it by blocking sockets while the pilot tests run.

### The reserved days stay sealed

October 5 to December 20, 2026 is the reserved evaluation block. `history.py`, `panel.py` and the research code all refuse those days.

Since 2026-12-30 there is no switch that opens them. `history.py` and `panel.py` used to take `include_reserved=True` (and `--include-reserved`). They now take an `authorization`, and the only way to get one is `authorize.grant()` in [`authorize.py`](authorize.py). It needs a recorded approval of one exact specification in `research/approvals.json`, the go-ahead phrase, the private sampling salt, and a fresh rebuild of the specification that still matches. That file is empty, so the check refuses. `python pipeline/test_authorize.py` exercises it on a temporary copy of the project with made-up approvals. The step that turns the sealed files into a panel after a grant is [`decode.py`](decode.py), described below. It has only ever been run on invented files.

```sh
python pipeline/seal.py plan
SSL_CERT_FILE=/etc/ssl/cert.pem python pipeline/seal.py fetch --online
python pipeline/seal.py verify
```

`seal.py` copies Helium's own files for those days byte for byte into `.cache/sealed/`, writes down each file's size and checksum, and locks the folder so that nothing, this project included, can list or open it. It contains no code that can read a row. `verify` reads the bytes again only to recompute checksums.

Done once, on 2026-12-29: 154 files for 77 days, 426,521,029 bytes, in 26 seconds. No day in the block is missing a file. `sealed.json` holds those totals and one checksum over the whole list. **The contents have not been opened.** Opening them is a separate decision that comes after the evaluation decisions are locked.

### The decoder (built 2026-12-30, run on invented files only)

[`decode.py`](decode.py) is the one step that opens the sealed files. It takes an `Authorization` from `authorize.grant()`, never a yes/no switch, plus the sealed folder, its ledger and a run record that `research/confirm.js` reserved for the same specification. It checks every file against the ledger before it reads a row: a missing, changed or extra file stops it, and so does a ledger whose checksum is not the one the approved specification pins. Then it reads each file again, checks the same bytes again, and passes them through the functions the development path uses (`ingest.source_rows`, `history.usage_reports`, `ingest.reduce_rewards`, `ingest.combine`) and through `panel.py`. One authorization opens one decode, and one run record is decoded under once.

The panel it writes says where every row came from (`provenance.custody`): the specification and the run record, the checksum of the ledger file as read, every sealed file with the size and checksum of the bytes that were parsed, the fingerprint of the salt (never the salt), and the checksum of each Python file that touched the rows. `research/evaluate.js` recomputes the receipt from that list and compares it with `sealed.json`. That is one contract, written out in `evaluate.js` under "source custody" and checked across both languages by `python pipeline/test_decode.py`.

Everything above was built and tested on invented sealed files in temporary folders. `node research/rehearsal.js` runs the whole chain that way, from invented raw files to a released report. **The real sealed block has not been opened, and nothing is approved.**

The submitted development summaries were generated from measured history. The future reserved decoder and complete execution path still need synthetic rehearsal and review. No reserved outcomes are included.
