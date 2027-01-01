/* The development comparison: one written configuration, fifteen dates, two
   steps (counts first, scores second), and the same scorer as the reserved run.
   Added for the second independent review, 2026-12-30. Every panel here is
   made up. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../research/lib.js'), W = require('../research/walkforward.js'), C = require('../research/calendar.js'), E = require('../research/evaluate.js');
const D = require('../research/development.js'), F = require('../research/fixtures.js'), Run = require('../research/run.js');

let rehearsal;
const once = () => rehearsal || (rehearsal = D.rehearse(1));
function flat({start = '2025-12-05', end = '2026-10-04', kind = 'rehearsal', sites = 220, provenance = {}, source} = {}) {
  const days = []; for (let d = start; d <= end; d = C.add(d, 1)) days.push(d);
  return W.loadPanel({format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false, provenance: {identity: 'made-up', ...provenance}, days, ...(source ? {source: days.map(source)} : {}),
    // A day with no source carries no value: unknown, never zero.
    sites: Array.from({length: sites}, (_, i) => ({id: 'fake' + String(i).padStart(4, '0'), bytes: days.map((d, j) => source && !source(d) ? null : (((i + 1) * (j + 1)) % 150 + 1) * 1e8), arrived: days.map((_, j) => j + 2)}))});
}

test('there is one development configuration, and it is the written one', () => {
  const c = D.CONFIG;
  assert.deepEqual([c.dates.length, c.dates[0], c.dates[14], D.LAST_SCORED], [15, '2026-02-09', '2026-08-24', '2026-09-06']);
  c.dates.forEach((d, i) => { if (i) assert.equal(C.add(c.dates[i - 1], 14), d); });
  assert.deepEqual([c.candidate, c.baseline, c.comparison, c.cfg.buffer, c.cfg.boardsPerDecision, c.cfg.boardSize, c.cfg.budget, c.cfg.price], ['exact+topup', 'equal', 'robust+topup', 1, 10, 20, 100, 2]);
  assert.deepEqual([...c.cfg.policies], ['none', 'equal', 'exact+topup', 'robust+topup']);
  // The two September dates whose outcomes were already seen are on no list this file scores.
  for (const seen of C.MANIFEST.exposed) assert.ok(!c.dates.includes(seen));
  assert.ok(D.LAST_SCORED < C.MANIFEST.exposed[0]);
  // The first decision needs history from December 14, 2025, and the candidate is the reserved run's candidate.
  assert.equal(C.requiredFrom(c.dates[0], {buffer: 1}), '2025-12-14');
  assert.equal(c.candidate, E.PROPOSED.candidate);
  assert.equal(Object.isFrozen(c) && Object.isFrozen(c.cfg), true);
  // Day-21 figures: separate periods, and never the one that runs into days already seen.
  assert.deepEqual(D.cleanFollowUps(c.dates), ['2026-02-09', '2026-03-09', '2026-04-06', '2026-05-04', '2026-06-01', '2026-06-29', '2026-07-27']);
});

test('the rehearsal goes through both steps, and no scored board lies outside the fifteen dates', () => {
  const {planned, result: r} = once();
  // Step 1 held counts and fingerprints only: no plan, no score.
  assert.match(planned.note, /before any plan was made/i);
  assert.doesNotMatch(JSON.stringify(planned), /fake\d|servedBytes|pooled|"plans"/);
  assert.deepEqual([planned.totals.dates, planned.totals.boards, planned.totals.boardsExpected], [15, 150, 150]);
  // Step 2.
  assert.deepEqual([r.manifest.boards, r.manifest.expected, r.primary.state], [150, 150, 'complete']);
  assert.deepEqual(r.primary.byDate.map(d => d.date), [...D.CONFIG.dates]);
  for (const d of r.perDate) { assert.equal(d.state, 'scored'); assert.ok(D.CONFIG.dates.includes(d.scored[0]) && d.scored[1] <= D.LAST_SCORED); }
  for (const d of r.primary.byDate) assert.equal(d.boards, 10);
  // One arithmetic: the per-date bytes add to the total, the total is the summary's figure, and a date is ahead only on its own pooled bytes.
  const total = r.primary.byDate.reduce((a, d) => a + BigInt(d.bytes), 0n);
  assert.equal(String(total), r.primary.pooledBytes);
  assert.equal(r.summary.policies['exact+topup'].pooledVsEqualGb, Number(total) / 1e9);
  assert.equal(r.primary.datesAhead, r.primary.byDate.filter(d => BigInt(d.bytes) > 0n).length);
  assert.equal(r.summary.policies['exact+topup'].periodsAhead, r.primary.datesAhead);
  // Thin boards are kept and counted: every board is in exactly one row, and the rows add back to the total.
  assert.equal(L.sum(r.byUsableWeeks.map(k => k.boards)), 150);
  assert.equal(String(r.byUsableWeeks.reduce((a, k) => a + BigInt(k.bytes), 0n)), r.primary.pooledBytes);
  for (const k of r.byUsableWeeks) assert.equal(k.pairs, k.usableWeeks ** 2);
  assert.ok(Math.abs(L.sum(r.byUsableWeeks.map(k => k.shareOfDemand)) - 1) < 1e-9);
  // No decision moved when every later record was rewritten.
  assert.deepEqual([r.leakCheck.decisions, r.leakCheck.leaks.length], [15, 0]);
  // The report never uses the reserved run's two labels, and says what kind of numbers these are.
  const text = D.markdown(r);
  assert.match(text, /\*\*SIMULATED\.\*\*/);
  assert.doesNotMatch(text.replace(/The words "supported" and "not supported" belong to the five reserved dates only and are not used here\./, ''), /supported/);
  assert.doesNotMatch(text + D.planMarkdown(planned), /fake\d|h[0-9a-f]{12}\b/);
});

