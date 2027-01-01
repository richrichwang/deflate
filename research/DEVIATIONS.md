# Deviations from the frozen protocol

Protocol 1.0 ([`PROTOCOL.md`](PROTOCOL.md), [`protocol.json`](protocol.json)) is left exactly as it was frozen. This file records every place where what was done differs from what it says. Entries are only ever added.

Times are local (MST, UTC−7) and come from file timestamps and saved command logs.

## D1. The reserved days were downloaded before the lock

**Recorded 2026-12-30.**

**What the protocol says.** Section 5, condition 2: "No outcome from October 5 onward has been downloaded or examined." `protocol.json` carries the same condition.

**What happened.** On 2026-12-29, at Richard's instruction ("Everything, sealed" and then "Download all 381 days ... Store the reserved files separately ... Integrity checksums are permitted"), Helium's files for October 5 to December 20, 2026 were copied to this computer. **That breaks the "downloaded" half of the condition.** It was done knowingly. It is not compliant with protocol 1.0 as written, and nothing here claims otherwise.

**What was done to the reserved days, by kind of access.**

| Access | Reserved days (2026-10-05 to 2026-12-20) | Evidence |
|---|---|---|
| Listed from metadata | **Yes.** File count and file size for each of the 77 days and both tables, read from Iceberg manifests. Twice at 22:49–22:50 (the listing), once more at 23:53 (inside the sealed copy). The probe at 22:26–22:27 had already shown the tables reach 2026-12-26. | `.cache/logs/2026-12-29-download/metadata-listing-full.json`, `list.py`, `list2.py` |
| Fetched | **Yes.** 154 files, 426,521,029 bytes, by `pipeline/seal.py fetch --online`, 23:53:38 to 23:54:04. | `sealed-copy.out`, `pipeline/sealed.json` |
| Hashed | **Yes.** SHA-256 of each file's bytes when it arrived, and once again by `seal.py verify` (three runs, all 154 matched). | private ledger beside the sealed folder |
| Decoded (rows read) | **No.** `seal.py` has no code that can read a Parquet file, and a test checks that. | `pipeline/test_seal.py` |
| Aggregated (counts, totals, any statistic of the contents) | **No.** | – |
| Built by the ordinary history builder | **No.** It ran for 2025-12-05 to 2026-10-04 only. Its manifest and `pipeline/history.json` hold no day after 2026-10-04. Since 23:5x that evening it also refuses those days. | `development-build.out`, `.cache/history/manifest.json` (304 days, last 2026-10-04) |
| Exported to a panel | **No.** No panel file has ever been written. | `.cache/panel.json` does not exist |
| Printed or shown to a person or a model | **Sizes only.** Shown in the working session: the total size of the reserved range (426.5 MB: usage 223.5 MB, payments 203.1 MB), the same for August 10 to December 20, and the size and file count per calendar month for October, November and December 2026 (185, 165 and 101 MB). Per-day sizes for the reserved days exist in one private log file and were not printed. No row, count of hotspots, traffic or payment figure was seen. |
| Used for any decision | **No.** No model, rule, threshold or date was changed after the listing. The five decision dates were fixed earlier the same day, from the calendar alone. |

**What a file size can leak.** A day's file size grows with the number of hotspots that reported that day. So monthly sizes are a weak, network-wide signal of how many hotspots reported. They say nothing about any one site, board or plan, and no eligibility or scoring rule uses them. This is disclosed, not waved away.

**Where the files are.** `.cache/sealed/` inside the private cache, which git ignores. The folder holding the files has had every permission removed since 23:54:04, in the same process that wrote the last file. For the 26 seconds of the copy the folder was readable by this user account.

**What is not known.**

- Whether any other program on this computer read the files during those 26 seconds, or since by changing the permissions back. Nothing in this project did. This was not checked by looking inside the folder, because looking is itself access.
- Whether the snapshot's reserved days differ from what Helium serves now. Not checked, and not to be checked until the evaluation is authorised.

**Nothing was paused or deleted.** The copy had finished before the review arrived. Files and logs are kept as they are. The command logs were copied from temporary storage into `.cache/logs/2026-12-29-download/` at 00:34 on 2026-12-30.

**What this means for claims.** The reserved outcomes are unopened, and the evaluation can still be an untouched one in substance. It cannot be described as carried out under protocol 1.0 without this note. The proposed amendment ([`PROTOCOL-AMENDMENT-DRAFT.md`](PROTOCOL-AMENDMENT-DRAFT.md)) replaces "downloaded or examined" with a rule about decoding, and is for Richard to accept, change or reject.

## D2. File sizes for reserved months were printed

