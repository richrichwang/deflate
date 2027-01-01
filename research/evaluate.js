/* The measures approved for the reserved evaluation block, and the two ways
   of producing them.

   REHEARSAL (made-up panels only)
     lock(panel, dates)      decisions made from as-of snapshots only, hashed
                             together with the protocol, the settings, the
                             source and every daily value they used
     measure(panel, lock)    the outcomes, scored under the locked settings
     summarize(periods)      the primary measure and everything reported beside it

   THE CONFIRMATORY RUN
     specFor(cfg, {...})     stage one: the complete rule, written down and
                             hashed before any reserved day is read
     sequence(panel, spec)   stage two: one pass in date order. Each decision
                             is built from the days before it, frozen, and only
                             then are outcomes read. Nothing comparative is
                             released unless every date is complete.

   Why two stages: the decision of October 19 uses October 5-18 as history,
   and those days are also the outcome of the October 5 decision. So "lock all
   five before any outcome is read" cannot be done. What can be done is to
   freeze the RULE first and let a program that nobody can steer apply it.

   Nothing here has been run on real history. On a real panel both paths
   refuse: sequence() is the only door, it is shut, and opening it takes a
   specification Richard has approved by its checksum.

   The approval is NOT kept in this file. This file is part of what a
   specification's checksum covers, so writing an approval into it would
   change the very checksum being approved (second review, 2026-12-30). The
   record lives in research/approvals.json, which no checksum covers, and it
   is empty. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const L = require('./lib.js'), W = require('./walkforward.js'), Sep = require('./separation.js'), C = require('./calendar.js'), Paired = require('./paired.js');
const S = L.S;

const FILE = path.join(__dirname, 'protocol.json');
const FROZEN = Object.freeze(JSON.parse(fs.readFileSync(FILE, 'utf8')));
const protocolSha = () => crypto.createHash('sha256').update(fs.readFileSync(FILE)).digest('hex');
const LONG = FROZEN.evaluation.window + FROZEN.evaluation.followUp;

// The door to the reserved outcomes. It is shut: no specification has been
// approved. Opening it is Richard's decision. It is recorded in
// research/approvals.json as {spec, actor, date}: which specification, who
// approved it and when. A bare checksum is not an approval.
const APPROVALS_FILE = path.join(__dirname, 'approvals.json');
const PHRASE = 'open the reserved outcomes once';
// Made-up panels say so in their `kind`. Everything else is treated as real.
const SYNTHETIC = Object.freeze(['fixture', 'rehearsal']), REAL = Object.freeze(['history']);
// WHAT A SPECIFICATION CHECKSUM BINDS. Every file that can change an outcome
// between Helium's sealed files and the released report. An edit to any one
// of them gives a new specification, which needs a new approval.
// (Widened 2026-12-30, custody gate. Before, this list held nine JavaScript
// files: no Python, no price handling, and not research/price.js, which the
// day-21 follow-up has always loaded through separation.js.)
const CODE = Object.freeze([
  // the Python path from sealed files to a panel: reading, the per-day rules, saved days, the export, the gate, the ledger arithmetic, the decoder
  'pipeline/source.py', 'pipeline/ingest.py', 'pipeline/history.py', 'pipeline/panel.py', 'pipeline/authorize.py', 'pipeline/seal.py', 'pipeline/decode.py',
  // decisions, scoring, the run and its durable record
  'research/lib.js', 'research/walkforward.js', 'research/evaluate.js', 'research/confirm.js', 'research/paired.js', 'research/separation.js', 'research/calendar.js', 'research/price.js',
  // the shared comparison path, the recorded-price handling, the configuration both read, and the made-up panels that file loads
  'research/compare.js', 'research/prices.js', 'research/development.js', 'research/fixtures.js',
  // the model itself: the one ledger, the solver and the funding rules the solver loads, shared with the browser
  'dist/engine.js', 'dist/planner.js', 'dist/funding.js']);
// Bound by a checksum of their own inside every specification, so not listed above:
//   research/protocol.json (basedOn.protocolSha), research/protocol-2.draft.json (basedOn.amendmentSha),
//   the snapshot IDs in pipeline/snapshots.json and the ledger checksum in pipeline/sealed.json (source),
//   every setting (settings) and the tie rules (rules.ties).
// DELIBERATELY NOT BOUND, each with its reason. tests/custody.test.js checks
// the two rules of thumb below by loading the code: no bound JavaScript file
// loads an unbound one, no bound Python file imports an unbound one, and every
// JSON record a bound file names is either bound or listed here.
const NOT_COVERED = Object.freeze([
  {files: ['research/approvals.json'], why: 'a record ABOUT a specification. Binding it would change the checksum being approved'},
  {files: ['research/experiments.json'], why: 'permissions for exploratory studies on development records (research/sizing.js). The reserved run does not read it'},
  {files: ['research/*.js'], why: 'every research file not bound above: other reports and studies (run, study, qa, diagnostic, gaps, weekthree, sizing) and the rehearsal on invented files. No bound file loads one of them'},
  {files: ['research/reports/*', 'research/receipts/*'], why: 'outputs and run records, written after the fact'},
  {files: ['pipeline/*.py'], why: 'every pipeline file not bound above: audits, the pilot, the teaching boards, geography and the tests. No bound Python file imports one of them'},
  {files: ['pipeline/audit.json', 'pipeline/history.json', 'pipeline/coverage.json', 'pipeline/pilot.json', 'pipeline/pilot-probe.json'], why: 'aggregate summaries that the pipeline writes. No decision or score reads them'},
  {files: ['dist/*'], why: 'browser display and its data files, other than the three model files bound above. The research harness loads only engine.js, planner.js and funding.js'},
  {files: ['tests/*', 'tools/*'], why: 'checks and review tools. They change no outcome'},
  {files: ['Node', 'Python', 'pyarrow'], why: 'not files of this project. The decoder writes the Python and pyarrow versions it ran on into the custody record of the panel it makes'},
]);
const fileSha = f => {
  let bytes;
  try { bytes = fs.readFileSync(path.join(__dirname, '..', f)); }
  catch { throw Error('A specification binds ' + f + ', and that file is not on this computer. No specification can be built without it.'); }
  return crypto.createHash('sha256').update(bytes).digest('hex');
};
const codeSha = () => L.digest(CODE.map(f => [f, fileSha(f)]));
// The draft of protocol 2, if it is on this computer. A specification names the exact text it was written under.
const AMENDMENT = 'research/protocol-2.draft.json';
const amendmentSha = () => fs.existsSync(path.join(__dirname, '..', AMENDMENT)) ? fileSha(AMENDMENT) : null;
// WHICH DOCUMENT GOVERNED A RUN. Protocol 1.0 decides from day t-1 and lists
// nine methods. A run with a buffer day, or with a method 1.0 never listed,
// follows the draft of protocol 2, and says so: every summary used to carry
// `protocol: "1.0"` whatever settings produced it (custody gate, 2026-12-30).
// The draft is named by its own version label and is never called approved.
function governing(cfg) {
  const original = {document: 'research/protocol.json', version: FROZEN.version, sha256: protocolSha(), status: 'the preserved original, frozen ' + FROZEN.frozenOn + ' and unchanged'};
  if ((cfg.buffer || 0) === 0 && cfg.policies.every(name => W.PROTOCOL.policies.includes(name))) return {label: FROZEN.version, ...original};
  let version = null;
  try { version = JSON.parse(fs.readFileSync(path.join(__dirname, '..', AMENDMENT), 'utf8')).version; } catch { /* the draft is not on this computer */ }
  return {label: (version || 'a draft of protocol 2 that is not on this computer') + ', not approved', document: AMENDMENT, version, sha256: amendmentSha(), status: 'DRAFT. Not approved. Not in force.', original};
}

