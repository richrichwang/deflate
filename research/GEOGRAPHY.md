# Geography and the heartbeat check

**Status: built and tested offline on invented data. Twenty-nine real days of heartbeats, August 10 to September 7, 2026, were downloaded and checked as counts only on December 31, 2026, with Richard's approval (sections 10 and 12). The first of the two joins has run on real rows, once (section 16). The second has not. On December 31, 2026 the metadata of two tables (column names, types, partition rule, snapshot list) was read once, and then one table's manifest list, each with Richard's approval. It showed that the real table is not shaped the way the reader assumes, so the pilot is held. The reader has since been given a rule for the table's `lat` and `lon` (section 8) and for its trust number (section 9), tested on invented rows only. Richard approved the grid, the trust rule and one day of data. That day met one of the pilot's own stop rules (section 10), so the rest of the pilot is held. The likely reason is now known: one site in six is a data-only hotspot, which is not expected to send heartbeats (section 11).** Nothing here is a finding about a real network. The screen at `#geo` shows an invented region and says so on the map, the table, every tooltip and every export.

This file says what the code does, what the probe found, what is still unverified about the source, and what a first bounded pilot would fetch if a person approves it.

| Part | File |
|---|---|
| Reader, two joins, privacy gate, probe | `pipeline/geo.py` (standard library only) |
| Its tests and the invented fixture | `pipeline/test_geo.py`, `pipeline/fixtures/geo/` |
| Region metrics, rankings, experimental planner | `research/geo.js`, `tests/geo.test.js` |
| Builder for the invented example | `tools/build_geo.py` writes `dist/geo.json` |
| The screen | `dist/geoview.js`, `dist/geo.css`, checked by `tests/geo_smoke.py` |

## 1. What is verified and what is not

On December 31, 2026 the opt-in probe of section 2 ran once: two requests for table metadata, no data rows. Metadata says what a column is called and how it is typed. It does not say what a value means, so units and trust rules are still open, and no heartbeat row has been read.

**The main finding is a correction. The position is `lat` and `lon`, two doubles, not an H3 cell index.** The reader in `pipeline/geo.py` was written for a cell index, so it cannot place a real row yet.

| Subject | Documented or assumed before | After the probe | What was found, or what is still needed |
|---|---|---|---|
| Schema | `hotspots.heartbeats` holds validated heartbeats with position and trust information | Read from metadata | 12 columns, listed below. Only one schema is listed, so the columns have not changed since the table was made. |
| Units | Timestamps are microseconds (the Iceberg rule). Other numeric columns: unknown | Open | The three time columns are `timestamptz`. `distance_to_asserted` (64-bit integer) has no stated unit. No column carries a description. A person reads the documentation and records each unit. |
| Time zone | Timestamps are UTC | Read from metadata | Every time column in both tables is typed "timestamp with time zone". |
| Partitions | One partition per UTC day | Read from metadata | One rule: the day of `received_timestamp`. There is no second rule. |
| Location encoding | The position is an H3 cell index stored as a 64-bit integer | **Corrected** | `lat` and `lon`, two required doubles. `check_h3_values()` does not apply to this table. The reader now has a latitude and longitude grid for such a pair (section 8), tested on invented coordinates. No real value has been checked against it, so this check stays open. |
| Trust semantics | Some column values mark a heartbeat as validated | **Corrected in shape, open in meaning** | Trust is a number, `location_trust_score_multiplier` (double), not a label. `location_source` (text) and `location_validation_timestamp` (may be empty) sit beside it. Which values count as validated is not known. |
| Received time | Not known whether the table gives one | Read from metadata | `received_timestamp` exists beside `heartbeat_timestamp`, and it is the partition column. The joins' "seen by the cutoff" rule has a real column to use. |
| Source availability | The table can be read through the public catalog the project already uses for usage and payments | Read from metadata | Both requests were answered: 540,546 bytes together. |
| Which days the table holds | Not known | **Probable, not proven** | The manifest list shows days from October 3, 2023 to December 31, 2026. All 55 pilot days (2026-08-10 to 2026-10-03) lie inside one manifest that spans most of that history. A manifest's range gives its first and last day, not every day between. Section 2. |
| Asserted location | A backfilled asserted location exists and can be null | Partly read | `asserted_location` is a text column on every heartbeat row and may be empty. Whether it is the location at the time of the heartbeat or a later backfill is not known. The code still never places a site by it; see section 3. |
| `rewards.covered_hexes` | Ends on July 5, 2026, so it cannot describe September coverage | Consistent, not proven | One snapshot is listed, written July 6, 2026 at 01:03 UTC, and nothing has been written since. The day range of its rows is not in table metadata. Its position column, `location`, is a 64-bit integer. The code does not use this table. |
| H3 bit layout in `geo.py` | Mode, resolution, base cell and digits are read by bit arithmetic written from the published layout | Not verified against the H3 library | Unchanged. The pilot does not use it: the grid chosen for `lat` and `lon` is the plain one of section 8. The library is not installed here. |

**The columns of `hotspots.heartbeats`**, as the catalog gave them. Names and types only; no value was read.

| Column | Type | May be empty | What the reader would use it for |
|---|---|---|---|
| `hotspot_pubkey` | text | no | the site. Private: never exported |
| `received_timestamp` | timestamp with time zone | no | "received" |
| `heartbeat_timestamp` | timestamp with time zone | no | "observed" |
| `device_type` | text | yes | not used |
| `lat` | double | no | the position, through the grid of section 8. Private: exact coordinates |
| `lon` | double | no | the position, through the grid of section 8. Private: exact coordinates |
| `coverage_object` | text | no | not used |
| `location_validation_timestamp` | timestamp with time zone | yes | open: part of the trust rule, perhaps |
| `distance_to_asserted` | 64-bit integer | yes | open: unit unknown |
| `asserted_location` | text | yes | a cross-check only |
| `location_trust_score_multiplier` | double | no | trust, once a person records the numeric rule |
| `location_source` | text | no | open: part of the trust rule, perhaps |

Files are sorted by `hotspot_pubkey`, then `received_timestamp`. The table's own property says it was made on March 26, 2026.