**Recorded 2026-12-30.** Covered in the table above. Listed separately because it is a different act from the copy: it happened at 22:50, before the copy, as part of answering "which days exist". The saved `pipeline/coverage.json` keeps only the number of files per reserved day. From now on no listing prints sizes for reserved days at any level finer than the whole block.

## D3. Protocol 1.0's decision clock cannot be met by the data

**Recorded 2026-12-30.** Not an act, but a fact found while checking the review, and it changes what can be claimed.

Protocol 1.0 decides at 00:00 UTC on day *t* and requires a report for each of the 14 days ending at *t*−1. In the 304 development days no report was received before its own day ended (earliest 1.04 hours after, latest 19.85). Counted on the 17 development decision dates with no plan made and nothing scored (`node research/qa.js`, [`reports/2026-12-30-development-qa.md`](reports/2026-12-30-development-qa.md)): **0 eligible sites on every date** under 1.0's clock.

- The harness has not been changed to hide this. `buffer: 0` (1.0) remains the default, and a run on real history that finds no usable comparison stops and lists the dates.
- The counts above were made from the development days only, with a throwaway alias salt kept in `.cache/qa/`. The reserved days were not in the panel, and the script refuses a panel that reaches them.
- Any evaluation that uses a different clock is an evaluation under an amended protocol, and must say so.

## D4. Development-only timing counts were made before an amended protocol exists

**Recorded 2026-12-30.** The review's handoff allowed "strictly factual ingestion and timing checks" on development data. Under that allowance these were computed and shown, on 2025-12-05 to 2026-10-04 only: hours between a day's end and the receipt of its reports; how many hotspot-days carry more than one report; and, per development decision date and clock, the number of sites with any report, with all 14 days, eligible, lost by reason, and the number of usable past weeks per board. No traffic total, no plan, no score, no site name.

They are listed here because they inform a choice in the amendment (the buffer day, and question 4 on thin scenario sets), and anyone judging the final result should know that choice was made with these counts in view.

## D5. A development comparison was scored under settings protocol 1.0 does not contain

**Recorded 2026-12-30.**

**What the protocol says.** Protocol 1.0 names a development range and a set of plans. It has no buffer day, no single candidate and no `exact+topup` plan. Its development range includes the September 7 and September 21 decision dates.

**What happened.** On 2026-12-30, at Richard's instruction (his eleven decisions of that day and the second review's `Signal-v2-Next.md`), a development comparison was run under the draft of protocol 2: fifteen decision dates from February 9 to August 24, 2026, one buffer day, `exact+topup` against equal shares. The configuration, the dates and a fingerprint of every board were written to `reports/2026-12-30-development-plan.json` (sha256 `05829c9c…2d9b`) before any plan was made or any outcome scored. The scores are in `reports/2026-12-30-development.json`. September 7 and 21 were not scored. Nothing from October 5 onward was read.

**Exposure.** The comparative outcomes of those fifteen dates are now known to Richard and to the model that wrote the method. The method, the settings and the tie rules were fixed before the scores. Any later change to them is made with these outcomes known. That includes the price: the comparison found the candidate ahead at the fixed $2 and behind at $1 and at recorded daily prices, and nothing was changed in response.

**Also run that day, on development days only:** the daily-price diagnostic (`reports/2026-12-30-development-prices.json`) and the first real run of the reporting-gap study under the definition approved on 2026-12-29 (`reports/2026-12-30-gap-study.json`).

## D6. The sampling identity was created after the QA counts

**Recorded 2026-12-30.**

**What happened.** The private sampling salt was created once on 2026-12-30, with the project's own generator, after the development-only timing counts of D4 (which used a separate QA salt) and before any development score. Its fingerprint is `a0aa486f609b3ad5`. One verified private copy is kept outside the repository. The salt decides which sites land on which board, so it was made before the scores and is not remade. No count from the QA salt was used to choose it: it is random.

## D7. The reserved-day guard was a plain switch until the second review

**Recorded 2026-12-30.**

**What happened.** Until 2026-12-30 the Python pipeline guarded the reserved days with a true/false flag (`include_reserved`, and `--include-reserved` on the command line). The saved logs show no run that used it. It has been replaced by a check that needs a recorded approval of one exact specification (`pipeline/authorize.py`). Likewise the approval list sat inside a file the specification's checksum covers, so recording an approval would have changed the checksum being approved. It now sits in `research/approvals.json`, which is empty. Nothing was approved under either arrangement.

## D8. The cash ledger and the comparison path were unified after the development reports were written

**Recorded 2026-12-31.**

**What happened.** The development reports of 2026-12-30 were produced by code that held three copies of the daily cash step: the fixed-price ledger in `dist/engine.js`, a daily-price copy in `research/prices.js`, and the continuation after day 14 in `research/lib.js`. The daily-price replay also built its own boards and grant rows. An independent review showed, on a made-up panel, that this second path accepted a scoring window with a usage day missing and reported +113.223 GB, where the ordinary scorer refuses the window.

