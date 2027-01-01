/* The daily-price diagnostic. Added 2026-12-30 (second review, part D).
   Every panel and every price here is made up, except the check that the
   public summary's price figures read the way the code says. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../research/lib.js'), C = require('../research/calendar.js'), D = require('../research/development.js'), P = require('../research/prices.js');

let rehearsal;
const once = () => rehearsal || (rehearsal = D.rehearse(1));
const flatPrices = (panel, price, holes = []) => new Map(panel.days.map(d => [d, holes.includes(d) ? null : price]));

test('with one price on every day the daily ledger is the app\'s own ledger', () => {
  const next = L.rng(7);
  for (let n = 0; n < 400; n++) {
    const bytes = Array.from({length: 14}, () => Math.floor(next() * 30e9)), hnt = Math.floor(next() * 12), price = [0.25, 1, 2][n % 3];
    const a = L.S.runSite(bytes, hnt * 1e8, 1.25, price, false), b = P.runSiteDaily(bytes, hnt, 1.25, Array(14).fill(price));
    assert.deepEqual([b.days, b.served, b.closed], [a.days, a.served, a.closed]);
    assert.ok(Math.abs(a.cash - b.cash) < 1e-9);
  }
  // A cheaper token on one day can close a site that a steady price keeps open.
  const quiet = Array(14).fill(0), steady = P.runSiteDaily(quiet, 9, 1.25, Array(14).fill(2)), dip = P.runSiteDaily(quiet, 9, 1.25, Array(14).fill(2).map((p, d) => d < 9 ? 0.2 : p));
  assert.deepEqual([steady.closed, dip.closed !== null], [null, true]);
});

test('at a steady $2 the diagnostic gives the development comparison\'s own bytes', () => {
  const {panel, result} = once(), r = P.diagnostic(panel, flatPrices(panel, 2));
  assert.deepEqual([r.total.dates, r.total.unavailable], [15, 0]);
  assert.equal(r.total.bytes, result.primary.pooledBytes);
  assert.deepEqual(r.dates.map(d => d.bytes), result.primary.byDate.map(d => d.bytes));
  assert.ok(r.dates.every(d => d.sameScheduled));
  // No site name and no per-site figure in what it returns.
  assert.doesNotMatch(JSON.stringify(r), /fake\d|"ids"|"plans"/);
});

test('a day without a price makes its window unavailable: nothing is filled in', () => {
  const {panel} = once(), r = P.diagnostic(panel, flatPrices(panel, 0.9, ['2026-03-29']));
  const gone = r.dates.filter(d => d.state === 'unavailable');
  assert.deepEqual(gone.map(d => d.date), ['2026-03-23']);                 // the only window that holds March 29
  assert.match(gone[0].why, /No recorded price for 2026-03-29\. No price is filled in\./);
  assert.equal('bytes' in gone[0], false);
  assert.deepEqual([r.total.dates, r.total.unavailable, r.prices.withoutPrice], [14, 1, ['2026-03-29']]);
  assert.match(P.markdown(r), /2026-03-23 .*unavailable: No recorded price for 2026-03-29/);
  // A missing price on a day no window scores (the buffer day before a decision) changes nothing.
  assert.equal(P.diagnostic(panel, flatPrices(panel, 0.9, ['2026-09-20'])).total.unavailable, 0);
});

test('the plans are the frozen ones: a different price path moves the outcome and never the plan', () => {
  const {panel, planned} = once();
  const cheap = P.diagnostic(panel, flatPrices(panel, 0.5)), dear = P.diagnostic(panel, flatPrices(panel, 2));
  assert.notEqual(cheap.total.bytes, dear.total.bytes);
  assert.equal(cheap.config.digest, planned.config.digest);               // same configuration, so the same decisions
  assert.equal(cheap.config.planningPrice, 2);
  assert.ok(cheap.total.equalGb < dear.total.equalGb);                    // less money reaches every site
});

test('the public summary\'s price figures read as dollars with 8 decimal places, and March 29 has none', () => {
  const prices = P.recorded(), known = [...prices.values()].filter(v => v !== null).sort((a, b) => a - b);
  assert.equal(P.RAW_PER_DOLLAR, 1e8);
  assert.equal(prices.get('2026-03-29'), null);
  assert.equal(prices.get('2025-12-05'), 1.959998);
  // The reviewer's own count from the same summary: 303 days, all below $2, 176 below $1, median $0.8883.
  assert.deepEqual([known.length, known.filter(v => v < 2).length, known.filter(v => v < 1).length], [303, 303, 176]);
  assert.deepEqual([known[0].toFixed(4), known[151].toFixed(4), known[302].toFixed(4)], ['0.1680', '0.8883', '1.9784']);
  // No reserved day has a figure here: the summary stops on the last development day.
  assert.ok([...prices.keys()].every(day => day < C.RESERVED.decisions[0]));
});
