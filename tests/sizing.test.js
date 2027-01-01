/* The price-sizing experiment (research/SIZING-DESIGN.md). Added 2026-12-31.
   Every panel and every price here is made up. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const L = require('../research/lib.js'), W = require('../research/walkforward.js'), D = require('../research/development.js'), F = require('../research/fixtures.js'), Z = require('../research/sizing.js'), X = require('../research/compare.js');

const DATES = ['2026-02-09', '2026-03-23', '2026-06-01', '2026-08-24'];
const config = () => ({...D.CONFIG, name: 'made-up', dates: DATES, cfg: {...D.CONFIG.cfg, boardsPerDecision: 3, calendar: DATES}});
const panelOf = (seed = 1) => { const raw = F.makePanel(seed, {sites: 600, weeks: 43, gapDay: -1, start: '2025-12-08'}); raw.provenance = {...raw.provenance, identity: 'made-up-' + seed}; return W.loadPanel(raw); };
const prices = (panel, at, holes = []) => new Map(panel.days.map((d, i) => [d, holes.includes(d) ? null : at(i)]));
let shared;
const once = () => shared || (shared = (() => { const panel = panelOf(), p = prices(panel, i => 0.4 + 0.001 * i, ['2026-03-29']); return {panel, p, r: Z.run(panel, p, {config: config()})}; })());

test('three arms on the same boards, and only the sizing price differs between the two plans', () => {
  const {panel, p} = once(), cfg = config(), f = Z.frame(panel, p, cfg);
  for (const d of f.dates) {
    const day = panel.days[d.t - 2];
    assert.deepEqual(d.planning.lastPrice, {day, price: p.get(day)});                 // one number: the price of day t-2, and nothing later
    assert.equal(day, d.asOf);
    for (const b of d.boards) {
      assert.deepEqual(Object.keys(b.grants).sort(), ['baseline', 'candidate', 'lastPrice']);
      for (const g of Object.values(b.grants)) assert.equal(L.sum(g), 100);
      assert.ok(b.grants.baseline.every(v => v === 5));
    }
  }
  // The last-price vector is exactly what the planner gives when its one price is changed and nothing else is.
  const d = f.dates[0], again = W.decide(panel, d.t, {...cfg.cfg, price: d.planning.lastPrice.price});
  assert.deepEqual(d.boards.map(b => b.grants.lastPrice), again.boards.map(b => b.plans['exact+topup']));
  assert.deepEqual(d.boards.map(b => b.sites), again.boards.map(b => b.ids));
  // A price from a scored day never reaches the planner: changing every price from day t on changes no grant.
  const later = new Map(p); for (const day of panel.days) if (day >= DATES[0]) later.set(day, later.get(day) === null ? null : 1.9);
  assert.deepEqual(Z.frame(panel, later, {...cfg, dates: [DATES[0]], cfg: {...cfg.cfg, calendar: [DATES[0]]}}).dates[0].boards.map(b => b.grants), d.boards.map(b => b.grants));
});

test('sized at $2 exactly, the last-price plan IS the $2 plan and the sizing effect is zero', () => {
  const panel = panelOf(), r = Z.run(panel, prices(panel, () => 2), {config: config()});
  assert.equal(r.matched.count, 4);
  assert.deepEqual([r.contrasts.sizing.pooledGb, r.contrasts.sizing.datesLevel], [0, 4]);
  assert.equal(r.contrasts.lastPriceVsEqual.pooledGb, r.contrasts.twoDollarVsEqual.pooledGb);
  assert.deepEqual(r.arms.lastPricePlan, r.arms.twoDollarPlan);
});

test('missing prices follow the written rule: no fill, no older price, one matched set', () => {
  const {r} = once();
  // March 29 has no price: the March 23 date cannot be valued for any arm.
  assert.deepEqual(r.matched.dates, ['2026-02-09', '2026-06-01', '2026-08-24']);
  assert.match(r.matched.leftOut[0].why, /No recorded price for 2026-03-29/);
  for (const c of Object.values(r.contrasts)) assert.deepEqual([c.dates, c.boards, c.byDate.length], [3, 9, 3]);
  // Day t-2 has no price: the last-price arm cannot be sized for that date, and the date leaves the matched set for every arm.
  const panel = panelOf(), p = prices(panel, i => 0.4 + 0.001 * i, ['2026-05-30']), out = Z.run(panel, p, {config: config()});
  assert.deepEqual(out.matched.dates, ['2026-02-09', '2026-03-23', '2026-08-24']);
  assert.match(out.matched.leftOut[0].why, /No recorded price for 2026-05-30, the last history day.*No older price is used/);
  assert.deepEqual(out.planningPrices.find(x => x.date === '2026-06-01'), {date: '2026-06-01', day: '2026-05-30', price: null});
  assert.equal(out.contrasts.twoDollarVsEqual.dates, 3);                              // the two existing arms lose the date too: one matched set
  // Every arm reports over the same boards.
  assert.deepEqual([out.arms.equal.scheduledHnt, out.arms.twoDollarPlan.scheduledHnt, out.arms.lastPricePlan.scheduledHnt], [900, 900, 900]);
});

test('the report: every arm\'s tradeoffs over one matched set, with the assumption at the top', () => {
  const {r} = once(), md = Z.markdown(r);
  assert.match(md.split('\n').slice(0, 6).join('\n'), /REVISED-HISTORY ASSUMPTION/);
  assert.match(md, /SIMULATED\. Invented traffic and invented prices/);
  assert.match(md, /\*\*3 of 4 dates\*\*/);
  for (const a of Object.values(r.arms)) {
    assert.ok(Math.abs(a.paidHnt + a.unpaidHnt - a.scheduledHnt) < 1e-9);
    assert.ok(a.usdDisbursed > 0 && a.usdDisbursed < a.paidHnt * 2);                  // every made-up price is below $2
    assert.ok(a.meanFundedSites > 0 && a.meanFundedSites <= 20 && a.meanLargestGrantHnt >= 5);
  }
  assert.ok(r.arms.lastPricePlan.meanFundedSites <= r.arms.twoDollarPlan.meanFundedSites);   // a cheaper token buys less, so the plan can keep fewer sites whole
  const c = r.contrasts.sizing;
  assert.equal(c.byUsableWeeks.reduce((a, k) => a + k.boards, 0), 9);
  assert.ok(Math.abs(c.byDate.reduce((a, d) => a + d.gb, 0) - c.pooledGb) < 1e-6);
  assert.ok(Math.abs((r.contrasts.lastPriceVsEqual.pooledGb - r.contrasts.twoDollarVsEqual.pooledGb) - c.pooledGb) < 1e-6);   // the three contrasts are one consistent set
  assert.equal(JSON.stringify(r).includes(os.homedir()), false);
  assert.equal(X.perPaid(3, 0), null);
});