function approvals(file = APPROVALS_FILE) {
  if (!fs.existsSync(file)) return {format: 'signal-approvals-1', approvals: []};
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!record || record.format !== 'signal-approvals-1' || !Array.isArray(record.approvals)) throw Error('The approval record is not in the expected form');
  return record;
}
// The entry that approves this specification, or null. It must say who and when.
function approvalOf(spec, record) {
  const full = a => a && a.spec === spec.sha && typeof a.actor === 'string' && a.actor.trim() !== '' && /^\d{4}-\d\d-\d\d$/.test(a.date || '');
  return (record && Array.isArray(record.approvals) && record.approvals.find(full)) || null;
}
// Every entry that approves this specification, in the order the record holds
// them. A retry after an interrupted run is a LATER entry of its own, so the
// durable run (research/confirm.js) reads the whole list and never stops at
// the first match (recovery gate, 2026-12-30).
function approvalsOf(spec, record) {
  const full = a => a && a.spec === spec.sha && typeof a.actor === 'string' && a.actor.trim() !== '' && /^\d{4}-\d\d-\d\d$/.test(a.date || '');
  return record && Array.isArray(record.approvals) ? record.approvals.filter(full) : [];
}

// Every rule that settles a tie, in words. Written before any real score.
// The code that applies them is pinned by checksum (CODE above), and the
// checksum of this text is part of every specification.
const TIES = Object.freeze([
  'Sites on a board are kept in the plain text order of their aliases. An alias comes from the private salt, so the order is fixed by the sample and by nothing in the traffic.',
  'Boards for a date are drawn by a seeded shuffle of that date\'s eligible aliases, then cut into consecutive groups of twenty.',
  'The solver takes the plan that serves the most forecast traffic. Among equal plans it takes the one that schedules the least HNT, then the one with the most sites online on day 14, then the one that gives the highest alias the least, then the next highest, and so on.',
  'Leftover HNT is handed out one at a time to the site holding the least so far. Among equals the lowest alias goes first.',
  'Equal shares splits the budget in whole HNT. A remainder goes to the largest fractions, lowest alias first.',
  'A tie on the forecast is not a tie in what happens: two plans that tie on forecast traffic can serve different amounts in the 14 scored days and leave different numbers online on day 21. Every figure is "under these tie rules".',
]);

