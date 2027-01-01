#!/usr/bin/env node
/* ONE MANIFEST, ONE COMPARISON PATH.

   Every comparison of two funding plans goes through the four steps below, in
   this order, whatever price is used to value the payments:

     1. frame     every decision is made once, from what was visible on its
                  day. Both grant vectors of every board are taken from that one
                  decision. Anything that would make a comparison unfair is
                  refused here, by name, before a single outcome is read.
     2. commit    the ordered sites of every board, the last history day, the
                  settings, both grant vectors, the budget, the dates and the
                  code fingerprint are written to a PRIVATE file. Its sha256 is
                  the commitment. Nothing has been scored yet.
     3. replay    one price path is replayed. First the frame is checked
                  against the saved commitment; a frame that no longer matches
                  is refused. Then every site runs through the one production
                  ledger (dist/engine.js runSite). A fixed price is one number.
                  Recorded daily prices are a list, one price per day.
     4. match     dates that could be replayed under BOTH price paths form the
                  matched set. A date with a day that has no recorded price is
                  unavailable for the daily path and is left out of both
                  matched columns. The primary (fixed-price) population never
                  changes because a secondary price is missing.

   What is refused in step 1: a scored day with no verified usage source, a
   window that runs past the panel, a decision that gave no boards or the
   wrong number of boards, a board without 20 different sites, a board that
   appears twice, a plan that was not made, a grant that is not a whole number
   of HNT from 0 up, a plan that does not add up to the budget, and the 'drop'
   rule for missing reports (it removes grants, so budgets stop being equal).

   The file written in step 2 holds site aliases. It is private: it goes to a
   folder the caller names, never to the project folder for a made-up panel,
   and only under .cache/ for real history. Reports carry its sha256 only. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const L = require('./lib.js'), W = require('./walkforward.js'), E = require('./evaluate.js'), D = require('./development.js'), Paired = require('./paired.js');
const S = L.S, FORMAT = 'signal-comparison-1', ROOT = path.resolve(__dirname, '..');
const DAY = /^\d{4}-\d\d-\d\d$/;

const refuse = why => { throw Error(why + ' Nothing was compared.'); };
const names = config => ({candidate: config.candidate, baseline: config.baseline});

// ------------------------------------------------------------ 1. the frame

// The checks that need no panel. Run when a frame is made and again before every replay.
function validate(frame, config) {
  const cfg = config.cfg, seen = new Set();
  if (!frame || !Array.isArray(frame.dates) || frame.dates.length !== config.dates.length || frame.dates.some((d, i) => d.date !== config.dates[i])) refuse('The dates are not the ones written down.');
  for (const d of frame.dates) {
    if (!DAY.test(d.date) || !Array.isArray(d.window) || d.window.length !== cfg.window || d.window[0] !== d.date) refuse(d.date + ' does not have its ' + cfg.window + ' scored days.');
    if (!Array.isArray(d.boards) || d.boards.length !== cfg.boardsPerDecision) refuse(d.date + ' has ' + (d.boards || []).length + ' boards and needs ' + cfg.boardsPerDecision + '.');
    for (const b of d.boards) {
      if (typeof b.id !== 'string' || !b.id) refuse('A board of ' + d.date + ' has no name.');
      if (seen.has(b.id)) refuse('Board ' + b.id + ' appears twice.');
      seen.add(b.id);
      if (!Array.isArray(b.sites) || b.sites.length !== cfg.boardSize || new Set(b.sites).size !== cfg.boardSize) refuse('Board ' + b.id + ' of ' + d.date + ' does not have ' + cfg.boardSize + ' different sites.');
      const required = names(config), off = d.unavailable || {};
      for (const role of new Set([...Object.keys(required), ...Object.keys(b.grants || {}), ...(frame.roles || [])])) {
        const name = required[role] || role, g = b.grants && b.grants[role];
        if (off[role] && !required[role]) { if (g) refuse('Board ' + b.id + ' of ' + d.date + ' has a ' + name + ' plan on a date marked unavailable for it.'); continue; }
        if (!Array.isArray(g)) refuse('Board ' + b.id + ' of ' + d.date + ' has no plan for ' + name + '.');
        if (g.length !== cfg.boardSize || g.some(v => !Number.isSafeInteger(v) || v < 0)) refuse('A grant on board ' + b.id + ' of ' + d.date + ' is not a whole HNT amount from 0 up.');
        if (L.sum(g) !== cfg.budget) refuse('The ' + name + ' plan on board ' + b.id + ' of ' + d.date + ' does not add up to the ' + cfg.budget + ' HNT budget.');
      }
    }
  }
  return frame;
}

function frame(panel, config = D.CONFIG) {
  D.check(panel, config);                                     // identity, pinned source, verified lookback, the development allowlist
  const cfg = config.cfg;
  if ((cfg.missing || 'zero') === 'drop') refuse('Dropping a site with a missing report also drops its grant, so the two plans would no longer have equal budgets.');
  const dates = config.dates.map(date => {
    const t = panel.days.indexOf(date), window = panel.days.slice(t, t + cfg.window);
    if (window.length !== cfg.window) refuse('The ' + cfg.window + ' scored days after ' + date + ' are not all in the panel.');
    const bad = window.filter((_, i) => !panel.source[t + i]);
    if (bad.length) refuse('The scored days of ' + date + ' include ' + bad.join(', ') + ', which has no verified usage source.');
    const decision = W.decide(panel, t, cfg);
    if (decision.skipped || !decision.boards) refuse(date + ' gave no boards: ' + (decision.skipped || 'no reason recorded') + '.');
    return {date, t, window, asOf: decision.lastHistoryDay, decision: decision.hash,
      boards: decision.boards.map((b, k) => ({id: E.boardId(decision, k), sites: [...b.ids], weeks: b.features.weeks.length,
        grants: Object.fromEntries(Object.entries(names(config)).filter(([, name]) => Array.isArray(b.plans[name]) && !(name in (b.failed || {}))).map(([role, name]) => [role, [...b.plans[name]]]))}))};
  });
  return validate({format: FORMAT, dates}, config);
}

// ------------------------------------------------------------ 2. the commitment

const panelFacts = panel => { const p = panel.provenance || {}; return {kind: panel.kind, identity: p.identity ?? null, range: [panel.days[0], panel.days[panel.days.length - 1]], sites: panel.sites.length,
  source: L.digest({...E.expectedSource(panel), receipt: null}), files: p.days_sha256 ?? null}; };

function commitmentOf(frame, panel, config) {
  const cfg = config.cfg;
  return {format: FORMAT, config: D.digestOf(config), candidate: config.candidate, baseline: config.baseline, budget: cfg.budget, settings: W.settingsOf(cfg),
    model: L.VERSION, code: E.codeSha(), ties: L.digest(E.TIES), panel: panelFacts(panel),
    dates: frame.dates.map(d => ({date: d.date, asOf: d.asOf, window: [d.window[0], d.window[d.window.length - 1]], decision: d.decision, planning: d.planning ?? null, unavailable: d.unavailable ?? null,
      boards: d.boards.map(b => ({id: b.id, sites: b.sites, grants: b.grants}))}))};
}

const inside = (dir, parent) => { const rel = path.relative(parent, path.resolve(dir)); return !rel.startsWith('..') && !path.isAbsolute(rel); };

// Writes the private commitment. Returns its sha256 and where it was written.
function commit(frame, panel, dir, config = D.CONFIG) {
  if (!dir) refuse('Name a private folder for the commitment first.');
  const real = panel.kind === 'history';
  if (real && !inside(dir, path.join(ROOT, '.cache'))) refuse('The commitment of a real panel holds site aliases and stays under .cache/.');
  if (!real && inside(dir, ROOT)) refuse('A made-up commitment is written outside the project folder.');
  validate(frame, config);
  const body = commitmentOf(frame, panel, config), sha = L.digest(body), file = path.join(path.resolve(dir), sha + '.commitment.json'), text = JSON.stringify({sha, body}) + '\n';
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  if (fs.existsSync(file)) { if (fs.readFileSync(file, 'utf8') !== text) refuse('A different commitment already exists under this name.'); }
  else { const fd = fs.openSync(file, 'wx', 0o600); try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
  return {sha, file};
}

// The frame in hand must be exactly what the saved file says. Called before every replay.
function verify(panel, frame, committed, config) {
  if (!committed || !committed.file || !fs.existsSync(committed.file)) refuse('The commitment file is missing.');
  let saved;
  try { saved = JSON.parse(fs.readFileSync(committed.file, 'utf8')); } catch { refuse('The commitment file was changed and can no longer be read.'); }
  if (!saved || saved.sha !== committed.sha || L.digest(saved.body) !== saved.sha) refuse('The commitment file was changed after it was written.');
  if (L.digest(saved.body.panel) !== L.digest(panelFacts(panel))) refuse('This is not the panel the commitment was made from.');
  if (saved.body.code !== E.codeSha() || saved.body.model !== L.VERSION) refuse('The code changed after the commitment was written.');
  if (L.digest(commitmentOf(validate(frame, config), panel, config)) !== saved.sha) refuse('These are not the boards and grants that were committed.');
  return saved.sha;
}

// ------------------------------------------------------------ 3. one replay

const perPaid = (gb, paidHnt) => paidHnt > 0 ? gb / paidHnt : null;      // nothing paid: there is nothing to divide by

// One board, one grant vector, one price path, through the production ledger.
function runBoard(rows, grants, cfg, price) {
  const out = {bytes: 0, paid14: 0, usd: 0, open14: 0, siteDays: 0};
  rows.forEach((s, i) => {
    const r = S.runSite(s.bytes, grants[i] * L.BONES, cfg.cost, price, cfg.cut);
    out.bytes += r.served; out.paid14 += grants[i] * r.paidDays; out.siteDays += r.days; if (r.closed === null) out.open14++;
    for (const day of r.ledger) out.usd += day.grant;                    // every instalment that arrived, the closing morning's included
  });
  return out;
}

function priceFor(price, window) {
  if (price.kind === 'fixed') return {ok: typeof price.price === 'number' && Number.isFinite(price.price) && price.price >= 0, value: price.price, missing: []};
  if (price.kind !== 'daily' || !(price.prices instanceof Map)) refuse('A price path is either one fixed price or a map of recorded daily prices.');
  const list = window.map(day => { const v = price.prices.get(day); return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null; });
  return {ok: list.every(v => v !== null), value: list, missing: window.filter((_, i) => list[i] === null)};
}

// `pair` names the two grant vectors to compare, as [ahead-if-positive, reference]. The default is the configuration's own candidate and baseline.
function replay(panel, frame, committed, price, config = D.CONFIG, pair = ['candidate', 'baseline']) {
  const sha = verify(panel, frame, committed, config), cfg = config.cfg, days = cfg.window, zero = Array(cfg.boardSize).fill(0), [A, B] = pair;
  if (price.kind === 'fixed' && !priceFor(price, []).ok) refuse('The fixed price is not a number.');
  const rows = [], empty = () => ({bytes: 0, paid14: 0, usd: 0, open14: 0, siteDays: 0}), total = {candidate: empty(), baseline: empty(), none: empty()};
  let scheduled = 0;
  const dates = frame.dates.map(d => {
    const off = d.unavailable || {}, none = [A, B].find(role => off[role]);
    if (none) return {date: d.date, window: [d.window[0], d.window[days - 1]], state: 'unavailable', why: off[none]};
    const at = priceFor(price, d.window);
    if (!at.ok) return {date: d.date, window: [d.window[0], d.window[days - 1]], state: 'unavailable', why: 'No recorded price for ' + at.missing.join(', ') + '. No price is filled in.'};
    const sum = {candidate: empty(), baseline: empty(), none: empty()};
    let demand = 0, ahead = 0, behind = 0;
    for (const b of d.boards) {
      const step = {t: d.t}, board = {ids: b.sites}, ga = b.grants[A], gb = b.grants[B];
      if (!ga || !gb) refuse('Board ' + b.id + ' of ' + d.date + ' has no plan for ' + (ga ? B : A) + '.');
      const actual = L.board(W.cohort(panel, step, board, cfg).rows), carried = L.board(W.cohort(panel, step, board, {...cfg, missing: 'carry'}).rows);
      const cell = {candidate: runBoard(actual, ga, cfg, at.value), baseline: runBoard(actual, gb, cfg, at.value), none: runBoard(actual, zero, cfg, at.value)};
      const boardDemand = L.sum(actual.map(s => L.sum(s.bytes.slice(0, days))));
      demand += boardDemand;
      for (const k of Object.keys(sum)) for (const f of Object.keys(sum[k])) sum[k][f] += cell[k][f];
      if (cell.candidate.bytes > cell.baseline.bytes) ahead++; else if (cell.candidate.bytes < cell.baseline.bytes) behind++;
      rows.push({date: d.date, board: b.id, state: 'scored', weeks: b.weeks, demandBytes: boardDemand, candidateHnt: L.sum(ga), equalHnt: L.sum(gb),
        candidatePaidHnt: cell.candidate.paid14 / days, equalPaidHnt: cell.baseline.paid14 / days, candidateBytes: cell.candidate.bytes, equalBytes: cell.baseline.bytes,
        carryCandidateBytes: runBoard(carried, ga, cfg, at.value).bytes, carryEqualBytes: runBoard(carried, gb, cfg, at.value).bytes});
    }
    scheduled += d.boards.length * cfg.budget;
    for (const k of Object.keys(sum)) for (const f of Object.keys(sum[k])) total[k][f] += sum[k][f];
    const show = c => ({bytes: c.bytes, paidHnt: c.paid14 / days, usdDisbursed: c.usd, sitesOpenDay14: c.open14, siteDaysOpen: c.siteDays});
    return {date: d.date, window: [d.window[0], d.window[days - 1]], state: 'scored', boards: d.boards.length, demandBytes: demand,
      price: price.kind === 'fixed' ? {kind: 'fixed', usd: at.value} : {kind: 'daily', min: Math.min(...at.value), mean: L.mean(at.value), max: Math.max(...at.value)},
      candidate: show(sum.candidate), baseline: show(sum.baseline), none: show(sum.none),
      bytes: String(BigInt(sum.candidate.bytes) - BigInt(sum.baseline.bytes)), boardsAhead: ahead, boardsBehind: behind};
  });
  const scored = dates.filter(d => d.state === 'scored').map(d => d.date), manifest = frame.dates.filter(d => scored.includes(d.date)).flatMap(d => d.boards.map(b => ({date: d.date, board: b.id})));
  const block = scored.length ? Paired.block(rows, manifest, {dates: scored, boardsPerDate: cfg.boardsPerDecision, budget: cfg.budget}) : {state: 'no verdict', reason: 'no date could be replayed under this price path'};
  const demandGb = L.sum(dates.filter(d => d.state === 'scored').map(d => d.demandBytes)) / 1e9, noneGb = total.none.bytes / 1e9;
  const arm = (c, hnt) => { const gb = c.bytes / 1e9, paid = c.paid14 / days; return {scheduledHnt: hnt, paidHnt: paid, unpaidHnt: hnt - paid, usdDisbursed: c.usd, servedGb: gb, shareOfDemand: demandGb ? gb / demandGb : null,
    gbOverNoGrants: gb - noneGb, gbOverNoGrantsPerPaidHnt: perPaid(gb - noneGb, paid), sitesOpenDay14: c.open14, siteDaysOpen: c.siteDays}; };
  return {commitment: sha, pair, price: price.kind === 'fixed' ? {kind: 'fixed', usd: price.price} : {kind: 'daily'}, rows, dates, block,
    population: {dates: scored, unavailable: dates.filter(d => d.state !== 'scored').map(d => ({date: d.date, why: d.why})), boards: rows.length, demandGb},
    arms: {candidate: arm(total.candidate, scheduled), baseline: arm(total.baseline, scheduled), none: arm(total.none, 0)}};
}

// ------------------------------------------------------------ 4. the matched set

function match(frame, primary, secondary, config) {
  const cfg = config.cfg, both = primary.population.dates.filter(d => secondary.population.dates.includes(d));
  const manifest = frame.dates.filter(d => both.includes(d.date)).flatMap(d => d.boards.map(b => ({date: d.date, board: b.id})));
  const side = r => both.length ? Paired.block(r.rows.filter(x => both.includes(x.date)), manifest, {dates: both, boardsPerDate: cfg.boardsPerDecision, budget: cfg.budget}) : {state: 'no verdict', reason: 'no date is available under both price paths'};
  return {dates: both, boards: manifest.length, leftOut: [...primary.population.unavailable, ...secondary.population.unavailable], fixed: side(primary), recorded: side(secondary)};
}

// All four steps. `prices` is a Map of day -> dollars per HNT (null where a day has no recorded price).
function run(panel, {config = D.CONFIG, prices, dir, fixed = null} = {}) {
  const made = frame(panel, config), committed = commit(made, panel, dir, config);
  const primary = replay(panel, made, committed, {kind: 'fixed', price: fixed ?? config.cfg.price}, config);
  if (primary.block.state !== 'complete') refuse('The primary comparison is not complete: ' + primary.block.reason + '.');
  const secondary = replay(panel, made, committed, {kind: 'daily', prices}, config);
  const strip = r => { const {rows, ...rest} = r; return rest; };          // board rows stay inside; a report carries totals
  return {report: 'signal-comparison', format: FORMAT, measured: panel.kind === 'history', commitment: committed.sha,
    config: {name: config.name, digest: D.digestOf(config), candidate: config.candidate, baseline: config.baseline, planningPrice: config.cfg.price},
    frame: {decisions: made.dates.length, boards: made.dates.length * config.cfg.boardsPerDecision, asOf: made.dates.map(d => ({date: d.date, lastHistoryDay: d.asOf}))},
    primary: strip(primary), secondary: strip(secondary), matched: match(made, primary, secondary, config)};
}

module.exports = {FORMAT, validate, frame, commitmentOf, commit, verify, replay, match, run, perPaid};