test('real development records are refused without an explicit authorization for this experiment and this design', () => {
  // Until 2026-12-31 the project's own record was empty and this test said so. On that day Richard authorized
  // sizing-1 on development records and ONE entry was recorded. The record may hold that entry and no other,
  // and it stops counting the moment the design file changes by a byte.
  const own = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'research', 'experiments.json'), 'utf8')).authorized;
  assert.deepEqual(own.map(a => [a.experiment, a.design, a.actor, a.date]), [['sizing-1', 'a57548efdc4c39fa61a80a255d4764cb191c981062b1fdc367034ef677a79705', 'Richard', '2026-12-31']]);
  assert.match(own[0].scope, /reserved days are not covered/);
  assert.equal(Z.authorized(undefined, '0'.repeat(64)), null);                         // the same record does not cover a changed design
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-experiments-')), file = path.join(dir, 'experiments.json'), empty = path.join(dir, 'empty.json');
  const write = authorized => fs.writeFileSync(file, JSON.stringify({format: 'signal-experiments-1', authorized}));
  fs.writeFileSync(empty, JSON.stringify({format: 'signal-experiments-1', authorized: []}));
  assert.equal(Z.authorized(empty), null);
  const good = {experiment: 'sizing-1', design: Z.designSha(), actor: 'made-up tester', date: '2026-01-01'};
  write([good]); assert.deepEqual(Z.authorized(file), good);
  for (const bad of [{...good, experiment: 'sizing-2'}, {...good, design: '0'.repeat(64)}, {...good, actor: ''}, {...good, date: 'soon'}]) { write([bad]); assert.equal(Z.authorized(file), null); }
  fs.writeFileSync(file, '{"format":"something else"}'); assert.throws(() => Z.authorized(file), /cannot be read/);
  // A panel that says it is real history is stopped before anything is planned.
  const raw = F.makePanel(1, {sites: 600, weeks: 43, gapDay: -1, start: '2025-12-08'}); raw.kind = 'history';      // made-up values, labelled as real to test the refusal
  const fake = W.loadPanel(raw);
  assert.throws(() => Z.run(fake, new Map(), {config: config(), record: empty}), /not authorized on real development records/);
});