// ------------------------------------------------------------ source custody
//
// ONE CONTRACT between pipeline/panel.py (what a panel says about itself) and
// this file (what a run expects). Contract name: signal-custody-1.
//
//   provenance.identity          fingerprint of the private salt (never the salt)
//   provenance.contents_sha256   checksum of the panel's own days, flags and site rows (every panel)
//   provenance.days_sha256       checksum of the list [day, state, checksum] below (every panel)
//   provenance.custody           written only by pipeline/decode.py:
//     contract, spec, reservation   which specification and which run record the decode was made under
//     ledger_file_sha256            the ledger file's bytes, as the decoder read them
//     sealed {start, end}           the days that came out of sealed files
//     inputs [{day, side, part, bytes, sha256}]   every sealed file, with the size and checksum of the bytes that were parsed
//     days [[day, state, checksum]] every day of the panel. A sealed day's checksum is the receipt arithmetic over its own files
//     salt, transformations         the sampling fingerprint again, and the checksum of every Python file that touched the rows
//
// THE RECEIPT is pipeline/seal.py digest(): one checksum over every sealed
// file's day, table, part, size and checksum. The pinned expectation is the
// `ledger_sha256` in pipeline/sealed.json. The value compared with it is
// COMPUTED here from `inputs`. A `receipt` a panel writes about itself is not
// read at all: a copied claim of the expected checksum proves nothing.
const CUSTODY = 'signal-custody-1';
const textSha = text => crypto.createHash('sha256').update(text).digest('hex');
const receiptOf = inputs => textSha(inputs.map(e => e.day + ' ' + e.side + ' ' + e.part + ' ' + e.bytes + ' ' + e.sha256).sort().join('\n'));
// The same bytes pipeline/panel.py contents_sha256() hashes: three lines of days and flags, then one line per site in alias order.
function contentsSha(panel) {
  const h = crypto.createHash('sha256');
  for (const row of [panel.days, panel.source, panel.rewards]) h.update(JSON.stringify(row) + '\n');
  for (const s of panel.sites) h.update(JSON.stringify([s.id, s.bytes, s.arrived, s.earlier.map(e => [e.day, e.bytes, e.arrived])]) + '\n');
  return h.digest('hex');
}
// Python's json.dumps of the list of days, which is what panel.py hashes into days_sha256.
const daysSha = rows => textSha('[' + rows.map(r => '[' + r.map(v => JSON.stringify(v ?? null)).join(', ') + ']').join(', ') + ']');
const DAY_STATES = Object.freeze({complete: [true, true], 'usage only': [true, false], 'rewards only': [false, true], missing: [false, false]});
const CHECKED = new WeakMap();
// Read a panel's custody record and recompute everything in it that can be
// recomputed. Returns the receipt (null unless every check passed) and the
// list of what failed.
function custodyOf(panel) {
  if (CHECKED.has(panel)) return CHECKED.get(panel);
  const p = panel.provenance || {}, c = p.custody, problems = [], bad = why => { if (problems.length < 6) problems.push(why); };
  const done = out => { if (panel && typeof panel === 'object') CHECKED.set(panel, out); return out; };
  if (!c || typeof c !== 'object') return done({receipt: null, problems: ['it carries no custody record from the decoder'], spec: null, reservation: null});
  if (c.contract !== CUSTODY) bad('its custody record is not a ' + CUSTODY + ' record');
  if (!W.isPanel(panel) || p.contents_sha256 !== contentsSha(panel)) bad('its contents are not the contents the exporter hashed');
  if (!p.identity || c.salt !== p.identity) bad('its custody record names a different sampling identity');
  if (!/^[0-9a-f]{64}$/.test(c.ledger_file_sha256 || '')) bad('its custody record does not name the ledger file that was read');
  const whole = e => e && /^\d{4}-\d\d-\d\d$/.test(e.day) && ['usage', 'rewards'].includes(e.side) && Number.isSafeInteger(e.part) && e.part >= 0 && Number.isSafeInteger(e.bytes) && e.bytes >= 0 && /^[0-9a-f]{64}$/.test(e.sha256);
  const inputs = Array.isArray(c.inputs) && c.inputs.length && c.inputs.every(whole) ? c.inputs : null, sealed = c.sealed || {};
  if (!inputs) bad('its list of verified sealed files is missing or malformed');
  else if (new Set(inputs.map(e => e.day + ' ' + e.side + ' ' + e.part)).size !== inputs.length) bad('a sealed file is listed twice');
  else if (inputs.some(e => !(e.day >= sealed.start && e.day <= sealed.end))) bad('a verified file lies outside the sealed days it names');
  const days = c.days;
  if (!Array.isArray(days) || days.length !== panel.days.length || days.some((r, i) => !Array.isArray(r) || r.length !== 3 || r[0] !== panel.days[i] || !DAY_STATES[r[1]])) bad('its custody record does not list every day of the panel');
  else {
    if (daysSha(days) !== p.days_sha256) bad('days_sha256 is not the checksum of the days its custody record lists');
    days.forEach(([day, state, sum], i) => {
      const [usage, rewards] = DAY_STATES[state];
      if (usage !== panel.source[i] || rewards !== panel.rewards[i]) bad(day + ' is marked differently in the panel and in its custody record');
      if (!inputs || !(day >= sealed.start && day <= sealed.end)) return;
      const mine = inputs.filter(e => e.day === day);
      if ((mine.length ? receiptOf(mine) : null) !== sum) bad(day + ' does not carry the checksum of its own sealed files');
      if ((usage && !mine.some(e => e.side === 'usage')) || (rewards && !mine.some(e => e.side === 'rewards'))) bad(day + ' claims a table that has no sealed file');
    });
  }
  const versions = c.transformations || {}, other = CODE.filter(f => f.startsWith('pipeline/')).find(f => versions[f] !== fileSha(f));
  if (other) bad('it was decoded by a different ' + other + ' than this project holds');
  return done({receipt: problems.length ? null : receiptOf(inputs), problems, spec: c.spec ?? null, reservation: c.reservation ?? null});
}
// What a specification expects of its data. Everything here is read from the
// panel's own record except `receipt`, which is computed (see above).
function expectedSource(panel) {
  const p = panel.provenance || {};
  return {kind: panel.kind, availability: panel.availability, revisionsKept: panel.revisionsKept, format: W.FORMAT,
    generation: p.generation ?? null, snapshots: p.snapshots ?? null, manifest: p.manifest_version ?? null, receipt: custodyOf(panel).receipt};
}
// The same thing for the real study, read from the project's own pinned files
// and not from any panel: the two snapshot IDs, the generation they name, the
// shape of the saved files, and the checksum of the sealed-file ledger.
function pinnedSource() {
  const read = f => JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
  const pins = read('pipeline/snapshots.json'), sealed = read('pipeline/sealed.json');
  const snapshots = Object.fromEntries(Object.entries(pins).map(([table, v]) => [table, v.id]));
  if (L.digest(snapshots) !== L.digest(sealed.snapshots)) throw Error('The sealed files and the snapshot pins name different snapshots');
  return {kind: 'history', availability: 'received', revisionsKept: false, format: W.FORMAT,
    generation: 'u' + snapshots['hotspots.usage_stats'] + '-r' + snapshots['rewards.data_transfer'], snapshots, manifest: 3, receipt: sealed.ledger_sha256};
}

function dayIndex(panel, date) {
  const t = panel.days.indexOf(date);
  if (t < 0) throw Error('That decision day is not in the panel: ' + date);
  return t;
}
// What makes two panels "the same source": the pinned files they were built
// from and the private mapping that named and sampled their sites. The date
// range is left out on purpose, so a longer copy of the same source matches.
function sourceOf(panel) {
  const p = panel.provenance || {};
  return L.digest({kind: panel.kind, availability: panel.availability, revisionsKept: panel.revisionsKept,
    generation: p.generation ?? null, snapshots: p.snapshots ?? null, manifest: p.manifest_version ?? null, identity: p.identity ?? null});
}
// The decision dates whose 21-day windows share no day. Fixed by the dates
// alone, before anything is scored: a date that cannot be followed is shown
// as missing and never replaced by a neighbour.
function independentOf(dates) {
  const out = [];
  for (const d of dates) if (!out.length || d >= C.add(out[out.length - 1], LONG)) out.push(d);
  return out;
}

// Every decision is made from a copy of the panel that ends the day before
// it. The outcomes are not in memory when the choice is made.
function lock(panel, dates = FROZEN.evaluation.decisions, cfg = W.PROTOCOL) {
  const made = dates.map(date => { const t = dayIndex(panel, date); return W.decide(W.snapshot(panel, t), t, cfg); });
  const body = {protocol: governing(cfg).label, protocolSha: protocolSha(), model: L.VERSION, dates: [...dates], decisions: made.map(d => d.hash),
    settings: L.digest(W.settingsOf(cfg)), source: sourceOf(panel)};
  return {...body, hash: L.digest(body), made};
}