**What was changed.** There is now one daily step (`dist/engine.js` `step`), used by all three. Every comparison goes through `research/compare.js`: each decision is made once, both grant vectors and the ordered sites are written to a private commitment before any score, and both price paths are replayed against it. A date with a missing daily price is unavailable for the daily path only and leaves both matched columns.

**Does it change a reported figure?** The method is unchanged; only its implementation was merged. The failing regression tests were written first (`tests/ledger.test.js`, `tests/compare.test.js`). The dated reports are records and were not edited. See `research/reports/2026-12-31-errata.md` for what was re-checked.

## D9. The written eligibility rule and the protocol label were incomplete

**Recorded 2026-12-31.**

**What happened.** The draft revision described an eligible site as one with reports visible for each of the 14 days t-15 to t-2. The code has always also required those 14 days to add up to more than zero bytes. On the development plan this is the difference between 172,905 complete observations and 172,464 eligible ones: 441 complete all-zero observations were excluded. The rule in the code was the intended one; the text was short. Separately, a summary produced under the draft settings carried the label `protocol: "1.0"`.

**What was changed.** The rule is now stated in full in the draft documents and is an executable function with tests (`research/walkforward.js` `clock`, `tests/clock.test.js`). New output names the document that governed it. Protocol 1.0 itself is unchanged, and the dated reports keep their original label; the erratum file says which label to read them under.

## D10. A further exploratory experiment was designed, and run on invented data only

**Recorded 2026-12-31.**

**What happened.** `research/SIZING-DESIGN.md` describes one experiment (`sizing-1`): the same boards, three arms, the planner sized at the recorded price of day t-2 instead of $2. The design file was written and its sha256 recorded before the code existed. The code (`research/sizing.js`) was then run on made-up panels and made-up prices only. It refuses real development records unless `research/experiments.json` holds an entry for this experiment and this exact design file. That record is empty.

**Why it is recorded.** The development dates have already been used to study the candidate. Any result of this experiment on them would be exploratory. It introduces no new candidate for the reserved days and changes no benchmark, default or primary rule.

## D11. The price-sizing experiment was authorized and run once on the development records

**Recorded 2026-12-31.**

**What happened.** On 2026-12-31 Richard told the coding assistant, in the working session, to run the sizing experiment. That instruction was recorded as one entry in `research/experiments.json`, against the sha256 of the design file (`a57548ef…`). The entry was written into the file by the assistant on Richard's instruction, not typed by Richard, and it says so. Before the run, `research/SIZING-DESIGN.md` and `research/sizing.js` were compared with the copies backed up before the authorization and were byte-identical (`sizing.js` sha256 `683fb688…`). The experiment was then run once on the private development panel. A second run into a scratch folder gave byte-identical output.

**What was added or changed to do it.**

- `research/sizing-run.js`, a runner with no method in it: it loads the panel and the recorded prices, calls `sizing.js` once and writes two files. It was written after the authorization. `sizing.js` itself was not edited.
- The runner refuses a panel that reaches October 5, 2026 or later.
- `tests/sizing.test.js` used to assert that the authorization record was empty. It now asserts that the record holds exactly this one entry, that the entry does not cover a changed design, and that an empty record still refuses. Two tests were added: the dated report agrees with itself and with the December 30 recorded-price report, and the runner refuses a panel that reaches the reserved days.
- One new private commitment file was written under `.cache/dev/commitments/` before scoring, as for every comparison.
- The aggregate file, the research note and the Findings page gained a section for this result, through their builders, with checks that fail if the report or its design file changes.

**The result.** `research/reports/2026-12-31-sizing-1.md`. On the 14 matched dates (140 boards), valued at recorded daily prices: last-price plan minus $2 plan +12,378.11 GB (14 of 14 dates ahead); last-price plan minus equal shares +10,965.32 GB (14 of 14); $2 plan minus equal shares −1,412.79 GB, which is the December 30 figure, reproduced. By the reading rule fixed in the design, this is *consistent with* sizing at an unrealistic price explaining the loss.

**What limits it.** The price of day t-2 is treated as known at the decision, and no publication time has been verified. The last-price plan funds 8.6 of 20 sites on an average board and disburses more money ($8,855.92 against $5,709.38 for equal shares), so part of its lead is a larger spend. The day-21 follow-up was not part of the design. The dates had already been used to study this plan, and exactly one rule was tried.

**What it does not change.** Protocol 1.0, the draft revision, the $2 benchmark, the provisional default (equal shares), the five reserved dates and their candidate. The approval record for the reserved evaluation is still empty and the reserved days were not opened. Whether a price-aware plan should become a candidate in a future protocol version is Richard's decision and would need a new, versioned document.
