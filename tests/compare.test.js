/* One manifest and one comparison path. Added 2026-12-31 for the master
   brief, gate 2. Before this, the fixed-price comparison (development.js) and
   the daily-price replay (prices.js) each built their own boards and grants,
   and the daily one accepted a scoring window that the ordinary scorer
   refuses: on a made-up panel with one usage day missing it reported
   +113.223 GB. Every panel and every price here is made up. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const L = require('../research/lib.js'), W = require('../research/walkforward.js'), D = require('../research/development.js'), F = require('../research/fixtures.js'), P = require('../research/prices.js');
const load = name => { try { return require(name); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return null; throw e; } };
const X = load('../research/compare.js');

const START = '2025-12-08', DATES = ['2026-02-09', '2026-03-23', '2026-08-24'];
const config = (dates = DATES) => ({...D.CONFIG, name: 'made-up', dates, cfg: {...D.CONFIG.cfg, boardsPerDecision: 3, calendar: dates}});
const panelOf = (seed = 1, more = {}) => { const raw = F.makePanel(seed, {sites: 600, weeks: 43, gapDay: -1, start: START, ...more}); raw.provenance = {...raw.provenance, identity: 'made-up-identity-' + seed}; return W.loadPanel(raw); };
const flat = (panel, price, holes = []) => new Map(panel.days.map(d => [d, holes.includes(d) ? null : price]));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'signal-compare-'));
let shared;
const once = () => shared || (shared = (() => { const panel = panelOf(), dir = tmp(); return {panel, dir, out: X.run(panel, {config: config(), prices: flat(panel, 2), dir})}; })());

test('the review\'s failure: a scoring window with a usage day missing is refused by both price paths', () => {
  const end = '2026-09-06', gapDay = (Date.parse(end) - Date.parse(START)) / 86400000, panel = panelOf(1, {gapDay, sites: 900});
  assert.equal(panel.source[gapDay], false);
  const one = config(['2026-08-24']), cut = W.decide(panel, panel.days.indexOf('2026-08-24'), one.cfg);
  assert.equal(W.score(panel, cut, one.cfg).state, 'unscoreable');                                     // the ordinary scorer always refused it
  assert.throws(() => P.diagnostic(panel, flat(panel, 2), one), /2026-09-06.*no verified usage source/s);   // the daily-price entry point now refuses too
  assert.ok(X, 'research/compare.js exists');
  assert.throws(() => X.run(panel, {config: one, prices: flat(panel, 2), dir: tmp()}), /2026-09-06.*no verified usage source/s);
});

test('both grant vectors are made once per board, and the fixed-price path gives the development comparison\'s own bytes', () => {
  const {panel, out} = once(), cfg = config().cfg;
  assert.equal(out.primary.block.state, 'complete');
  assert.deepEqual(out.primary.dates.map(d => [d.date, d.state, d.boards]), DATES.map(d => [d, 'scored', 3]));
  // The independent yardstick: the ordinary scorer, date by date.
  DATES.forEach((date, i) => {
    const decision = W.decide(panel, panel.days.indexOf(date), cfg), scored = W.score(panel, decision, cfg);
    const sum = name => scored.boards.reduce((a, b) => a + b.results[name].servedBytes, 0);
    assert.equal(out.primary.dates[i].bytes, String(BigInt(sum('exact+topup')) - BigInt(sum('equal'))));
    assert.equal(out.primary.dates[i].candidate.bytes, sum('exact+topup'));
    assert.ok(Math.abs(out.primary.dates[i].baseline.paidHnt - scored.boards.reduce((a, b) => a + b.results.equal.paid, 0)) < 1e-9);
  });
  assert.equal(out.frame.decisions, 3);                                  // one decision per date, shared by every price path
});

test('a price list with the same price every day is the fixed path, board for board', () => {
  const {out} = once();
  assert.equal(out.secondary.block.pooledBytes, out.primary.block.pooledBytes);
  assert.deepEqual(out.secondary.dates.map(d => [d.bytes, d.candidate.bytes, d.baseline.bytes, d.candidate.paidHnt]), out.primary.dates.map(d => [d.bytes, d.candidate.bytes, d.baseline.bytes, d.candidate.paidHnt]));
  assert.deepEqual(out.matched.dates, DATES);
});

test('a missing secondary price makes that comparison unavailable and never changes the primary population', () => {
  const {panel, out: full} = once(), dir = tmp(), out = X.run(panel, {config: config(), prices: flat(panel, 2, ['2026-03-29']), dir});
  assert.deepEqual(out.secondary.dates.map(d => d.state), ['scored', 'unavailable', 'scored']);
  assert.match(out.secondary.dates[1].why, /No recorded price for 2026-03-29/);
  assert.deepEqual(Object.keys(out.secondary.dates[1]).sort(), ['date', 'state', 'why', 'window']);     // no number at all for an unavailable date
  // The primary measure still covers all three dates, with the same bytes as before.
  assert.deepEqual([out.primary.block.pooledBytes, out.primary.dates.length], [full.primary.block.pooledBytes, 3]);
  // The matched set leaves the date out of BOTH columns.
  assert.deepEqual(out.matched.dates, ['2026-02-09', '2026-08-24']);
  assert.deepEqual(out.matched.leftOut, [{date: '2026-03-23', why: out.secondary.dates[1].why}]);
  const want = BigInt(full.primary.dates[0].bytes) + BigInt(full.primary.dates[2].bytes);
  assert.equal(out.matched.fixed.pooledBytes, String(want));
  assert.equal(out.matched.recorded.pooledBytes, String(want));
  assert.equal(out.matched.fixed.byDate.length, 2);
  // A price is never filled in: zero, a negative number and text are all "no price".
  for (const bad of [0, -1, '2', NaN]) { const m = flat(panel, 2); m.set('2026-03-29', bad); assert.equal(X.run(panel, {config: config(), prices: m, dir: tmp()}).secondary.dates[1].state, 'unavailable'); }
});

test('the commitment is written privately before any score, and both price paths are checked against it', () => {
  const panel = panelOf(), dir = tmp(), cfg = config(), frame = X.frame(panel, cfg);
  const c = X.commit(frame, panel, dir, cfg);
  assert.match(c.sha, /^[0-9a-f]{64}$/);
  assert.equal(fs.statSync(c.file).mode & 0o777, 0o600);
  const saved = JSON.parse(fs.readFileSync(c.file, 'utf8'));
  assert.deepEqual(Object.keys(saved.body).sort(), ['baseline', 'budget', 'candidate', 'code', 'config', 'dates', 'format', 'model', 'panel', 'settings', 'ties']);
  assert.equal(saved.body.dates[0].boards[0].sites.length, 20);                     // ordered membership
  assert.equal(L.sum(saved.body.dates[0].boards[0].grants.candidate), 100);          // both grant vectors
  assert.equal(saved.body.dates[0].asOf, '2026-02-07');                              // as-of inputs: history ends two days before the decision
  // Unchanged: both paths run.
  assert.equal(X.replay(panel, frame, c, {kind: 'fixed', price: 2}, cfg).block.state, 'complete');
  // A grant moved after the commitment (budget still 100): refused before a single site is replayed.
  const moved = JSON.parse(JSON.stringify(frame)); moved.dates[0].boards[0].grants.candidate[0] += 1; moved.dates[0].boards[0].grants.candidate[1] -= 1;
  for (const price of [{kind: 'fixed', price: 2}, {kind: 'daily', prices: flat(panel, 2)}]) assert.throws(() => X.replay(panel, moved, c, price, cfg), /not the boards and grants that were committed/);
  // A site swapped, a date dropped, a different panel identity: all refused.
  const swapped = JSON.parse(JSON.stringify(frame)); swapped.dates[1].boards[0].sites.reverse();
  assert.throws(() => X.replay(panel, swapped, c, {kind: 'fixed', price: 2}, cfg), /not the boards and grants that were committed/);
  assert.throws(() => X.replay(panelOf(2), frame, c, {kind: 'fixed', price: 2}, cfg), /not the panel the commitment was made from/);
  // The saved file edited or missing: refused.
  fs.chmodSync(c.file, 0o600); fs.writeFileSync(c.file, fs.readFileSync(c.file, 'utf8').replace('"budget":100', '"budget":101'));
  assert.throws(() => X.replay(panel, frame, c, {kind: 'fixed', price: 2}, cfg), /commitment file was changed/);
  fs.rmSync(c.file);
  assert.throws(() => X.replay(panel, frame, c, {kind: 'fixed', price: 2}, cfg), /commitment file is missing/);
  // A made-up commitment never lands in the project folder.
  assert.throws(() => X.commit(frame, panel, path.join(__dirname, '..', 'research'), cfg), /outside the project/);
});

test('a frame with a bad board is rejected by name, never scored around', () => {
  const panel = panelOf(), good = X.frame(panel, config()), copy = () => JSON.parse(JSON.stringify(good));
  const cases = [
    [f => { f.dates[0].boards[0].grants.candidate[0] = -1; f.dates[0].boards[0].grants.candidate[1] += 1; }, /whole HNT/],
    [f => { f.dates[0].boards[0].grants.baseline[0] += 0.5; f.dates[0].boards[0].grants.baseline[1] -= 0.5; }, /whole HNT/],
    [f => { f.dates[0].boards[0].grants.candidate[0] -= 1; }, /does not add up to the 100 HNT budget/],
    [f => { f.dates[0].boards[1].id = f.dates[0].boards[0].id; }, /appears twice/],
    [f => { f.dates[0].boards[0].sites.pop(); f.dates[0].boards[0].grants.candidate.pop(); f.dates[0].boards[0].grants.baseline.pop(); }, /does not have 20 different sites/],
    [f => { f.dates[0].boards[0].sites[1] = f.dates[0].boards[0].sites[0]; }, /does not have 20 different sites/],
    [f => { delete f.dates[0].boards[0].grants.candidate; }, /has no plan for/],
    [f => { f.dates[1].boards.pop(); }, /has 2 boards and needs 3/],
    [f => { f.dates.pop(); }, /dates are not the ones written down/],
  ];
  for (const [damage, why] of cases) { const f = copy(); damage(f); assert.throws(() => X.validate(f, config()), why); }
  assert.doesNotThrow(() => X.validate(copy(), config()));
  // A plan that failed to be made is a failed pair: the whole comparison is refused, the date is not dropped.
  assert.throws(() => X.frame(panel, {...config(), candidate: 'no-such-policy'}), /has no plan for no-such-policy/);
  // Dropping sites with a missing report would break equal budgets: refused.
  assert.throws(() => X.frame(panel, {...config(), cfg: {...config().cfg, missing: 'drop'}}), /equal budgets/);
});

test('what is reported for each arm, and nothing private in it', () => {
  const {panel, dir, out} = once(), arm = out.primary.arms.candidate, base = out.primary.arms.baseline;
  for (const a of [arm, base]) {
    assert.equal(a.scheduledHnt, 900);                                              // 9 boards x 100 HNT
    assert.ok(Math.abs(a.paidHnt + a.unpaidHnt - 900) < 1e-9);
    assert.ok(Math.abs(a.usdDisbursed - a.paidHnt * 2) < 1e-6);                     // at a fixed $2, dollars are HNT x 2
    assert.ok(a.gbOverNoGrants >= 0 && a.siteDaysOpen <= 9 * 20 * 14 && a.sitesOpenDay14 <= 180);
    assert.ok(Math.abs(a.gbOverNoGrantsPerPaidHnt - a.gbOverNoGrants / a.paidHnt) < 1e-9);
  }
  // No grants at all: GB per paid HNT has nothing to divide by, and says so instead of printing a number.
  assert.deepEqual([out.primary.arms.none.paidHnt, out.primary.arms.none.scheduledHnt, out.primary.arms.none.gbOverNoGrantsPerPaidHnt], [0, 0, null]);
  assert.equal(X.perPaid(10, 0), null);
  const text = JSON.stringify(out);
  for (const s of panel.sites.slice(0, 50)) assert.equal(text.includes(s.id), false);
  assert.equal(text.includes(dir), false);
  assert.equal(text.includes(os.homedir()), false);
  assert.match(out.commitment, /^[0-9a-f]{64}$/);
});
