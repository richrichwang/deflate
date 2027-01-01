/* Regression tests for the second independent review, 2026-12-30.

   Each test below was run against the reviewed code first and its failure
   saved, except where a comment says "passed already" (checks the review asked
   for that the code already met). Every panel here is made up. Real 2026
   dates are used only so the made-up panels follow the real calendar. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), {execFileSync} = require('node:child_process');
const W = require('../research/walkforward.js'), E = require('../research/evaluate.js'), C = require('../research/calendar.js'), L = require('../research/lib.js');
const P = require('../research/paired.js');
const ROOT = path.join(__dirname, '..');

// A made-up panel on real calendar dates. Reports become visible two mornings
// after their day, like the real batches, so the buffer-day clock is exercised.
function make({start = '2026-08-09', end = '2026-12-20', lag = 2, sites = 40, kind = 'rehearsal', generation = 'made-up-generation-1', identity = 'made-up-salt-1',
  value = (i, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8} = {}) {
  const days = []; for (let d = start; d <= end; d = C.add(d, 1)) days.push(d);
  return {format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false,
    provenance: {label: 'MADE-UP PANEL', identity, generation, snapshots: {example: generation}, manifest_version: 3}, days,
    sites: Array.from({length: sites}, (_, i) => ({id: 'fake' + String(i).padStart(3, '0'), bytes: days.map((_, j) => value(i, j)), arrived: days.map((_, j) => j + lag)}))};
}
const DATES = C.MANIFEST.reserved, CANDIDATE = 'exact+topup';
const small = {...E.PROPOSED.cfg, boardsPerDecision: 2};
const specOf = (panel, more = {}, cfg = small) => E.specFor(cfg, {candidate: CANDIDATE, dates: DATES, identity: 'made-up-salt-1', source: E.expectedSource(panel), ...more});
// An invented approval and the matching go-ahead, for made-up panels only.
const ok = spec => ({approvals: {format: 'signal-approvals-1', approvals: [{spec: spec.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30'}]},
  authorization: {spec: spec.sha, phrase: E.PHRASE}});

// ------------------------------------------------------------ A. one way of scoring

test('a date is won on pooled GB, not on the average of board percentages', () => {
  // The review's two toy boards. A 10 GB board gains 4 GB. A 1,000 GB board loses 10 GB.
  const result = (total, served, scheduled = 100) => ({servedBytes: served * 1e9, demandBytes: total * 1e9, servedGb: served, share: 100 * served / total, scheduled, paid: scheduled,
    live: 1, siteDays: 1, lowServedBytes: served * 1e9, lowShare: 100 * served / total, lowLive: 1, closures: 0, firstMorning: 0});
  const board = (total, base, plan) => ({none: result(total, 0, 0), equal: result(total, base), hindsight: result(total, total), candidate: result(total, plan)});
  const boards = [board(10, 5, 9), board(1000, 950, 940)];
  const dev = W.summarize([{decision: {}, outcome: {state: 'scored', from: 'toy date', boards: boards.map(b => ({results: b, missing: 0, failed: []}))}}]).policies.candidate;
  assert.equal(dev.vsEqualPoints.mean, 19.5);                 // the mean share still says +19.5 points, and is still shown
  assert.equal(dev.pooledVsEqualGb, -6);                      // the date loses 6 GB
  assert.deepEqual([dev.periodsAhead, dev.periodsBehind], [0, 1]);   // so it is a loss. The reviewed code said 1 ahead.
  const fin = E.summarize([{state: 'scored', date: '2026-10-05', expected: 2, made: 2, boards}]).policies.candidate;
  assert.deepEqual([fin.pooledVsEqualGb, fin.periodsAhead, fin.periodsBehind], [-6, 0, 1]);
});

// The reviewer's sixteen cases for the shared scorer, under the project's own tests.
const manifest = P.DATES.flatMap(d => Array.from({length: 10}, (_, i) => ({date: d, board: 'board' + i})));
const rowsFor = (delta = [1, 1, 1, 1, 1]) => manifest.map((x, i) => ({...x, state: 'scored', candidateHnt: 100, equalHnt: 100,
  candidateBytes: 100 + delta[Math.floor(i / 10)], equalBytes: 100, carryCandidateBytes: 101, carryEqualBytes: 100}));
test('the reserved decision rule: four strict tests, and no verdict on anything incomplete', () => {
  for (const [name, values, want] of [['all wins', [1, 1, 1, 1, 1], true], ['one small loss', [2, 2, 2, 2, -1], true], ['zero total', [0, 0, 0, 0, 0], false], ['three wins', [3, 3, 3, 0, 0], false],
    ['one date drives the result', [10, 1, 1, 1, -3], false], ['outright loss', [1, 1, 1, 1, -9], false],
    // Exactly zero is not above zero: here the other four dates add to nothing once the first is left out.
    ['level without one date', [4, 1, 1, 1, -3], false], ['just above without any one date', [5, 2, 2, 2, -3], true]])
    assert.equal(P.reservedDecision(rowsFor(values), manifest).state, want ? P.SUPPORTED : P.NOT, name);
  assert.equal(P.reservedDecision(rowsFor().map(r => ({...r, carryCandidateBytes: r.carryEqualBytes})), manifest).state, P.NOT, 'carry must be above zero');
  for (const [name, patch] of [['failed board', {state: 'failed'}], ['unequal schedules', {equalHnt: 99}], ['carry missing', {carryEqualBytes: null}], ['bytes not whole', {candidateBytes: 1.1}],
    ['wrong date', {date: '2026-12-25'}], ['duplicate', {board: 'board1'}]]) {
    const r = rowsFor(); Object.assign(r[0], patch);
    const out = P.reservedDecision(r, manifest);
    assert.deepEqual(Object.keys(out), ['state', 'reason'], name);        // no number comes out at all
    assert.equal(out.state, 'no verdict', name);
  }
  assert.equal(P.reservedDecision(rowsFor().slice(10), manifest.slice(10)).state, 'no verdict', 'a short calendar is refused even when manifest and rows agree');
  assert.deepEqual(P.reservedDecision(rowsFor(), manifest), P.reservedDecision(rowsFor().reverse(), manifest), 'order does not matter');
  const two = rowsFor().slice(0, 2);
  Object.assign(two[0], {candidateBytes: 9e9, equalBytes: 5e9}); Object.assign(two[1], {candidateBytes: 940e9, equalBytes: 950e9});
  assert.equal(P.paired(two, manifest.slice(0, 2)).pooledBytes, '-6000000000');
  // A tie is not a win: four dates level and one ahead is one date ahead.
  const level = P.paired(rowsFor([0, 0, 0, 0, 1]), manifest);
  assert.deepEqual([level.datesAhead, level.datesLevel, level.datesBehind], [1, 4, 0]);
  assert.deepEqual([P.sign(0n), P.sign(1n), P.sign(-1n)], [0, 1, -1]);
  // The development dates use the same arithmetic and get no label.
  const dev = P.block(rowsFor(), manifest, {dates: P.DATES, boardsPerDate: 10});
  assert.deepEqual([dev.state, dev.pooledBytes, 'tests' in dev], ['complete', '50', false]);
  assert.deepEqual(P.DATES, [...C.MANIFEST.reserved]);
});

// ------------------------------------------------------------ A. every week pair, once

// The reviewer's thin board: 57 days, reports only on the last 15, so exactly two past weeks are usable.
function thin(seed) {
  const n = 57, days = Array.from({length: n}, (_, i) => new Date(Date.UTC(2025, 11, 5 + seed + i)).toISOString().slice(0, 10)), rng = L.rng('sim-fixture-' + seed);
  return W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days,
    sites: Array.from({length: 20}, (_, i) => ({id: 'fake' + String(i).padStart(2, '0'), bytes: days.map((s, j) => j < n - 15 ? null : Math.round(rng() ** 4 * 12e9)), arrived: days.map((s, j) => j + 2)}))});
}
test('every ordered pair of usable weeks is counted exactly once, with equal weight', () => {
  const cfg = {...W.PROTOCOL, buffer: 1, boardsPerDecision: 1, policies: ['equal', 'robust+topup', CANDIDATE]};
  const p = thin(48), d = W.decide(p, 57, cfg).boards[0], weeks = d.features.weeks;
  assert.deepEqual(weeks, [0, 1]);
  // By hand: the four ordered pairs (0,0) (0,1) (1,0) (1,1), one table each, summed with weight one.
  const tables = weeks.flatMap(i => weeks.map(j => {
    const index = [...W.alignedWeek(57, i, cfg), ...W.alignedWeek(57, j, cfg)];
    return L.table(L.board(d.ids.map(id => ({id, bytes: index.map(k => p.sites.find(s => s.id === id).bytes[k])}))), cfg);
  }));
  assert.equal(tables.length, 4);
  const full = L.blend(tables), byHand = L.topUp(d.ids, L.solve(full), 100), served = g => L.P.evaluate(full, g).servedBytes;
  assert.deepEqual(d.plans[CANDIDATE], byHand);
  assert.deepEqual([L.sum(d.plans[CANDIDATE]), L.sum(d.plans.equal)], [100, 100]);
  assert.equal(d.features.exactPairs, 4);
  // 200 random draws weight the same four pairs 47, 51, 39 and 63 times and choose a different plan on this board.
  assert.deepEqual(Object.values(d.features.pairs).sort((a, b) => a - b), [39, 47, 51, 63]);
  assert.notDeepEqual(d.plans['robust+topup'], d.plans[CANDIDATE]);
  assert.ok(served(d.plans[CANDIDATE]) > served(d.plans['robust+topup']));
  // Eight complete weeks give 64 pairs. The count never depends on a random draw or on cfg.draws.
  const fat = W.loadPanel(make({start: '2026-08-09', end: '2026-10-04', sites: 20, kind: 'fixture'}));
  const a = W.decide(fat, 57, cfg).boards[0], b = W.decide(fat, 57, {...cfg, draws: 7, seed: 'another seed'}).boards[0];
  assert.deepEqual([a.features.weeks.length, a.features.exactPairs], [8, 64]);
  assert.deepEqual(a.ids, a.ids.slice().sort());
  assert.equal(L.LABELS[CANDIDATE].includes('every'), true);
  assert.ok(!W.PROTOCOL.policies.includes(CANDIDATE), 'protocol 1.0 never named this method, so its default list does not gain it');
  if (L.digest(a.ids) === L.digest(b.ids)) assert.deepEqual(a.plans[CANDIDATE], b.plans[CANDIDATE]);
});

// Passed already: the offsets were right. Kept because the review asked for the check in every scenario week.
test('every scenario week lines up weekday for weekday, across t-57 to t-2', () => {
  const cfg = E.PROPOSED.cfg, t = 100, all = new Set();
  for (let j = 0; j < 8; j++) W.alignedWeek(t, j, cfg).forEach((x, d) => { assert.equal((t + d - x) % 7, 0); assert.ok(x <= t - 2); all.add(x); });
  assert.deepEqual([Math.min(...all), Math.max(...all), all.size, W.historyNeeded(cfg)], [t - 57, t - 2, 56, 57]);
  // Day one of the fortnight is forecast from the same weekday a week back. Day seven's newest visible match is t-8.
  assert.deepEqual(W.alignedWeek(t, 0, cfg), [t - 7, t - 6, t - 5, t - 4, t - 3, t - 2, t - 8]);
  assert.deepEqual([C.requiredFrom('2026-02-09', {buffer: 1}), C.requiredFrom('2026-10-05', {buffer: 1})], ['2025-12-14', '2026-08-09']);
});

test('ties are broken by written rules, the same in whatever order the sites arrive', () => {
  // Twenty identical sites: every plan that funds sixteen of them fully serves the same forecast traffic.
  const days = Array.from({length: 57}, (_, i) => C.add('2026-01-01', i));
  const flat = W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days, sites: Array.from({length: 20}, (_, i) => ({id: 'A' + String(i).padStart(2, '0'), bytes: days.map(() => 1e9), arrived: days.map((_, d) => d + 2)}))});
  const b = W.decide(flat, 57, {...E.PROPOSED.cfg, boardsPerDecision: 1}).boards[0];
  // The rule: most traffic, then least HNT, then most sites online, then the highest site ID gets the least. Leftovers go to the least funded, lowest ID first.
  assert.deepEqual(b.plans[CANDIDATE], [...Array(16).fill(6), 4, 0, 0, 0]);
  // The written rules exist as text and are part of what a specification pins.
  assert.ok(Array.isArray(E.TIES) && E.TIES.length >= 4);
  const spec = specOf(W.loadPanel(make()));
  assert.equal(spec.rules.ties, L.digest(E.TIES));
  // Handing the solver the rows in another order changes nothing for any site.
  const rows = L.board(b.ids.map((id, i) => ({id, bytes: Array.from({length: 14}, (_, d) => (1 + (i * 7 + d) % 5) * 1e9)}))), tbl = L.table(rows, E.PROPOSED.cfg);
  const forward = L.topUp(tbl.map(s => s.id), L.solve(tbl), 100), back = tbl.slice().reverse(), reversed = L.topUp(back.map(s => s.id), L.solve(back), 100);
  assert.deepEqual(Object.fromEntries(tbl.map((s, i) => [s.id, forward[i]])), Object.fromEntries(back.map((s, i) => [s.id, reversed[i]])));
});

// ------------------------------------------------------------ C. what a run is bound to, checked before anything is opened

test('recording an approval does not change the specification it approves', () => {
  // A throwaway copy of the public source, as the reviewer's approval check made. Invented identity. The real record is not touched.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-approval-'));
  try {
    // Changed 2026-12-30 (custody gate): the specification checksum now binds the Python steps between the sealed files and
    // the panel, and a bound file that is missing builds no specification. So the copy takes pipeline/*.py as well.
    for (const [dir, keep] of [['dist', f => f.endsWith('.js')], ['research', f => f.endsWith('.js') || f.endsWith('.json')], ['pipeline', f => ['snapshots.json', 'sealed.json'].includes(f) || f.endsWith('.py')]]) {
      fs.mkdirSync(path.join(tmp, dir));
      for (const f of fs.readdirSync(path.join(ROOT, dir))) if (keep(f) && fs.statSync(path.join(ROOT, dir, f)).isFile()) fs.copyFileSync(path.join(ROOT, dir, f), path.join(tmp, dir, f));
    }
    const spec = () => JSON.parse(execFileSync(process.execPath, ['research/evaluate.js', 'spec', 'synthetic-only-identity', '--json'], {cwd: tmp, encoding: 'utf8'}));
    const before = spec();
    assert.equal(before.approved, false);
    fs.writeFileSync(path.join(tmp, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: [{spec: before.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30'}]}));
    const after = spec();
    assert.equal(after.sha, before.sha);          // the reviewed code gave a new ID here, so no approval could ever match
    assert.equal(after.approved, true);
  } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
  // In this checkout nothing is approved, and the record is not one of the fingerprinted code files.
  assert.deepEqual(E.approvals().approvals, []);
  assert.ok(!E.CODE.includes('research/approvals.json') && E.CODE.includes('research/evaluate.js') && E.CODE.includes('research/paired.js'));
  // An approval names who and when. A bare checksum is not one.
  const s = specOf(W.loadPanel(make()));
  assert.equal(E.approvalOf(s, {format: 'signal-approvals-1', approvals: [{spec: s.sha}]}), null);
});

test('a run is refused before anything is opened when the source, the dates, the settings or the approval do not match', () => {
  const panel = W.loadPanel(make()), spec = specOf(panel);
  const good = E.sequence(panel, spec, ok(spec));
  assert.equal(good.released.verdict.complete, true);
  const refused = (input, s, opt, why) => {
    const reader = typeof input.prefix === 'function' ? input : E.reader(input), log = [];
    assert.throws(() => E.sequence(reader, s, {...opt, journal: log}), why);
    assert.equal(reader.opened.length, 0, 'nothing was handed over: ' + why);
    assert.deepEqual(log.map(x => x.type), ['refused']);
  };
  // No approval, even on a made-up panel: the gate is never off.
  refused(panel, spec, {}, /has not been approved/);
  refused(panel, spec, {approvals: ok(spec).approvals}, /not authorised/);
  // The same sites and values from another generation of the source.
  refused(W.loadPanel(make({generation: 'made-up-generation-2'})), spec, ok(spec), /not the source this specification names/);
  // A specification object edited after it was made: one date removed, the old ID kept.
  const fewer = specOf(panel); fewer.dates.pop();
  refused(panel, fewer, ok(fewer), /specification was changed/);
  // A setting changed on the way in.
  const loose = specOf(panel); Object.defineProperty(loose, 'cfg', {value: {...small, price: 1}});
  refused(panel, loose, ok(loose), /settings handed to the run/);
  // Not a panel and not a reader.
  const log = [];
  assert.throws(() => E.sequence({kind: 'fixture', days: panel.days, sites: []}, spec, {...ok(spec), journal: log}), /not a loaded panel/);
  // A kind nobody has named is not waved through as a rehearsal.
  refused(W.loadPanel({...make(), kind: 'unknown'}), specOf(W.loadPanel({...make(), kind: 'unknown'})), {}, /unknown kind/);
  // Real history never accepts an approval handed in by the caller: only the project's own record counts, and it is empty.
  const real = W.loadPanel(make({kind: 'history'})), rs = specOf(real);
  refused(real, rs, ok(rs), /stay closed: this specification has not been approved/);
});

test('a decision with fewer than 57 days behind it is not made, in either runner', () => {
  const short = W.loadPanel(make({start: '2026-09-20'})), t = short.days.indexOf('2026-10-05');
  assert.equal(t, 15);
  assert.match(W.decide(short, t, small).skipped, /Fewer than 57 days of history/);
  const reader = E.reader(short), spec = specOf(short), log = [];
  assert.throws(() => E.sequence(reader, spec, {...ok(spec), journal: log}), /2026-10-05 has 15 days of history before it and needs 57/);
  assert.equal(reader.opened.length, 0);
  assert.deepEqual(log.map(x => x.type), ['refused']);
  // Long enough, but one lookback day has no verified usage source: also refused, before anything is opened.
  const raw = make(); raw.source = raw.days.map((_, i) => i !== 20); raw.sites.forEach(s => { s.bytes[20] = null; });
  const holed = W.loadPanel(raw), hs = specOf(holed), r2 = E.reader(holed);
  assert.throws(() => E.sequence(r2, hs, ok(hs)), /no verified usage source/);
  assert.equal(r2.opened.length, 0);
});

test('the run writes down its boards before it reads an outcome, and gives the five-date decision', () => {
  const r = E.rehearse(1), types = r.run.journal.map(x => x.type);
  assert.ok(types.indexOf('manifest') > types.lastIndexOf('decision') && types.indexOf('manifest') < types.indexOf('outcome'));
  assert.equal(r.run.journal.find(x => x.type === 'manifest').boards, 50);
  const d = r.run.released.decision;
  assert.ok([P.SUPPORTED, P.NOT].includes(d.state));
  assert.deepEqual(Object.keys(d.tests), ['primary', 'fourWins', 'everyLeaveOneOut', 'carry']);
  assert.equal(d.byDate.length, 5);
  // The number shown is the scorer's own, converted for display only.
  assert.equal(r.run.released.primaryPooledVsEqualGb, Number(d.pooledBytes) / 1e9);
  assert.equal(r.spec.candidate, CANDIDATE);
  assert.equal(r.spec.format, 'signal-specification-2');
});

// ------------------------------------------------------------ the draft of protocol 2

test('the draft of protocol 2 says what the code does, is named by the specification, and approves nothing', () => {
  const fs = require('node:fs'), path = require('node:path'), D = require('../research/development.js');
  const draft = JSON.parse(fs.readFileSync(path.join(__dirname, '../research/protocol-2.draft.json'), 'utf8'));
  assert.match(draft.status, /^DRAFT\. Not approved/);
  assert.deepEqual([draft.clock.buffer, draft.clock.historyNeededDays, draft.methods.candidate, draft.methods.baseline], [E.PROPOSED.cfg.buffer, 57, E.PROPOSED.candidate, E.PROPOSED.baseline]);
  assert.deepEqual([draft.dates.reserved, draft.dates.development, draft.dates.excludedAsSeen], [[...C.MANIFEST.reserved], [...D.CONFIG.dates], [...C.MANIFEST.exposed]]);
  assert.deepEqual([draft.boards.perDate, draft.boards.size, draft.boards.budgetHnt, draft.money.planningPrice, draft.money.cost], [10, 20, 100, 2, 1.25]);
  assert.deepEqual([draft.ties.digest, draft.source], [L.digest(E.TIES), E.pinnedSource()]);
  assert.deepEqual(draft.secondary.nonOverlapping, E.independentOf(C.MANIFEST.reserved));
  // The salt's fingerprint is in the draft. A fingerprint is 16 hex characters and cannot be turned back into the salt.
  assert.match(draft.identity.fingerprint, /^[0-9a-f]{16}$/);
  // The specification names this exact text, so editing the draft gives a new specification to approve.
  const spec = E.proposedSpec(draft.identity.fingerprint);
  assert.equal(spec.basedOn.amendmentSha, require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../research/protocol-2.draft.json'))).digest('hex'));
  assert.equal(E.approvalOf(spec, E.approvals()), null);
  // Protocol 1.0 is still the file that was frozen.
  assert.equal(E.protocolSha(), 'c5784579e0a5ddb432170a346220217d5164a1166bdd21b892755ea436b55efd');
});