// One decision, scored. `panel` must hold the scored days; the decision is
// already frozen and W.score refuses it if it was edited.
function measureOne(panel, decision, date, cfg) {
  const t = decision.t, low = Math.min(...FROZEN.priceScenarios), made = decision.boards ? decision.boards.length : 0;
  // `expected` is what the settings declare, not what happened to be possible: a date short of boards is incomplete.
  const facts = {date, t, eligible: decision.eligible ?? (decision.diagnostics ? decision.diagnostics.eligible : null), expected: cfg.boardsPerDecision, made, governedBy: governing(cfg)};
  const main = W.score(panel, decision, cfg);          // also refuses a decision edited after it was frozen
  if (main.state !== 'scored') return {...facts, state: main.state, why: main.why};
  // A declared what-if: the same frozen plans at the lowest price scenario. It is never the primary measure.
  const cheap = W.score(panel, decision, {...cfg, price: low});
  // The one like-for-like sensitivity check: the same frozen plans, a missing report filled with the same weekday from before the decision.
  const carry = W.score(panel, decision, {...cfg, missing: 'carry'});
  // The 21-day endpoint needs seven more verified days.
  const followed = t + LONG <= panel.days.length && panel.source.slice(t, t + LONG).every(Boolean), failed = {};
  const boards = decision.boards.map((b, k) => {
    for (const name of Object.keys(b.failed)) failed[name] = (failed[name] || 0) + 1;
    // The same cohort the main score used, extended to day 21: one rule for missing reports, applied once.
    const kept = W.cohort(panel, decision, b, cfg, followed ? LONG : cfg.window), sites = kept.rows, cells = {};
    if (!sites.length) return cells;
    const first = L.board(sites.map(s => ({id: s.id, bytes: s.bytes.slice(0, cfg.window)})));
    for (const name of Object.keys(main.boards[k].results)) {
      const r = main.boards[k].results[name], c = cheap.boards[k].results[name], grants = b.plans[name] && b.plans[name].filter((_, i) => kept.keep[i]);
      const cell = cells[name] = {servedBytes: r.servedBytes, demandBytes: r.demandBytes, share: r.share, live: r.live, scheduled: r.scheduled, paid: r.paid,
        // Whole HNT promised by the frozen plan, counted from the plan itself. The scorer checks it against the budget.
        scheduledHnt: b.plans[name] ? L.sum(b.plans[name]) : null, carryServedBytes: carry.boards[k].results[name] ? carry.boards[k].results[name].servedBytes : null,
        lowServedBytes: c.servedBytes, lowShare: c.share, lowLive: c.live};
      if (!grants) continue;                            // the hindsight yardstick has no frozen grants to follow
      cell.siteDays = S.replay(first, grants.map(g => g * L.BONES), cfg.cost, cfg.price, cfg.cut).siteDays;
      if (followed) { const a = Sep.continueBoard(sites, grants, cfg.price, cfg.cost); Object.assign(cell, {live21: a.daily[LONG - 1], lateServedBytes: a.lateServed, lateDemandBytes: a.lateDemand}); }
    }
    return cells;
  });
  return {...facts, state: 'scored', from: main.from, to: main.to, lowPrice: low, followed, failed, boards,
    ids: decision.boards.map((_, k) => boardId(decision, k)), usableWeeks: decision.boards.map(b => b.features.weeks.length)};
}
// A board's name in the manifest. It stands for the date, the ordered sites and every frozen plan, because the decision's hash covers them.
const boardId = (decision, k) => L.digest([decision.hash, k]).slice(0, 20);
// The boards a list of frozen decisions must come back with. Written down before any outcome is read.
const manifestOf = made => made.flatMap(({date, decision}) => decision && decision.boards ? decision.boards.map((_, k) => ({date, board: boardId(decision, k)})) : []);
// One row per board for the shared scorer. A board without both plans, or without its carry figure, is a failed pair.
function rowsOf(periods, candidate, baseline) {
  return periods.filter(p => p.state === 'scored').flatMap(p => p.boards.map((cells, k) => {
    const a = cells[candidate], b = cells[baseline], both = a && b && a.scheduledHnt !== null && b.scheduledHnt !== null;
    return {date: p.date, board: p.ids[k], state: both ? 'scored' : 'failed', weeks: p.usableWeeks[k], demandBytes: b ? b.demandBytes : null,
      candidateHnt: both ? a.scheduledHnt : null, equalHnt: both ? b.scheduledHnt : null, candidatePaidHnt: both ? a.paid : null, equalPaidHnt: both ? b.paid : null,
      candidateBytes: both ? a.servedBytes : null, equalBytes: both ? b.servedBytes : null, carryCandidateBytes: both ? a.carryServedBytes : null, carryEqualBytes: both ? b.carryServedBytes : null};
  }));
}

// Score a rehearsal lock. A lock is scored under the settings and the source
// it recorded, from history that still reproduces every decision, or not at all.
function measure(panel, locked, cfg = W.PROTOCOL) {
  if (panel.kind === 'history')
    throw Error('The reserved outcomes stay closed. On real history outcomes are read only by sequence(), under an approved specification. Nothing was scored.');
  const {hash, made, ...body} = locked;
  if (L.digest(body) !== hash || made.length !== body.decisions.length || made.some((d, i) => d.hash !== body.decisions[i])) throw Error('This lock was changed after it was made');
  if (body.protocolSha !== protocolSha()) throw Error('The protocol changed after this lock was made');
  if (body.settings !== L.digest(W.settingsOf(cfg))) throw Error('These are not the settings this lock was made under. A lock is scored with the settings it recorded. Nothing was scored.');
  if (body.source !== sourceOf(panel)) throw Error('This panel is not the source this lock was made from: its files or its private sampling identity differ. Nothing was scored.');
  made.forEach((decision, i) => {
    const date = body.dates[i], t = decision.t;
    if (dayIndex(panel, date) !== t) throw Error('The lock and the panel disagree about ' + date);
    // The decision must still come out of this panel's own past, value for value.
    if (W.decide(W.snapshot(panel, t), t, cfg).hash !== decision.hash) throw Error('The history behind ' + date + ' changed after it was locked. Its inputs no longer match. Nothing was scored.');
  });
  return made.map((decision, i) => measureOne(panel, decision, body.dates[i], cfg));
}

// ------------------------------------------------------------ the confirmatory run