test('the dated sizing report was made by this design and this code, and its figures agree with each other and with the older report', () => {
  const root = path.join(__dirname, '..'), read = f => JSON.parse(fs.readFileSync(path.join(root, 'research', 'reports', f), 'utf8'));
  const r = read('2026-12-31-sizing-1.json'), sha = f => require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root, 'research', f))).digest('hex');
  assert.deepEqual([r.experiment, r.measured, r.design, r.experimentCode], ['sizing-1', true, Z.designSha(), sha('sizing.js')]);
  assert.equal(r.assumption, Z.ASSUMPTION);
  assert.deepEqual([r.matched.count, r.matched.of, r.matched.leftOut.map(x => x.date)], [14, 15, ['2026-03-23']]);
  assert.ok(r.matched.dates.every(d => d >= '2026-02-09' && d <= '2026-08-24'));                      // development dates only
  assert.ok(r.planningPrices.every(p => p.day < '2026-10-05' && (p.price === null || (p.price > 0 && p.price < 2))));
  const c = r.contrasts;
  assert.ok(Math.abs(c.lastPriceVsEqual.pooledGb - c.twoDollarVsEqual.pooledGb - c.sizing.pooledGb) < 1e-6);
  for (const k of Object.values(c)) assert.ok(Math.abs(k.byDate.reduce((a, d) => a + d.gb, 0) - k.pooledGb) < 1e-6);
  // The $2 plan against equal shares is the SAME comparison the December 30 recorded-price report made. It must be the same number.
  const older = read('2026-12-30-development-prices.json').total;
  assert.ok(Math.abs(c.twoDollarVsEqual.pooledGb - Number(BigInt(older.bytes)) / 1e9) < 1e-6);
  assert.ok(Math.abs(r.arms.equal.servedGb - older.equalGb) < 1e-6 && Math.abs(r.arms.twoDollarPlan.servedGb - older.candidateGb) < 1e-6);
  for (const a of Object.values(r.arms)) assert.ok(Math.abs(a.paidHnt + a.unpaidHnt - 14000) < 1e-6 && a.usdDisbursed < a.paidHnt * 2);
  assert.equal(JSON.stringify(r).includes(os.homedir()), false);
});

test('the runner refuses a panel that reaches the reserved days, before anything is planned', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-sizing-run-')), file = path.join(dir, 'panel.json');
  fs.writeFileSync(file, JSON.stringify(F.makePanel(1, {sites: 60, weeks: 45, gapDay: -1, start: '2025-12-08'})));   // made-up values whose last day is after October 5, 2026
  const out = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'research', 'sizing-run.js'), '--panel', file, '--out', dir, '--commitments', dir], {encoding: 'utf8'});
  assert.equal(out.status, 1);
  assert.match(out.stderr, /reaches the reserved days/);
  assert.deepEqual(fs.readdirSync(dir), ['panel.json']);
});
