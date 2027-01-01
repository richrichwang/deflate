# Architecture and data flow

Deflate is a static web app (`dist/`), a Node research harness (`research/`) and a Python pipeline (`pipeline/`). There is no server and no database. The web app works from `dist/` alone.

## The five boundaries

Data crosses each boundary in one direction only. Nothing on the right can reach back to the left.

```mermaid
flowchart LR
  subgraph P["1 · Private ingestion (never in the repo)"]
    S3["Two pinned public snapshots<br/>usage_stats · data_transfer"] --> SRC["pipeline/source.py<br/>ingest.py · history.py"]
    SRC --> CACHE[(".cache/ raw files")]
    SRC --> SEAL["pipeline/seal.py<br/>reserved days, sealed unread"]
    CACHE --> PANEL["pipeline/panel.py<br/>salted aliases → private panel"]
    SEAL -. "only with an Authorization<br/>(pipeline/authorize.py → decode.py)" .-> PANEL
  end
  subgraph D["2 · Decision-time inputs"]
    PANEL --> ASOF["walkforward.js asOf(t)<br/>what was visible at 00:00 UTC"]
    ASOF --> DECIDE["decide(t): eligibility, boards,<br/>grant vectors (dist/planner.js)"]
  end
  subgraph E["3 · Evaluation outcomes"]
    DECIDE --> COMMIT["compare.js commit<br/>private commitment, sha256"]
    COMMIT --> REPLAY["compare.js replay<br/>one ledger: dist/engine.js step"]
    REPLAY --> PAIR["paired.js<br/>pooled whole bytes"]
  end
  subgraph X["4 · Public aggregate export"]
    PAIR --> REPORTS["research/reports/*.json<br/>totals only"]
    SRC --> HIST["pipeline/history.json<br/>daily network totals"]
    REPORTS --> EVID["tools/build_evidence.py<br/>→ dist/evidence.json"]
    HIST --> EVID
    GEOFIX["invented geography fixture"] --> GEO["pipeline/geo.py · tools/build_geo.py<br/>→ dist/geo.json"]
  end
  subgraph V["5 · Display (dist/, static)"]
    EVID --> START["Start · Findings"]
    GEO --> REGIONS["Regions (example, invented)"]
    ROUNDS["dist/rounds.json<br/>six teaching boards"] --> APP["Challenge · Funding lab · Workshop"]
  end
```

| Boundary | What may cross it | What enforces it |
|---|---|---|
| Private ingestion → decision inputs | A panel of salted aliases and whole bytes per UTC day, with source masks and receipt times | `pipeline/panel.py`; the salt never leaves `.cache/`; `pipeline/authorize.py` is the only door to reserved days |
| Decision inputs → outcomes | A frozen decision: its hash covers the as-of view, the boards and every grant vector | `walkforward.js` `decide` and `score` (an edited decision is refused); `compare.js` commitment |
| Outcomes → public export | Totals: bytes, HNT, counts, dates. No site alias, no key, no path | Report writers emit totals only; `tools/build_evidence.py` refuses unexpected fields and private-looking text |
| Public export → display | `dist/evidence.json`, `dist/geo.json`, `dist/rounds.json` | The pages read these files and nothing else; the builders fail on stale or inconsistent numbers |

The builders (`tools/build_evidence.py`, `build_findings.py`, `build_note.py`, `build_geo.py`) read files that are already in the repository. None of them opens `.cache/` or the network.

## One authoritative version of each rule

| Rule | Lives in | Used by |
|---|---|---|
| The daily cash step and the 14-day ledger | `dist/engine.js` `step`, `runSite` | the app, the planner, every research replay, the week after funding (`research/lib.js` `carryOn`) |
| The planner (whole-HNT allocation) | `dist/planner.js` | the Funding lab and `research/lib.js` policies |
| What a decision may see | `research/walkforward.js` `asOf`, `clock`, `decide` | every study |
| Making, committing and replaying a comparison | `research/compare.js` | the development comparison's daily-price replay, the price-sizing experiment |
| Pairing and pooling | `research/paired.js` | development and reserved scoring |
| The reserved-run gate and its durable record | `research/evaluate.js`, `research/confirm.js`, `pipeline/authorize.py`, `pipeline/decode.py` | rehearsals only, so far |

## Source and snapshot inventory

| Item | Where | Notes |
|---|---|---|
| `hotspots.usage_stats` snapshot | pinned in `pipeline/snapshots.json` | daily traffic per hotspot |
| `rewards.data_transfer` snapshot | pinned in `pipeline/snapshots.json` | daily payments; the price field is USD per HNT × 100,000,000 |
| Daily network totals, Dec 5, 2025 to Oct 4, 2026 | `pipeline/history.json` | 304 days, public aggregate; March 29, 2026 has usage and no payment records |
| Six teaching boards, September 2026 | `dist/rounds.json`, `dist/audit.json`, `pipeline/audit.json` | frozen; 21 shared days and 231 audit totals checked by `pipeline/overlap.py --strict` |
| Development panel | `.cache/dev/panel.json` | private; 304 days; never shared |
| Reserved block, Oct 5 to Dec 20, 2026 | `.cache/sealed/…`, receipt in `pipeline/sealed.json` | sealed and unread; not opened by anything in this build |
| Dated study reports | `research/reports/` | records; never edited; errata go in new files |
| Original protocol 1.0 | `research/protocol.json`, `research/PROTOCOL.md` | preserved unchanged |
| Draft revision | `research/protocol-2.draft.json`, `research/PROTOCOL-2-DRAFT.md` | not approved |
| Approvals | `research/approvals.json`, `research/experiments.json` | the first is empty; the second holds one entry, for `sizing-1` on development records (2026-12-31) |
| Geography | `pipeline/fixtures/geo/`, `dist/geo.json` | invented example only; see `research/GEOGRAPHY.md` |

## Files a public bundle may contain

`dist/`, `research/` (code, protocol documents, aggregate reports), `pipeline/` (code and the public aggregate JSON files), `tools/`, `tests/`, `docs/`, the root documents. Never: `.cache/`, any `*.salt`, raw parquet or avro files, `research/receipts/`, a home-folder path, a hotspot key or a private alias.