test('the scores are refused unless the plan file matches the panel, the code and the boards', () => {
  const {panel, planned} = once();
  const other = W.loadPanel({...F.makePanel(2, {sites: 900, weeks: 43, gapDay: -1, start: '2025-12-08'})});
  assert.throws(() => D.run(other, planned), /does not give the boards the plan file recorded/);
  assert.throws(() => D.run(panel, {...planned, config: {...planned.config, digest: 'x'}}), /different configuration or different code/);
  assert.throws(() => D.run(panel, null), /Write a new plan first/);
  // A different candidate or date list is a different configuration, so the old plan file does not open it.
  const changed = {...D.CONFIG, candidate: 'robust+topup'};
  assert.notEqual(D.digestOf(changed), D.digestOf(D.CONFIG));
  assert.throws(() => D.run(panel, planned, changed), /different configuration or different code/);
});

test('a development run stops before it starts on the wrong days, a short history or an unknown source', () => {
  assert.throws(() => D.plan(flat({end: '2026-10-05'})), /reaches the reserved days/);
  assert.throws(() => D.plan(flat({kind: 'something else'})), /unknown kind/);
  assert.throws(() => D.plan({kind: 'rehearsal', days: [], sites: []}), /not a loaded panel/);
  assert.throws(() => D.plan(flat({start: '2025-12-15'})), /2026-02-09 has 56 days of history before it and needs 57/);
  assert.throws(() => D.plan(flat({end: '2026-08-30'})), /14 scored days after 2026-08-24 are not all in the panel/);
  assert.throws(() => D.plan(flat({start: '2026-02-10'})), /2026-02-09 is not in the panel.*No other date is used/);
  assert.throws(() => D.plan(flat({source: d => d !== '2026-01-03'})), /2026-02-09 has 1 day\(s\) with no verified usage source/);
  // A day without a source that no lookback touches (the week after the last decision's history) does not stop it.
  assert.equal(D.plan(flat({source: d => d !== '2026-08-30'})).totals.dates, 15);
  // Real history: it must say which sample it is, and come from the pinned snapshots.
  assert.throws(() => D.plan(flat({kind: 'history', provenance: {identity: null}})), /does not say which private sampling identity/);
  assert.throws(() => D.plan(flat({kind: 'history'})), /not built from the snapshots pinned in this project/);
  const pins = E.pinnedSource(), real = flat({kind: 'history', provenance: {generation: pins.generation, snapshots: pins.snapshots, manifest_version: pins.manifest}});
  assert.equal(D.plan(real).totals.dates, 15);
  assert.throws(() => D.plan(real, {...D.CONFIG, dates: [...D.CONFIG.dates, '2026-09-07']}), /one written development configuration and no other/);
});

test('the older runner uses the same configuration on a real panel, and its switches are refused', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-dev-')), file = path.join(dir, 'panel.json'), pins = E.pinnedSource();
  const days = []; for (let d = '2025-12-05'; d <= '2026-10-04'; d = C.add(d, 1)) days.push(d);
  fs.writeFileSync(file, JSON.stringify({format: 'signal-panel-2', kind: 'history', availability: 'received', revisionsKept: false,
    provenance: {identity: 'made-up', generation: pins.generation, snapshots: pins.snapshots, manifest_version: pins.manifest}, days,
    sites: Array.from({length: 210}, (_, i) => ({id: 'fake' + String(i).padStart(4, '0'), bytes: days.map((_, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8), arrived: days.map((_, j) => j + 2)}))}));
  try {
    for (const bad of [{boards: 2}, {openFinal: true}, {buffer: 0}]) assert.throws(() => Run.build({parts: ['walkforward'], panel: file, ...bad}), /written development configuration/);
    const r = Run.build({parts: ['walkforward'], panel: file}).walkforward;
    assert.deepEqual([r.clock.buffer, r.protocol.policies.join(), r.runs[0].development.length], [1, 'none,equal,exact+topup,robust+topup', 15]);
    assert.deepEqual(r.runs[0].development.map(p => p.date), [...D.CONFIG.dates]);
    assert.equal(JSON.stringify(r).includes('2026-09-07'), false);        // the seen September dates appear nowhere, scored or not
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