// Stage one. The whole rule as data: which plan is the candidate, what it is
// compared with, on which dates, under which settings and which code. Its
// checksum is what gets approved. cfg itself rides along unhashed, because a
// function cannot be stored as data; settings records its source text.
function specFor(cfg, {candidate, baseline = FROZEN.default, dates = FROZEN.evaluation.decisions, identity = null, source = null} = {}) {
  const names = [...cfg.policies, ...Object.keys(cfg.extra || {})];
  for (const need of [candidate, baseline, 'none']) if (!names.includes(need)) throw Error('The specification needs these plans among its policies: the candidate, ' + baseline + ' and none');
  if (candidate === baseline) throw Error('The candidate cannot be its own baseline');
  // signal-specification-2: also names the data it expects (`source`), the draft of protocol 2 it was written under, and the tie rules.
  const body = {format: 'signal-specification-2', basedOn: {protocol: FROZEN.version, protocolSha: protocolSha(), amendment: AMENDMENT, amendmentSha: amendmentSha(), governedBy: governing(cfg).label}, model: L.VERSION, code: codeSha(),
    candidate, baseline, primary: FROZEN.primary.measure, dates: [...dates], independent: independentOf(dates), lowPrice: Math.min(...FROZEN.priceScenarios),
    // The fingerprint of the private salt that names the sites. The boards are drawn by name, so this is the sample.
    identity,
    // The data this rule may be run on: kind, snapshots, generation, file format and the sealed-file ledger.
    source,
    rules: {ties: L.digest(TIES), scorer: 'research/paired.js', support: 'pooled sum above zero; at least 4 of 5 dates above zero; above zero without any one date; pooled carry sum above zero'},
    settings: W.settingsOf(cfg)};
  const spec = {...body, sha: L.digest(body)};
  // No `approved` field: an approval is a record ABOUT a specification and is never part of one.
  return Object.defineProperty(spec, 'cfg', {value: cfg, enumerable: false, configurable: true});
}
// Is this still the specification that was written, and would the same inputs
// produce it again on this computer today? Returns the reason it is not, or null.
function intact(spec) {
  if (!spec || typeof spec !== 'object') return 'there is no specification';
  const {sha, ...body} = spec;
  if (spec.format !== 'signal-specification-2' || L.digest(body) !== sha) return 'this specification was changed after it was made, or is not a version 2 specification';
  if (!spec.cfg || L.digest(W.settingsOf(spec.cfg)) !== L.digest(spec.settings)) return 'the settings handed to the run are not the ones in the specification';
  const again = specFor(spec.cfg, {candidate: spec.candidate, baseline: spec.baseline, dates: spec.dates, identity: spec.identity, source: spec.source});
  if (again.sha !== sha) return 'this specification was written against different code, protocol text or tie rules than are on this computer';
  return null;
}

// The only thing that touches the panel during a run. It hands out the days
// before a decision, in date order, and an outcome only after that decision
// is frozen. Everything it hands out and everything it refuses is listed.
function reader(panel) {
  if (!W.isPanel(panel)) throw Error('This is not a loaded panel');
  const frozen = new Map(), r = {kind: panel.kind, source: sourceOf(panel), expected: expectedSource(panel), custody: custodyOf(panel), identity: (panel.provenance || {}).identity ?? null, opened: [], refused: []};
  // How much calendar and how much verified source lies behind a date. It reads the day list and the source flags only, and hands out no value.
  r.coverage = (date, cfg) => {
    const t = panel.days.indexOf(date), need = W.historyNeeded(cfg), buffer = need - cfg.lookbackWeeks * cfg.block;
    return {t, need, unverified: t < need ? null : panel.source.slice(t - need, t - buffer).filter(ok => !ok).length};
  };
  let last = -1;
  const refuse = why => { r.refused.push(why); throw Error(why); };
  const index = date => { const t = panel.days.indexOf(date); if (t < 0) refuse('Decision date ' + date + ' is not in the panel. No other date is used in its place.'); return t; };
  r.has = date => panel.days.includes(date);
  r.prefix = date => {
    const t = index(date);
    if (t <= last) refuse('History is opened in date order. ' + date + ' was asked for after ' + panel.days[last] + '.');
    last = t;
    const file = W.snapshot(panel, t);                 // ends the day before; late reports and later corrections are not in it
    r.opened.push({date, days: t, lastDay: file.days[t - 1] || null});
    return file;
  };
  r.freeze = (date, hash) => { if (frozen.has(date)) refuse('The decision of ' + date + ' is already frozen.'); frozen.set(date, hash); };
  r.outcome = date => {
    if (!frozen.has(date)) refuse('The outcome of ' + date + ' was asked for before its decision was frozen.');
    const end = Math.min(panel.days.length, index(date) + LONG);
    return W.loadPanel({format: W.FORMAT, kind: panel.kind, provenance: panel.provenance, availability: panel.availability, revisionsKept: panel.revisionsKept,
      days: panel.days.slice(0, end), source: panel.source.slice(0, end), rewards: panel.rewards.slice(0, end),
      sites: panel.sites.map(s => ({id: s.id, bytes: s.bytes.slice(0, end), arrived: s.arrived.slice(0, end), earlier: s.earlier.filter(e => e.day < end)}))});
  };
  READERS.add(r);
  return r;
}
const READERS = new WeakSet();