The reader enforces this table. `read_tables()` refuses to run unless a verification record says that schema, units, time zone, partitions, location encoding and trust semantics were each checked, and that the record matches the declaration in use. The only record in the repository is the one for the invented fixture, and it opens only tables that say they are invented. The record the real probe wrote is kept privately. It marks schema, partitions, time zone and availability as checked, leaves units, location encoding and trust semantics unchecked, and lists the two differences above, so it cannot open the reader either.

## 2. The opt-in metadata probe (run once, December 31, 2026)

```
python3 pipeline/geo.py probe                                  # prints what it would request and what the real run found; contacts nothing
python3 pipeline/geo.py probe --allow-network --out FOLDER     # the real thing. Ran once. Needs a person's approval each time.
```

Without the flag the command prints two requests and stops. With the flag it makes exactly those two requests, for table metadata only (column names and types, partition rule, snapshot list and summaries) for `hotspots.heartbeats` and `rewards.covered_hexes`. It reads no data file. It writes one file, `geo-verification.json`, into the folder given with `--out`, and refuses a folder inside the repository.

**What the run was.** Two requests, both answered, 521,129 and 19,417 bytes. Both answers are kept byte for byte in a private folder outside the repository, with their sizes and SHA-256 values, so nothing has to be asked again to re-read them. The first attempt failed before any answer arrived: the Python used has no certificate list of its own, so it could not verify the catalog's certificate. Nothing was received. The second attempt named the system's certificate list in `SSL_CERT_FILE`; verification stayed on.

**What the snapshot list of `hotspots.heartbeats` shows.**

| Fact | Figure |
|---|---|
| Snapshots listed | 712, from December 24, 2026 02:37 UTC to December 31, 2026 21:50 UTC. About eight days are kept; older ones have expired. |
| Writes | 703 appends, one about every 16 minutes: about 12,000 rows and 3.7 MB each. That is about 90 a day, 1.1 million rows and 342 MB. |
| Daily rewrites | 9, at about 02:30 UTC. Each turns one day's 91 files into one file. Median after the rewrite: 10,401,509 bytes and 1,117,631 rows. Median before: 342,179,110 bytes. |
| The summaries' "total" figures | In all 703 appends, "total records" equals "added records". The totals repeat the last write. **They do not give the size of the table.** |
| Delete files | Not settled. The summaries say none, but their totals are the unreliable ones in the row above. |

**What it did not show.** Table metadata does not list the day partitions, so the probe alone could not say whether the table still holds August to October 2026, or what those days weigh.

**The manifest list, read afterwards the same day** (approved separately: "Read one more metadata file to learn whether Aug to Oct is still held. No rows"). One file of 13,559 bytes, fetched once with the project's existing read-only reader and kept privately with its checksum. A manifest list has one entry per manifest: the first and last day the manifest covers and how many files and rows it lists. It holds no data row. `days_held()` in `pipeline/geo.py` read it, and `python3 pipeline/geo.py days --manifest-list FILE` repeats that from the saved file with no network.

| Question | Answer |
|---|---|
| Entries | 84. None is a delete manifest, none uses another partition rule, none lacks its day bounds. |
| The table's first day | October 3, 2023. The table's "made on" property says March 2026, so earlier days were loaded into it. |
| The other 83 entries | Together they cover December 30 and 31, 2026 only: the recent writes not yet folded in. |
| The one wide entry | It starts on October 3, 2023 and runs past the pilot's last day. It also covers October 5 to December 20, 2026, so only its two bounds were used; its file and row counts were not read. |
| The pilot's 55 days | All lie inside the wide entry. **Probably held, not proven**: no entry names them one by one. |
| What a pilot day weighs | Not learned. The manifest list does not give data bytes. The 10.4 MB estimate still rests on late December. |

**What would settle it.** That one wide manifest lists each data file with its day and size. It also lists the files of October 5 to December 20, 2026, so it could only be read by code that keeps the pilot's days and discards the rest unseen. That is a further step and has not been approved or done.

**A fault the first reading exposed.** The first version of `days_held()` skipped the wide entry whole, because it touches reserved days, and then reported all 55 pilot days as "not held". That evidence does not support that answer. A test was added and failed, and the function now uses such an entry's two bounds, and nothing else from it, to mark an asked day as possible.

**What the first real run exposed in the probe itself, now fixed** (failing tests first, in `pipeline/test_geo.py`):

- The probe meant to size the pilot from the summary's total bytes. That figure is one write, not the table. The record now carries a `sizing` block taken from the daily rewrites, and says "unknown" when there are none.
- The probe did not compare the columns with what the reader assumes. The record now lists each difference and sets `pilot_held`.
- A failed connection was recorded as an error type with no cause. The kind of failure is now kept (not its text, which can name local files), and the command says what to do about a certificate failure.
- A snapshot written inside October 5 to December 20, 2026 is now counted and nothing else is read from it. None of the 712 listed was written then.

The private record was rebuilt from the two kept answers, with the network switched off, after these fixes. No third request was made.

## 3. The two joins

They answer different questions and are kept apart in the code. A test fails if one feeds the other's result into a planner.

### Join 1: which cell was a site in, as known at the decision cutoff?

For each period the cutoff is 00:00 UTC on its first day. The eligible sites are those that filed a usage report in the 28 days before the cutoff and were not already 14 days into a silence. For each eligible site the join takes the most recent trusted position that was both observed and received before the cutoff, and no older than the freshness window (28 days by default).

- A position observed or received after the cutoff is never used. Nor is one observed after the site's usage reports stopped.
- Today's location is never used for a past period. An asserted location is only compared with the result afterwards and never places a site.
- A site seen in a new cell counts as moved once the new cell has been seen twice. It is flagged. Seen once, or seen in two cells that alternate, it is "conflicting" and is not placed.
- Exact duplicate rows are dropped and counted. Two different usage reports for one site and day are refused.
- Every eligible site lands in exactly one category: located, missing, stale, conflicting or unmatched (a position that is not on the grid). Site counts and bytes are checked to add up to the eligible totals exactly; a mismatch stops the run.
- The join is repeated with freshness windows of 7, 14, 28 and 56 days and the differences are published beside the result.

### Join 2: did a 14-day gap in usage reports coincide with continued heartbeats?

A gap is the approved definition in `research/gaps.js`: 14 calendar days in a row with no usage report, each day covered by the usage feed. `tests/geo.test.js` checks that both implementations find the same gaps on the fixture. Each gap gets one of three outcomes:

- **Continued validated heartbeat**: at least one trusted heartbeat day inside the 14 days.
- **Silence on both complete feeds**: no heartbeat, and both feeds were complete on all 14 days.
- **Insufficient coverage or linkage**: a heartbeat day was partial or missing, or the site was never seen in the heartbeat feed before the gap. A source outage is never read as silence.

For comparison, the same 14 days are checked for sites of the same prior-traffic class that kept reporting. The published figures carry their denominators.

**Heartbeats from an outcome window never enter that window's planner.** Planner inputs can only be made from a decision-time view, which holds no row at or after the cutoff. `planner_inputs()` refuses a validation result and refuses a view cut later than the grouping. A test rewrites every row after the cutoff and checks the planner inputs do not change by one byte.

## 4. Privacy rules

- Joined rows, positions, keys, aliases and movement stay in memory or in a private folder the caller names. `write_private()` refuses any folder inside the repository.
- The public file is built from an allowlist. A field not on it stops the export. So does any text value that looks like a key, a coordinate pair or a home-folder path.
- A cell is published only with at least 20 distinct eligible sites in the period, at least 5 sites on each side of the gap / no-gap split, and no single site carrying more than 50% of a published byte total. The heartbeat split is published only with at least 5 gaps on each side, and with either no unchecked gaps or at least 5.
- A cell that fails is withheld whole: no count, no bytes, no reason. Then more cells are withheld until what is left inside every published block and region total is at least two cells that pass the rule together, so subtraction gives nothing away.
- Tests attack the invented example the way a reader could: across metrics, across parent and child totals, across the two sides of a split, and across periods. The check solves the published totals as linear equations and fails if any withheld value is fixed by them.
- These are starting values. On real data a person must review the cell size before anything is published; a coarser cell is the first remedy.

## 5. A bounded development-only pilot (step 1 has run; steps 2 to 4 are held)

`python3 pipeline/geo.py plan` prints this plan. All days are development days. The last day requested is October 3, 2026. **October 5 to December 20, 2026 stays closed.**

| Step | What | Day partitions | Bytes |
|---|---|---|---|
| 1 | The metadata probe of section 2 | 0 | **Ran December 31, 2026:** 540,546 bytes of metadata. |
| 2 | One heartbeat day, 2026-09-07, an existing pilot day. Check position values, trust values, duplicates, and how many usage keys of that day link to a heartbeat key. | 1 | Estimate, not confirmed: about 10 MB if that day was rewritten as one file like the recent days; about 342 MB if not. The day is probably held (section 2). |
| 3 | 2026-08-10 to 2026-09-06, the 28 days before the 00:00 UTC cutoff of 2026-09-07. Run join 1 once. | 28 | Estimate, not confirmed: about 0.3 GB. |
| 4 | 2026-09-08 to 2026-10-03, the 14-day windows of gaps that start 2026-09-07 to 2026-09-20. Run join 2 once. | 26 | Estimate, not confirmed: about 0.3 GB. |

**The whole pilot is about 0.6 GB if every day is one rewritten file of the size seen for recent days.** That is an estimate from nine days in late December, not a measurement of the days the pilot wants. Step 2 measures one day before the rest is asked for.