// Stage two. One pass, in date order, that nobody steers.
//   1. Check everything that can be checked WITHOUT opening a single day: the
//      input, the specification, the approval, the go-ahead, the sampling
//      identity, the source, the dates and the length and coverage of the
//      history behind each date. Any failure is written down and stops the run.
//      This holds for made-up panels too. The gate is never switched off to
//      rehearse: a rehearsal brings an invented approval for its own
//      specification. On real history only the project's own record counts.
//   2. For each date: open the days before it, decide, freeze the decision, write its fingerprint in the journal.
//   3. Write down the boards that must come back (the manifest).
//   4. Only then: read the outcomes.
//   5. Release the comparison only if every date is complete and the shared
//      scorer accepts every board. Otherwise release dates and counts, and no
//      comparative number at all.
// Each journal entry carries the hash of the one before, so an entry cannot be removed or reordered unnoticed.
// Step 1 on its own: every check that needs no day of data. It writes nothing
// and consumes nothing, so a run that fails here can be put right and tried
// again. Returns what the run needs, or throws with the reason.
// The part of step 1 that needs no panel at all: the specification is the one
// that was written, it is approved, and the caller gave the go-ahead for it.
// The durable run makes these checks before it reserves a run record, and a
// run record is reserved before any sealed file is decoded.
function admit(spec, opt = {}, real = true) {
  const stop = why => { throw Object.assign(Error(why), {refusal: true}); };
  const broken = intact(spec);
  if (broken) stop(broken[0].toUpperCase() + broken.slice(1) + '. Nothing was read.');
  const record = real ? approvals() : opt.approvals, a = opt.authorization || {};
  const shut = !approvalOf(spec, record) ? 'this specification has not been approved'
    : real && !spec.identity ? 'the specification does not name the private sampling identity'
    : a.spec !== spec.sha || a.phrase !== PHRASE ? 'the run was not authorised for this specification' : null;
  if (shut) stop((real ? 'The reserved outcomes stay closed: ' : 'The run stays closed: ') + shut + '. Nothing was read.');
  if (real && String(spec.dates) !== String(C.MANIFEST.reserved)) stop('The reserved run is for the five reserved dates and no others. Nothing was read.');
  if (real && (!spec.source || L.digest(spec.source) !== L.digest(pinnedSource()))) stop('The specification does not name the snapshots and sealed files pinned in this project. Nothing was read.');
  return {record, approval: approvalOf(spec, record)};
}
function preflight(input, spec, opt = {}) {
  const stop = why => { throw Object.assign(Error(why), {refusal: true}); };
  if (!READERS.has(input) && !W.isPanel(input)) stop('This is not a loaded panel or a reader made from one. Nothing was read.');
  const r = READERS.has(input) ? input : reader(input), real = !SYNTHETIC.includes(r.kind);
  if (real && !REAL.includes(r.kind)) stop('This panel is of an unknown kind ("' + r.kind + '"). It is not treated as a rehearsal. Nothing was read.');
  const {record} = admit(spec, opt, real), cfg = spec.cfg;
  if (spec.identity && r.identity !== spec.identity) stop('This panel was named and sampled with a different private salt than the specification names. Nothing was read.');
  // A real panel is checked by what its decoder verified, never by a checksum it claims about itself.
  if (real && r.custody.problems.length) stop('This panel does not prove where it came from: ' + r.custody.problems[0] + '. Nothing was read.');
  if (!spec.source || L.digest(spec.source) !== L.digest(r.expected)) stop('This panel is not the source this specification names: its kind, generation, snapshots, file format or sealed-file receipt differ. Nothing was read.');
  if (real && r.custody.spec !== spec.sha) stop('This panel was decoded under a different specification than the one being run. Nothing was read.');
  if (real && (!opt.reservedAs || r.custody.reservation !== opt.reservedAs))
    stop('On real history the run record is reserved first and the sealed files are decoded under it (research/confirm.js reserve). This panel was not decoded under this run record. Nothing was read.');
  for (const date of spec.dates) {
    const c = r.coverage(date, cfg);
    if (c.t < 0) continue;                              // a date missing from the data is kept as missing below: no verdict, and no other date in its place
    if (c.t < c.need) stop('Decision date ' + date + ' has ' + c.t + ' days of history before it and needs ' + c.need + '. No shorter history is used. Nothing was read.');
    if (c.unverified) stop('Decision date ' + date + ' has ' + c.unverified + ' day(s) with no verified usage source in its lookback. Nothing was read.');
  }
  return {r, real, cfg, approval: approvalOf(spec, record), record};
}
function sequence(input, spec, opt = {}) {
  const journal = opt.journal || [];
  const note = entry => {
    const body = {...entry, spec: spec && spec.sha, previous: journal.length ? journal[journal.length - 1].hash : null}, full = {...body, hash: L.digest(body)};
    journal.push(full);
    if (opt.onEntry) opt.onEntry(full);                 // a durable run writes each entry to disk as it happens (research/confirm.js)
  };
  let ready;
  try { ready = preflight(input, spec, opt); } catch (e) { if (e.refusal) note({type: 'refused', why: e.message}); throw e; }
  const {r, cfg, approval} = ready;
  note({type: 'opened', kind: r.kind, source: L.digest(r.expected), dates: spec.dates, settings: L.digest(spec.settings), code: spec.code, approvedBy: approval.actor});
  const made = spec.dates.map(date => {
    if (!r.has(date)) { note({type: 'missing', date, why: 'The decision date is not in the panel'}); return {date, decision: null}; }
    const file = r.prefix(date), decision = W.decide(file, file.days.length, cfg);
    r.freeze(date, decision.hash);
    note({type: 'decision', date, decision: decision.hash, skipped: decision.skipped || null, lastHistoryDay: decision.lastHistoryDay, roster: decision.roster || null,
      inputs: decision.boards ? decision.boards.map(b => b.inputs) : []});
    return {date, decision};
  });
  const manifest = manifestOf(made);
  note({type: 'manifest', boards: manifest.length, expected: spec.dates.length * cfg.boardsPerDecision, digest: L.digest(manifest)});
  const periods = made.map(({date, decision}) => {
    if (!decision) return {date, state: 'missing', why: 'The decision date is not in the panel', eligible: null, expected: cfg.boardsPerDecision, made: 0};
    const p = measureOne(r.outcome(date), decision, date, cfg);
    note({type: 'outcome', date, state: p.state, why: p.why || null});       // what happened, never what it showed
    return p;
  });
  const summary = summarize(periods, {independent: spec.independent, governedBy: governing(cfg)}), cand = summary.policies[spec.candidate];
  // The verdict itself comes from the shared scorer, on the manifest written before the outcomes were read.
  const rows = rowsOf(periods, spec.candidate, spec.baseline), five = String(spec.dates) === String(Paired.DATES) && cfg.boardsPerDecision === 10;
  const decision = five ? Paired.reservedDecision(rows, manifest, {budget: cfg.budget}) : Paired.block(rows, manifest, {dates: spec.dates, boardsPerDate: cfg.boardsPerDecision, budget: cfg.budget});
  const withheld = [...new Set([...summary.verdict.withheld, ...(cand ? cand.withheld : ['The candidate ' + spec.candidate + ' has no board to compare']),
    ...(decision.state === 'no verdict' ? ['The paired scorer gives no verdict: ' + decision.reason] : [])])];
  const released = withheld.length ? null : {...summary, candidate: spec.candidate, baseline: spec.baseline, decision, primaryPooledVsEqualGb: Paired.gb(BigInt(decision.pooledBytes))};
  // The complete result, or the decision to withhold it. A durable run saves
  // these exact bytes and reads them back BEFORE the completion entry exists,
  // and the completion entry carries their checksum (research/confirm.js).
  const result = {spec: spec.sha, released, withheld,
    diagnostics: periods.map(p => ({date: p.date, state: p.state, eligible: p.eligible ?? null, boards: p.made || 0}))};
  const saved = opt.save ? opt.save(result, note) : null;
  note({type: released ? 'released' : 'withheld', reasons: withheld, ...(saved ? {result: saved} : {})});
  return {spec: result.spec, journal, released, withheld, diagnostics: result.diagnostics};
}

// `periods` is every date that was meant to be scored, scored or not. The
// primary measure exists only when all of them were, and then only for a plan
// that was compared on every board at the same scheduled HNT as equal shares.
function summarize(periods, opt = {}) {
  const dates = periods.map(p => p.date), independent = opt.independent || independentOf(dates);
  const block = periods.filter(p => p.state !== 'scored').map(p => p.date + ' was not scored: ' + (p.why || p.state));
  for (const p of periods) if (p.state === 'scored' && p.made !== undefined && p.made < p.expected) block.push(p.date + ' made ' + p.made + ' of ' + p.expected + ' boards');
  const scored = periods.filter(p => p.state === 'scored'), gb = v => v / 1e9, policies = {};
  const names = [...new Set(scored.flatMap(p => p.boards.flatMap(b => Object.keys(b))))].filter(n => n !== 'equal' && n !== 'hindsight');
  // Twenty-one-day windows of decisions 14 days apart share a week. The
  // independent dates were named in advance. One that could not be followed
  // is reported as missing. Its neighbour does not take its place.
  const apart = scored.filter(p => p.followed && independent.includes(p.date)), apartMissing = independent.filter(d => !apart.some(p => p.date === d));
  const expected = L.sum(scored.map(p => p.expected ?? p.boards.length));
  for (const name of ['equal', ...names]) {
    const cells = p => p.boards.filter(b => b[name] && b.equal && b.none).map(b => ({r: b[name], e: b.equal, z: b.none, h: b.hindsight}));
    const all = scored.flatMap(cells), sum = (list, f) => L.sum(list.map(f));
    if (!all.length) continue;
    // Exact bytes, added by the shared scorer. A date is ahead only when its pooled bytes are above zero.
    const per = scored.map(p => { const c = cells(p), bytes = Paired.pooled(c.map(x => [x.r.servedBytes, x.e.servedBytes])); return {date: p.date, boards: c.length, bytes, vsEqualGb: Paired.gb(bytes)}; }).filter(p => p.boards);
    const totalBytes = per.reduce((a, p) => a + p.bytes, 0n), total = Paired.gb(totalBytes), same = all.every(x => Math.abs(x.r.scheduled - x.e.scheduled) < 1e-9);
    const paid = sum(all, x => x.r.paid), served = gb(sum(all, x => x.r.servedBytes));
    const after = list => {
      const c = list.flatMap(cells).filter(x => x.r.live21 !== undefined && x.e.live21 !== undefined);
      return !c.length ? null : {periods: list.length, boards: c.length, onlineDay14: L.mean(c.map(x => x.r.live)), onlineDay21: L.mean(c.map(x => x.r.live21)),
        vsEqualOnlineDay21: L.mean(c.map(x => x.r.live21 - x.e.live21)), weekThreeShare: 100 * sum(c, x => x.r.lateServedBytes) / sum(c, x => x.r.lateDemandBytes),
        weekThreeVsEqualGb: gb(sum(c, x => x.r.lateServedBytes - x.e.lateServedBytes))};
    };
    const out = Paired.sign(totalBytes), left = per.map(p => ({without: p.date, bytes: totalBytes - p.bytes, pooledVsEqualGb: Paired.gb(totalBytes - p.bytes)}));
    const broke = L.sum(scored.map(p => (p.failed && p.failed[name]) || 0));
    // Every reason this plan has no primary result. An empty list is the only way to get one.
    const withheld = [...block];
    if (broke) withheld.push(name + ' failed on ' + broke + ' of ' + expected + ' boards');
    else if (all.length < expected) withheld.push(name + ' could be compared on ' + all.length + ' of ' + expected + ' boards');
    if (!same) withheld.push(name + ' and equal shares did not schedule the same HNT');
    policies[name] = {boards: all.length, boardsExpected: expected, withheld,
      // The primary measure exists only for a complete block, on every board, with both arms promising the same HNT.
      sameScheduledAsEqual: same, primaryPooledVsEqualGb: withheld.length ? null : total, pooledVsEqualGb: total, pooledVsNoneGb: gb(sum(all, x => x.r.servedBytes - x.z.servedBytes)),
      pooledServedGb: served, pooledShare: 100 * sum(all, x => x.r.servedBytes) / sum(all, x => x.r.demandBytes), meanBoardShare: L.mean(all.map(x => x.r.share)),
      periods: per.map(({bytes, ...p}) => ({...p, vsEqualBytes: String(bytes)})), periodsAhead: per.filter(p => p.bytes > 0n).length, periodsBehind: per.filter(p => p.bytes < 0n).length,
      worstPeriod: (({bytes, ...p}) => p)(per.reduce((w, p) => p.bytes < w.bytes ? p : w)),
      lowestPrice: {price: scored[0].lowPrice, pooledVsEqualGb: gb(sum(all, x => x.r.lowServedBytes - x.e.lowServedBytes)), meanBoardShare: L.mean(all.map(x => x.r.lowShare)), onlineDay14: L.mean(all.map(x => x.r.lowLive))},
      scheduledHnt: sum(all, x => x.r.scheduled), paidHnt: paid, servedGbPerPaidHnt: paid > 0 ? served / paid : null,
      onlineDay14: L.mean(all.map(x => x.r.live)), siteDays: sum(all, x => x.r.siteDays),
      afterFunding: {all: after(scored.filter(p => p.followed)), overlapDays: FROZEN.evaluation.persistenceOverlapDays, independent: after(apart), independentDates: [...independent], independentMissing: apartMissing},
      hindsightRegretGb: gb(sum(all, x => x.h.servedBytes - x.r.servedBytes)),
      leaveOneOut: left.map(({bytes, ...x}) => x), signHoldsWithoutAnyOneDate: per.length > 1 && out !== 0 && left.every(x => Paired.sign(x.bytes) === out)};
  }
  // The document that governed these periods, by name. Periods built by hand carry none, and the summary then says so instead of assuming 1.0.
  const governed = opt.governedBy ? [opt.governedBy] : [...new Map(periods.filter(p => p.governedBy).map(p => [p.governedBy.label, p.governedBy])).values()];
  return {protocol: governed.length === 1 ? governed[0].label : governed.length ? 'mixed: ' + governed.map(g => g.label).join(' and ') : 'not stated', governedBy: governed.length === 1 ? governed[0] : null, periods: scored.length, notScored: periods.filter(p => p.state !== 'scored').map(p => ({date: p.date, state: p.state, why: p.why})),
    // complete: every date that was meant to be scored was. Without that there is no verdict, only the list of what is missing.
    verdict: {complete: !block.length, datesExpected: dates, datesScored: scored.map(p => p.date), withheld: block},
    default: FROZEN.default, policies, limits: FROZEN.limits};
}