**Held until** (the plan's own first stop rule was met: the columns differ from what was documented):

1. ~~The grid approved.~~ **Done.** Richard approved 0.1° cells in half-degree blocks on December 31, 2026, before any row was read (section 8).
2. ~~The trust rule approved.~~ **Done.** Richard approved "trusted at 0.25 or more" on December 31, 2026, before any row was read (section 9).
3. ~~The stop rule that was met.~~ **Done.** Richard approved the change proposed in section 11 on December 31, 2026. The original rule and its result stay on record.
4. ~~A signed verification record.~~ **Done.** Richard signed on December 31, 2026 for August 10 to September 7 (section 13). Step 4's days need a new signature.
5. **The manifest read for the 26 days of step 4.** It was approved for September 7 and for step 3's 28 days only.
6. ~~The verification record's grid.~~ **Done in section 13.** The probe's record had to be able to say which grid was approved, so that the reader's check of the record can pass for a real table. With tests on invented input.
7. **Approval** of step 4 by Richard.

**Reuse.** Every date is one the project already holds usage and payment files for, under the snapshots pinned in `pipeline/snapshots.json`. September 7 to October 4 are days the teaching boards already used, so the pilot spends no untouched development window on outcomes. Only about eight days of heartbeat snapshots are listed, so a snapshot id alone would not keep a fetch repeatable: each saved file would be pinned by its checksum in a new file. A day already saved is not fetched again.

**Stop if:**

- the probe finds a column, partition rule or time zone that differs from the documentation (**met on December 31, 2026**);
- one day partition is larger than 500 MB, or the formula puts steps 3 and 4 together above 10 GB;
- any latitude is outside −90 to 90, any longitude is outside −180 to 180, or one of the two is empty without the other (the reader refuses each of these by itself);
- any position is exactly 0, 0, or more than 1% of sites are seen in more than one cell on the one day of step 2: stop and decide what that means before step 3;
- fewer than 90% of the usage keys of 2026-09-07 link to a heartbeat key (**met on December 31, 2026: 80.8%**, section 10);
- any request would touch 2026-10-05 or later, or a table other than the two named;
- the heartbeat table has delete files, a second partition rule, or a file format other than Parquet.

**Privacy in the pilot.** Raw rows, keys, positions and movement go to a private folder outside the repository. `lat` and `lon` are exact site coordinates: they are turned into a cell as they are read, never saved outside the private folder and never sent to a map tile or analytics service. Only output that passes the privacy gate may be published, and only after a person has reviewed the cell size. Reading Parquet needs `pyarrow`, which the system Python does not have; the reader says so and stops.

## 6. Decision use

`research/geo.js` gives five region metrics, each with a unit and a denominator: sites with a gap, gap rate, prior GB at gap sites, share of the cell's baseline GB, and heartbeat agreement. Each metric has its own ranking. Ties go to cell-id order, so the order is the same on every run. When a cell ranks low by count but high by share of traffic, the screen says so in words.

**The traffic-versus-presence planner is experimental.** It compares two aims under one HNT budget: serve the most GB, or keep the most regions with at least one site open on day 14 of the modeled 14-day ledger. Every cash figure comes from the production ledger (`runSite` in `dist/engine.js`). A site that is not open on day 14 is a modeled closure, not a real one.

- The solver is exact for this model. On 300 seeded random cases (6 sites, 3 regions, budgets of 2 to 10 HNT) it matched full enumeration in all 300, for both aims and for the whole trade-off curve.
- The greedy rule is a **heuristic** and is labelled as one. On the same 300 cases it equalled the enumerated optimum in 280 cases for the traffic aim (mean shortfall 0.024% of served GB, worst 3.69%) and in 290 cases for the presence aim (it never kept fewer regions; mean shortfall 0.116% of served GB, worst 17.66%). The screen uses the exact solver, not the heuristic.
- These cases are invented. The numbers measure the solver, not a network.
- Nothing in `research/walkforward.js`, `evaluate.js`, `development.js` or the scored challenge loads this code. A test checks that.

## 7. Limits

- **Positive traffic is not radio coverage.** A cell with traffic says a report was filed there. It does not say a phone could connect across the cell.
- **A place name is never geocoded.** Cells are grid ids. The example grid is abstract and stands for no real place.
- **The latitude and longitude grid is not equal-area and is not H3.** Its limits are listed in section 8.
- **Presence is a proxy.** One open site in a region says nothing certain about reach, overlap with other sites, or traffic that moves to a neighbour.
- **A gap is no report for 14 days.** It is not a closure, and nothing here says why a site was silent.
- **A heartbeat is a claim by a device, checked by the network's own rules.** "Trusted" means whatever the trust columns mean. The real table gives a number, `location_trust_score_multiplier`, and what its values mean is not verified yet.
- **Revised history.** A table read today shows what it says now, not what could have been read on the decision day. The joins respect a "received" time where the source gives one. The real heartbeat table has one, `received_timestamp` (read from metadata on December 31, 2026); whether rows are ever rewritten with a changed value is not known.
- **The example is large on purpose.** It uses about 3,200 invented sites so that some cells pass the privacy rule. A real region at this cell size may show far fewer cells, or none.

## 8. The latitude and longitude grid (built December 31, 2026; invented coordinates only)

The probe showed that the heartbeat table gives a position as two numbers. The reader had no way to place such a pair. It has one now. Richard chose a plain grid defined here over the H3 library, which would have needed a package installed.

**The rule, in full.**

```
row    = floor((latitude + 90)   × cells per degree)     the pole itself goes in the top row
column = floor((longitude + 180) × cells per degree)     180 east is the same line as 180 west
cell   = "g<cells per degree>.<row>.<column>"            for example g10.1300.799
block  = the square of N by N cells that contains the cell
```

A cell holds its south and west edges, not its north and east ones. The rule uses the standard library only, needs no network, and can be checked by hand. The code is `grid_cell()`, `grid_block()`, `grid_bounds()`, `grid_area_km2()` and `check_grid_values()` in `pipeline/geo.py`.

**Exact arithmetic.** A computer stores −64.2 as a number a hair south of −64.2. Ordinary floating-point arithmetic rounds on the way and puts that point in the cell north of the line; the point as stored is south of it. The rule works in whole numbers on the value exactly as stored, so a point one step from a line cannot land in the wrong cell. A test compares it with exact fractions on 33,676 points at four grid sizes, including values on, just under and just over cell lines.

**What the reader does with it.** A declaration names the encoding `latlon-grid` and a grid of two whole numbers: cells per degree (1 to 100) and cells per block side (2 or more). The heartbeat table then has the columns site, observed, received, lat, lon and trust.

- Each pair is checked and turned into a cell as the row is read. Only the cell is kept. A test checks that no coordinate is left in what the reader holds.
- A latitude outside −90 to 90, a longitude outside −180 to 180, a value that is not a number, or one of the pair without the other stops the read. The message never repeats the value.
- A pair at exactly 0, 0 is a real point in the ocean and a common stand-in for "no position". It is placed and counted, not hidden, so a person can decide what it means.
- A verification record written for one grid does not open a table declared with another.
- There is no asserted-location table on this grid. The real `asserted_location` is text in an encoding nobody has checked, so it is not compared, and the cross-check reports "not compared on this grid".
- A trust column of numbers is refused unless the declaration gives a numeric rule (section 9).
- Real cells still cannot be drawn or published. `build_public()` refuses anything but the abstract grid.

**Checked end to end.** The whole invented example region (about 3,200 made-up sites, three periods) was run twice: once as abstract cells, and once as made-up coordinates in the open South Pacific, placed so that each abstract cell is one grid cell and each abstract block one grid block. Both joins, the privacy gate and every published number came out identical. One difference is by design: a grid over the whole Earth has no "off the grid", so the *unmatched* category is always empty and a stray position lands in a cell of its own.

**Checked by breaking it.** The rule was broken on purpose in a scratch copy, one change at a time (plain floating-point arithmetic, no wrap at 180, a coordinate repeated in an error message, a record for another grid accepted, and so on). Seventeen breaks, and the tests catch all seventeen. On the first pass they caught 13 of 15. One miss was a real gap (a repeated row judged by its cell, not by the row), now covered by a new test. The other was a break that could never be reached, replaced by two that can.

**Speed.** On an invented table of 1.12 million rows, the size of one settled real day, with 40,000 distinct points, converting took under half a second, and about 3 seconds if every row were a new point. That is a measurement of this laptop on made-up rows, not of a real day.

**The grid for the pilot: approved by Richard on December 31, 2026, as proposed.**

| | Approved |
|---|---|
| Cells per degree | 10. A cell is 0.1° on a side. |
| Cell size | About 11 km north to south everywhere. East to west about 10 km at 25° north, 8.5 km at 40°, 7.4 km at 48°. About 112, 95 and 83 km². |
| Block | 5 by 5 cells, half a degree on a side. |
| Why | Coarse on purpose. A cell is shown only with 20 or more sites, so a small cell would mostly be hidden, and a large one says less about where a site is. It is a first guess at that trade, not a measured optimum. |
| When it can change | A different grid from here on is a new recorded decision with its reason, and results on both grids are kept. Several sizes are not tried to see which looks best. |

It was written, and approved, before any heartbeat row was read, so it cannot have been fitted to the data. It is in `geo.py plan` under `grid`.

**Limits of this grid.**

- **Not equal in area.** Cells keep their height and narrow toward the poles: at 60° a cell has about half the area of one at the equator. A count per cell is not a density. `grid_area_km2()` gives the area to report beside it.
- **Squares, not hexagons.** A cell's corner neighbours are farther away than its side neighbours.
- **Not H3.** Nothing placed by this rule can be matched to `rewards.covered_hexes`, which stores H3 cell indexes. The code does not use that table.
- **Cell lines.** A site that sits near a line and whose reported position wobbles would appear in two cells, and the join would call it conflicting or moved. Whether `lat` and `lon` are one fixed position per site or a reading that moves is not known. Step 2 of the pilot counts sites seen in more than one cell in one day.
- **Not met real data.** Every coordinate it has converted was made up.

## 9. The trust rule, and the first day of data (December 31, 2026)

Richard approved three things: the grid of section 8, reading Helium's documentation about the trust number, and downloading the heartbeats of one day, September 7, 2026. The first two are done. The third is not.

### What the documentation says

Read from Helium's public oracle code (`mobile_verifier`, main branch), its protocol file, HIP 119 and one documentation page. They were read through an automated page reader and have not been cross-checked by a person. The code is the code as it stands today; which version ran on September 7, 2026 is not established.

| Column | What was read |
|---|---|
| `location_trust_score_multiplier` | Three values. 1.00 when `distance_to_asserted` is 0 to 300 m. 0.25 from 301 to 400 m. 0 beyond that, or when the position could not be validated. Indoor and outdoor Wi-Fi are treated alike. |
| The same, in HIP 119's text | Different distances: 200 and 300 m indoors; 75 and 100 m outdoors, stated inconsistently inside the document. The code and the proposal disagree. |
| `distance_to_asserted` | Meters, from the hotspot's asserted location to the centre of the small H3 cell that holds the reported position. |
| `lat`, `lon` | The position the hotspot reported. When a heartbeat has no fresh location validation, the verifier substitutes the last validated position it has cached. |
| `location_source` | Where a position came from: asserted, gps, skyhook or unknown. |
| Which rows are in the table | The heartbeats the verifier judged valid. The others go to a separate table. A valid heartbeat can still carry a trust value of 0. |
| Proof of Coverage | The documentation page says it was removed from the Helium networks as of July 6, 2026. That fits `rewards.covered_hexes` ending on July 5. The heartbeat table was still being written in late December 2026. |

### The trust rule: approved by Richard on December 31, 2026, as proposed

**A heartbeat counts as trusted when its trust number is 0.25 or more.** A cell here is about 10 km across, so a position up to 400 m from the asserted one still says which cell a site is in. A position with no trust at all does not.

It was written, and approved, before any heartbeat row was read. The stricter rule, 1 only, is reported beside it wherever a count depends on it. That is a comparison, not a second chance to pick.

The reader now takes a declaration with `"trusted": {"at_least": 0.25}` and a trust column of numbers from 0 to 1. The cut-off is inclusive. It counts the rows at each value. A record written for one rule does not open a table declared with another. Tested on invented rows: with labels turned into numbers, both joins give the same answer as before.

### Why September 7 could not be downloaded at first

To download a day, its file name is needed. Four ways to find it were tried or checked. Every one was limited to metadata.

| Tried | Result |
|---|---|
| Listing the one folder `data/received_timestamp_day=2026-09-07/` | Empty answer. |
| Reading one manifest that covers December 31, 2026 only (4,827 bytes, one entry), to learn how files are named | Worked. Files are named `data/received_timestamp_day=<day>/<id>-<number>.parquet`, as guessed. |
| Listing the folders of December 30 and 31, known to exist, and September 7 again | All refused. The public storage does not list folders. So the first empty answer says nothing about September 7. |
| Asking the catalog which requests it supports (693 bytes, asked twice by mistake) | Ten kinds, none of them a server-side scan filter. |

That leaves one route: the wide manifest of section 2 (316 KB of metadata, no rows). It lists the files of September 7, and also of October 5 to December 20. Reading it was flagged on the day of the manifest list as a step that needs its own approval. Richard's approval named the download, not that manifest, so it was not read.

**Built for that approval, which Richard then gave (section 10).** Both functions below are tested on invented input, and ten deliberate breaks of them and of the trust rule are all caught.

- `day_files(manifest, day)` picks out the files of one day. An entry for any other day is passed over: not kept, not counted, not inspected, not reported. It refuses a day inside the closed block before reading anything.
- `day_check(rows, day, grid, trust_rule)` is step 2: what one day holds, as counts only. Rows and repeats, sites, positions placed or at 0, 0 or not on Earth, rows at each trust value under the proposed and the strict rule, sites seen in more than one cell, cells that would pass the 20-site rule, the delay between a heartbeat and its receipt, and how many usage keys of that day have a heartbeat. It returns no key, coordinate or cell.

## 10. Step 2: one real day, September 7, 2026 (run December 31, 2026)

Richard approved reading the one wide manifest for September 7 only, downloading that day, and the trust rule. This is the first real heartbeat data the project has read.

**What was fetched.**

- The wide manifest: 315,951 bytes of metadata, read in memory through `day_files()` and not saved. It kept one entry, for September 7. Nothing about any other day was kept, counted or printed.
- One data file: 13,274,284 bytes, 1,351,747 rows. The estimate had been about 10 MB. Its SHA-256 is recorded beside it in a private folder outside the repository.

**What the day holds.** `day_check()` with the approved grid and trust rule. Counts only; the same numbers are `STEP_2` in `pipeline/geo.py`.

| | Count |
|---|---|
| Rows | 1,351,747, none repeated |
| Sites | 14,234 (7,614 indoor Wi-Fi, 6,620 outdoor Wi-Fi) |
| Heartbeats per site | median 96, which is one every 15 minutes; most 260 |
| Positions | every row has one; none out of range, none at 0, 0 |
| Where positions came from | Skyhook 760,120 rows; GPS 581,035; asserted 10,592 |
| Trust number | 1 on 1,306,510 rows (96.7%); 0.25 on 1,080 (0.1%); 0 on 44,157 (3.3%) |
| Sites with a trusted position | 13,780 under the approved rule; 13,769 under "1 only". The choice of rule moves 11 sites. |
| Sites seen in more than one cell that day | 30 of 14,234 (0.21%) |
| Heartbeat received after it was made | median 1 second; 94 rows over an hour; 92 rows received "before" they were made; the longest gap is 164 days |
| Heartbeat made on another day than the file's | 50 rows |

**The privacy rule on real sites.** A place is shown only with 20 or more sites.

| Level | Places with a site | Places that pass | Sites in them |
|---|---|---|---|
| Cells (0.1°) | 3,085 | 127 | 4,462, which is 31% |
| Blocks (0.5°) | 940 | 153 | 10,880, which is 76% |

At cell level most of the network would be hidden. At block level about three quarters of it could be shown. These are sites in the heartbeat table on one day, not eligible sites of a study period.

**The stop rule that was met.** The plan says to stop if fewer than 90% of that day's usage keys have a heartbeat.

| Usage keys of September 7 | Keys | With a heartbeat | Share of the day's usage bytes |
|---|---|---|---|
| All | 12,136 | 9,800, which is 80.8% | 79.3% at keys with a heartbeat |
| Long keys (366 characters) | 10,075 | 9,800, which is 97.3% | 79.8% |
| Short keys (51 characters) | 2,061 | 0 | 20.2% |

The breakdown by key length was made after the rule was met. It was not in the plan for step 2.

- **What it shows:** the usage file holds two kinds of site key. The heartbeat table holds only the long kind. No short-key site has a heartbeat.
- **A likely reason:** Helium's code rejects heartbeats from data-only gateways, so such sites carry traffic and never appear in this table. Section 11 follows this up.
- **The other direction:** 9,800 of the 14,234 heartbeat sites (69%) reported usage that day. The rest sent heartbeats and no usage report.

**What this means for the pilot.** It is stopped before step 3, as the rule says. A heartbeat check can describe the long-key sites only: about 83% of usage sites and 80% of traffic on this day. Whether that is enough is Richard's decision, and it has to be written down before step 3.

**Other stop rules, not met.** Size (13.3 MB, under 500 MB). No coordinate out of range and no half position. No position at 0, 0. Sites in more than one cell 0.21%, under 1%.

**Not done.** The full reader and the two joins have not run on real rows. No site was placed in a study period, no gap was compared with heartbeats, and nothing real is drawn on the Regions screen. The odd timings (rows received before they were made, a 164-day gap) are counted, not explained.

## 11. Why one usage site in six has no heartbeat (December 31, 2026)

Richard asked for Helium's documentation on the two kinds of site key, with no data downloaded. Nothing was downloaded. The pages were read through an automated page reader and have not been cross-checked by a person. The counts are of the one day already held.

**Short answer.** The two kinds are two types of cryptographic key. Long keys are RSA keys; short keys are ed25519 keys. Every site in the heartbeat table has an RSA key. The ed25519 sites are very probably data-only hotspots: ordinary Wi-Fi access points joined to Helium to carry traffic, which earn nothing for Proof of Coverage and are not expected to send heartbeats. That last step is an inference, not a proof.

**What was read.**

| Source | What it says |
|---|---|
| Helium's key library (`helium-crypto-rs`) | A public key carries its type inside it: ecc_compact (0), ed25519 (1), secp256k1 (3), rsa (4). An RSA key is 2048 bits, so it is far longer in text. |
| Helium's oracle code (`mobile_verifier`, heartbeats) | Each heartbeat's gateway is looked up. For a data-only gateway the heartbeat is stored as invalid. |
| Helium's protocol file | The reason recorded is `invalid_device_type`: "Device Type not expected to submit heartbeats". Gateways have three device types: indoor, outdoor, data only. |
| HIP 130 | A data-only hotspot is any Wi-Fi access point with Passpoint. It need not be bought from a Helium vendor. It earns for data carried and nothing for Proof of Coverage. |
| Helium's onboarding page for converted Wi-Fi networks | The hotspot's key is created with the `helium-wallet` tool. The example key printed there is 51 characters and decodes as an ed25519 key. |

**What was counted.** `key_kind()` reads the type written inside a key and checks the key's four check bytes. It is tested on made-up keys. On September 7, 2026:

| Kind of key | Usage sites | With a heartbeat | Share of the day's bytes | Sites in the heartbeat table |
|---|---|---|---|---|
| RSA (366 characters) | 10,075 | 9,800, which is 97.3% | 79.8% | 14,234, which is all of them |
| ed25519 (51 characters) | 2,061 | 0 | 20.2% | 0 |

No other kind of key appears, and every key's check bytes are right.

**What is not proven.**

- Nothing read gives the device type of a site in the usage file. That the ed25519 sites are data-only hotspots rests on three things that fit: the table holds valid heartbeats only, data-only heartbeats are never valid, and data-only keys are made by a tool whose example key is ed25519.
- Nothing read says which type of key a Helium-made hotspot uses, or ties a key type to a device type. The link is made by the counts alone.
- The code read is today's. Which version ran on September 7, 2026 is not established.
- The 275 RSA usage sites with no heartbeat that day (2.7%) are not explained.

**What it means.**

- The heartbeat table cannot place a data-only site, on any day. That is how the data is made, not a fault in the join.
- Real geography from heartbeats can describe about 83% of usage sites and 80% of traffic.
- Where a data-only site is would have to come from somewhere else. The onboarding page has the owner assert a latitude and longitude; HIP 130 says a location is not required. No such source has been looked for or read.
- This also bears on the main study. One site in six, carrying a fifth of the traffic, is a different kind of hotspot with a different pay structure: no Proof of Coverage income at all. The study has not separated the two kinds. Doing so would be a new, recorded analysis, not a change to a frozen one.

**A change to the stop rule: approved by Richard on December 31, 2026, as proposed.** Measure the 90% line among sites whose kind of key appears in the heartbeat table. On September 7 that is 97.3%. Report the share left outside beside every regional figure: 17.0% of sites and 20.2% of bytes that day. The original rule and its result (80.8%, met) stay on record either way.

## 12. Step 3: the 28 days before the cutoff (run December 31, 2026)

Richard approved the changed stop rule and the download of the 28 earlier days. His approval named the download. Finding the files needs the same filtered read of the one wide manifest as before, so that read was made for these 28 days and no others.

**What was fetched.**

- The wide manifest: 315,951 bytes, read in memory through `day_files()` once per day and not saved. It kept 28 entries, one for each day from August 10 to September 6, 2026.
- Twenty-eight data files, one a day: 365,291,346 bytes, 38,307,542 rows. The estimate had been about 0.37 GB. Each file's size matched the manifest; each SHA-256 is recorded beside it in the private folder.

**What the 28 days hold.** `day_check()` on each day, with the approved grid and trust rule. Counts only; the same numbers are `STEP_3` in `pipeline/geo.py`. Ranges are the smallest and largest day.

| | Over the 28 days |
|---|---|
| Rows a day | 1,324,054 to 1,403,519; none repeated |
| Sites a day | 14,239 to 14,769; 14,755 on the first day and 14,239 on the last |
| Positions | every row has one; none out of range, none at 0, 0 |
| Trust number | only 0, 0.25 and 1 appear; 2.9% to 3.3% of rows have 0 |
| Where positions came from | asserted, gps, skyhook and unknown. "unknown" did not appear on September 7 |
| Sites seen in more than one cell in a day | 0.15% to 0.34% |
| Heartbeats per site | median 93 to 96 a day |
| Heartbeat made on another day than the file's | 50 to 1,152 rows a day |
| Received more than an hour after it was made | 67 to 1,197 rows a day |
| Received "before" it was made | 0 to 98 rows a day |

**The stop rules.** None was met.

| Rule | Line | Result on the 28 days |
|---|---|---|
| Size of one day | under 500 MB | largest 13.3 MB |
| Positions | none out of range, none half given | none |
| Position at 0, 0 | none | none |
| Sites in more than one cell | written for step 2: under 1% | at most 0.34% |
| Usage sites with a heartbeat, among the kind of key the table holds (the approved rule) | 90% or more | 97.2% to 97.5% |
| Delete files, a second partition rule, a format other than Parquet | none | none |

**The two kinds of key, on every day.** This is what section 11 inferred from one day, now seen on 29.

- Every heartbeat site on every day has an RSA key.
- ed25519 usage sites: 2,126 to 2,672 a day, 70,298 site-days in all. Not one has a heartbeat.
- They carry 19% to 25% of each day's bytes and are 17% to 20% of each day's usage sites. Those are the shares left outside any heartbeat-based figure.

It is still an inference that they are data-only hotspots: no record of a site's device type has been read.

**The privacy rule.** Stable across the days: 124 to 129 cells pass the 20-site rule, holding 30% to 32% of sites; 152 to 158 blocks pass, holding 76% to 77%.

**What had not run when this was written: the grouping join.** It has since run once (section 16). The plan says step 3 runs the grouping join once. It had not run.

- The full reader opens a real table only with a verification record in which a person has confirmed three things: the units, the location encoding and the trust rules.
- No such record exists, and there is not yet a tested way to write one for the approved grid and trust rule.
- The evidence for two of the three is now in hand: the timestamps are microseconds in every file, and every position on 29 days passed the grid's check. The third is open on one point: which validation rules applied on these dates is not established, because the code read is today's.
- The record is a person's sign-off by design, so it was not filled in here.

**Not done.** No site has been placed for a study period. No gap has been compared with heartbeats. Nothing real is drawn on the Regions screen. Step 4's 26 days have not been asked for. The late and early timings are counted, not explained.

## 13. The sign-off (built and signed December 31, 2026)

Metadata cannot settle three things about a real table: the units, the location encoding and the trust rules. A person has to. This section is the step that puts them to a person and writes the answer down.

**How it works.**

- `python3 pipeline/geo.py sign-off --record FILE` shows each check, its evidence and what the evidence does not show. It signs nothing.
- With `--confirm` it asks for each check in turn, needs the exact words "I confirm units" and so on, then a name. One wrong answer and nothing is written. It refuses to run unless a person is typing.
- It writes a second private file, `geo-verification-signed.json`, beside the probe's record. The probe's record is not changed. A signed record is never overwritten.
- The reader now refuses a real table whose record has no sign-off, whose sign-off is about other wording than the code holds now, or whose days go beyond August 10 to September 7, 2026. Before this, a record edited by hand to say "checked" would have been enough.

These are guards against a mistake, not against someone who means to get round them: the file is plain text.

**The open point in section 12 is settled.** The trust rule was read from today's code, so which rule applied on these dates was not known. Each heartbeat row records its distance from the asserted location and whether its position was validated, so the rule can be checked against the rows. All 39,659,289 rows of the 29 days were counted:

| Distance from the asserted location | Position validated | Trust number | Rows |
|---|---|---|---|
| 0 to 300 m | yes | 1 | 38,400,281 |
| 301 to 400 m | yes | 0.25 | 29,085 |
| over 400 m | yes | 0 | 972,412 |
| any | no | 0 | 257,511 |

There is no exception. The rows follow the code's distances, not HIP 119's. "Validated" here means the row carries a location validation time. No validated row lies at exactly 300 m or from 395 to 400 m, so the exact edges were not seen.

**Also counted for the sign-off.** All 29 files store their times as microseconds with a UTC zone. All position pairs passed `check_grid_values()`: 1,257,577, counted once per day.

**Signed.** Richard typed the three confirmations on December 31, 2026. The signed record is kept privately.

## 14. A correction to the usage-site counts (December 31, 2026)

Sections 10 to 12 counted some rows that should have been left out. The project's saved usage days also hold sites that were paid that day but sent no usage report. Those were counted as usage sites. The project's own rule is that no report is unknown, not zero.

The figures in sections 10 to 12 are left as they were written. These are the right ones:

| | As written | Corrected |
|---|---|---|
| September 7: usage sites | 12,136 | 12,099 |
| September 7: with a heartbeat | 9,800, which is 80.8% | 9,788, which is 80.9% |
| September 7: RSA keys, with a heartbeat | 9,800 of 10,075, which is 97.3% | 9,788 of 10,060, which is 97.3% |
| September 7: ed25519 keys | 2,061 | 2,039 |
| September 7: share of usage sites left outside | 17.0% | 16.9% |
| 28 days: RSA usage sites with a heartbeat, a day | 97.2% to 97.5% | 97.2% to 97.5% |
| 28 days: ed25519 site-days, none with a heartbeat | 70,298 | 69,782 |
| 28 days: share of usage sites left outside, a day | 17% to 20% | 17% to 20% |

No conclusion changes. The first stop rule was still met (80.9%, under 90%), and the approved rule is still not met. Every figure in bytes is unchanged, because those rows carry no bytes. `day_check()` now leaves such rows out and says how many there were.

## 15. The grouping join of step 3: the rules, written before the run

- **What runs.** Join 1 of section 3, once, for the cutoff of 00:00 UTC on September 7, 2026. It uses the 28 days before it and nothing after it. The code is `pipeline/geo_join.py`; every row goes through the full reader and its signed record.
- **Which sites.** The same rule as the monthly cohort: a usage report in the 28 days, and not already 14 days silent at the cutoff. A row that was paid without a usage report is no report.
- **Settings.** All fixed earlier: 0.1 degree cells, half-degree blocks, trusted at 0.25 or more, a position no older than 28 days, a move counted once the new cell has been seen twice.
- **What is reported, whatever it shows.** Sites and bytes in each of the five categories, by kind of key. The share left outside. The same counts at 7 and 14 days of freshness. The stricter trust rule, 1 only, beside the approved one. How many cells and blocks hold 20 or more located sites. The 56-day window in the plan cannot be run: 28 days are held.
- **What is not done.** No gap is compared with a heartbeat, no outcome after the cutoff is read, no map is drawn, and no place is named. The output holds counts only.
- **How it is checked.** Sites and bytes must add up to the input exactly, or the run fails. A second count, written separately without the reader or the join, must agree on the sites, the bytes and the heartbeat rows.
- **One run.** The result is saved once in the private folder and never replaced. An error that stops the run before a result is saved is fixed and reported here.

## 16. Where the real sites are: the grouping join (run once, December 31, 2026)

Join 1 ran once under the rules of section 15, on 38,307,542 heartbeats and 363,434 usage reports. The same numbers are in `STEP_3` in `pipeline/geo.py`.

**About 72% of eligible sites can be placed in a cell. Almost all the rest cannot be placed by heartbeats at all.**

| At the cutoff | Sites | Share of sites | Share of bytes |
|---|---|---|---|
| Located in one cell | 11,556 | 72.3% | 67.6% |
| No trusted position | 4,414 | 27.6% | 32.4% |
| Conflicting positions | 8 | 0.05% | 0.01% |
| Too old, or off the grid | 0 | 0% | 0% |
| **Eligible** | **15,978** | | |

**By kind of key.**

| | Eligible sites | Share of sites | Share of bytes | Located |
|---|---|---|---|---|
| RSA keys | 12,051 | 75.4% | 76.9% | 11,556, which is 95.9% of them and 87.9% of their bytes |
| ed25519 keys | 3,927 | 24.6% | 23.1% | 0 |

- **One eligible site in four is outside.** On a single day it was about one in six. Over 28 days more different ed25519 sites appear, so the share is larger. This is the share to put beside any regional figure for this period.
- **487 RSA sites have no trusted position.** They are 4.0% of RSA sites but carry 12.1% of RSA bytes. Why is not known, and it was not looked into: the run did not separate "no heartbeat" from "heartbeats that are not trusted".

**Do the choices matter?** Very little.

| | Located sites |
|---|---|
| As approved: trust 0.25 or more, 28 days | 11,556 |
| Stricter trust, 1 only | 11,550 |
| Position no older than 14 days | 11,514 |
| Position no older than 7 days | 10,942 |

No site's cell differs between the three windows. Six sites moved from one cell to another within the 28 days.

**How much could be shown.** A place needs 20 or more located, eligible sites.

| Level | Places with a located site | Places that pass | Sites in them | Share of located sites | Share of eligible sites |
|---|---|---|---|---|---|
| Cells (0.1 degree) | 2,471 | 96 | 3,531 | 30.6% | 22.1% |
| Blocks (half a degree) | 798 | 129 | 8,648 | 74.8% | 54.1% |

In 9 of the 96 cells and 8 of the 129 blocks, one site carries more than half the bytes, so their byte totals could not be shown either.

**How it was checked.** Every eligible site is in exactly one category, and sites and bytes add up to the input. A second count, written without the reader or the join, agrees on the heartbeat rows, the eligible sites and bytes, the sites with no trusted position, and the number of sites seen in one cell or in several. It does not cover the split by key, the stricter trust rule or the cell and block table; those rest on the tests and on the totals adding up. The whole run was first rehearsed on 38.4 million invented rows. A first rehearsal used too much memory and was stopped; the run was then split into smaller parts.

**What this does not say.**

- Nothing about why a site stops, or whether a silent site is still on. That is join 2 and has not run.
- Nothing about radio coverage. A located site is a hotspot whose position was reported, not an area served.
- No map was drawn and no place is named. The Regions screen still shows the invented example.