// ------------------------------------------------------------ the proposal, and its rehearsal

// What the draft of protocol 2 proposes. NOT approved, NOT in force. It is
// written here so the draft, the rehearsal, the development run and (if
// Richard approves it) the real run all read one definition.
//   buffer 1       history ends two days before the decision
//   exact+topup    the one candidate: every pair of usable past weeks counted once, leftovers spread
//   equal          the baseline. `none` is kept only to report the gain over no grants
const PROPOSED = Object.freeze({candidate: 'exact+topup', baseline: 'equal', cfg: Object.freeze({...W.PROTOCOL, buffer: 1, policies: Object.freeze(['none', 'equal', 'exact+topup'])})});
const proposedSpec = (identity = null, source = pinnedSource()) => specFor(PROPOSED.cfg, {candidate: PROPOSED.candidate, baseline: PROPOSED.baseline, dates: C.MANIFEST.reserved, identity, source});
// An invented approval and go-ahead for a made-up panel. It names no person, and sequence() ignores it on real history.
const rehearsalGate = spec => ({approvals: {format: 'signal-approvals-1', approvals: [{spec: spec.sha, actor: 'rehearsal on a made-up panel (not a person)', date: '2026-12-30'}]},
  authorization: {spec: spec.sha, phrase: PHRASE}});

// The exact runner of the confirmatory run, on a made-up panel that follows
// the real calendar. Same specification rules, same checks, same journal.
// The only differences are the panel, which says it is made up, and the
// approval, which is invented for it.
function rehearse(seed = 1) {
  const F = require('./fixtures.js'), raw = F.makePanel(seed, {sites: 420, weeks: 20, gapDay: -1, start: '2026-08-03'});
  raw.provenance = {...raw.provenance, label: 'MADE-UP PANEL FOR REHEARSAL', identity: 'rehearsal-identity-' + seed, generation: 'made-up-generation-' + seed, snapshots: {made: 'up'}, manifest_version: 0};
  const panel = W.loadPanel(raw), spec = specFor(PROPOSED.cfg, {candidate: PROPOSED.candidate, baseline: PROPOSED.baseline, dates: C.MANIFEST.reserved, identity: raw.provenance.identity, source: expectedSource(panel)});
  const source = reader(panel), run = sequence(source, spec, rehearsalGate(spec));
  return {panel: {kind: panel.kind, label: raw.provenance.label, range: [panel.days[0], panel.days[panel.days.length - 1]], sites: panel.sites.length}, spec, run, opened: source.opened, refused: source.refused};
}

if (require.main === module) {
  const what = process.argv[2];
  if (what === 'spec') {
    const id = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : null, spec = proposedSpec(id), approved = !!approvalOf(spec, approvals());
    if (process.argv.includes('--json')) console.log(JSON.stringify({...spec, approved}));
    else {
      console.log(JSON.stringify(spec, null, 1));
      console.log('\nDRAFT (' + governing(PROPOSED.cfg).label + '). approved: ' + approved + '. This checksum changes with any edit to: ' + CODE.join(', ') + ', ' + AMENDMENT + ', research/protocol.json, pipeline/snapshots.json, pipeline/sealed.json. It does not change when an approval is recorded in research/approvals.json.');
    }
  } else if (what === 'rehearse') {
    const r = rehearse(Number(process.argv[3]) || 1), v = r.run.released;
    console.log('REHEARSAL ON A MADE-UP PANEL (' + r.panel.label + ', ' + r.panel.range.join(' to ') + ', ' + r.panel.sites + ' sites). Nothing below is evidence about Helium.');
    console.log('Specification ' + r.spec.sha.slice(0, 16) + '… (' + r.spec.basedOn.governedBy + ', with an invented approval for this made-up panel only). Candidate ' + r.spec.candidate + ' against ' + r.spec.baseline + ', buffer ' + r.spec.settings.buffer + '.');
    for (const e of r.run.journal) console.log('  ' + e.type.padEnd(9) + (e.date || '').padEnd(11) + (e.type === 'decision' ? 'history to ' + e.lastHistoryDay + '  decision ' + e.decision.slice(0, 12) + '…' : e.type === 'outcome' ? e.state : e.type === 'manifest' ? e.boards + ' of ' + e.expected + ' boards written down' : e.type === 'withheld' ? e.reasons.join('; ') : ''));
    for (const o of r.opened) console.log('  history handed over for ' + o.date + ' ended on ' + o.lastDay);
    console.log(v ? 'Released: every date complete. Primary on made-up data: ' + v.primaryPooledVsEqualGb.toFixed(2) + ' GB against equal shares over ' + v.policies[r.spec.candidate].boards + ' boards. Dates ahead: ' + v.decision.datesAhead + ' of 5. Rule on made-up data: ' + v.decision.state + '.'
      : 'Withheld: ' + r.run.withheld.join('; '));
  } else console.log('node research/evaluate.js spec [identity] [--json]   print the proposed specification (draft)\nnode research/evaluate.js rehearse [seed]           run the confirmatory runner on a made-up panel');
}
module.exports = {FROZEN, APPROVALS_FILE, PHRASE, SYNTHETIC, CODE, NOT_COVERED, AMENDMENT, CUSTODY, TIES, PROPOSED, protocolSha, codeSha, fileSha, amendmentSha, governing, approvals, approvalOf, approvalsOf, admit, sourceOf,
  custodyOf, contentsSha, receiptOf, daysSha, expectedSource, pinnedSource, independentOf, lock, measure, measureOne, summarize,
  boardId, manifestOf, rowsOf, specFor, intact, proposedSpec, rehearsalGate, reader, preflight, sequence, rehearse};
