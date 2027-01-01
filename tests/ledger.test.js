/* One cash ledger. Added 2026-12-31 for the master brief, gate 1.
   Before this, the fixed-price ledger lived in dist/engine.js, the
   daily-price ledger was a second copy in research/prices.js, and the days
   after funding were a third in research/lib.js. They now share one daily
   step, S.step. Every site history here is made up. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../dist/engine.js'), L = require('../research/lib.js'), P = require('../research/prices.js');

const GB = 1e9, flat = (gb, n = 14) => Array(n).fill(gb * GB);

test('one day: the instalment arrives, cash is checked, the cost is paid, then the fee is earned', () => {
  // $5 in hand, $1 arrives, the day costs $1.25, 2 GB earns $0.20.
  assert.deepEqual(S.step(5, 1, 1.25, 2 * GB), {open: true, start: 5, grant: 1, ready: 6, cost: 1.25, income: 0.2, end: 4.95});
  // Not enough after the instalment: the site closes. The instalment still arrived, nothing is charged and nothing is earned.
  assert.deepEqual(S.step(0.2, 1, 1.25, 50 * GB), {open: false, start: 0.2, grant: 1, ready: 1.2, cost: 0, income: 0, end: 1.2});
  // Exactly enough is enough, and a shortfall far below a cent does not close a site.
  assert.equal(S.step(0.25, 1, 1.25, 0).open, true);
  assert.equal(S.step(0.25 - 1e-12, 1, 1.25, 0).open, true);
  assert.equal(S.step(0.25 - 1e-6, 1, 1.25, 0).open, false);
});

test('a list of daily prices with the same price every day is the fixed-price ledger, to the last digit', () => {
  const next = L.rng('ledger');
  for (let n = 0; n < 500; n++) {
    const bytes = Array.from({length: 14}, () => Math.floor(next() * 30 * GB)), bones = Math.floor(next() * 16) * 1e8, price = [0.17, 0.89, 1, 2][n % 4], cut = n % 7 === 0;
    assert.deepEqual(S.runSite(bytes, bones, 1.25, Array(14).fill(price), cut), S.runSite(bytes, bones, 1.25, price, cut));
  }
});

test('the price of each morning values that morning\'s instalment and no other', () => {
  const quiet = flat(0), grant = 14 * 1e8;                       // one HNT a morning, no traffic, so cash only moves by price minus cost
  const steady = S.runSite(quiet, grant, 1.25, 2, false);
  assert.deepEqual([steady.closed, steady.days, steady.cash], [null, 14, 5 + 14 * (2 - 1.25)]);
  // A drop: from day 4 the token is worth $0.20. $5 + 4 x $0.75 = $8 in hand, then it loses $1.05 a day and closes on the morning it cannot pay.
  const drop = S.runSite(quiet, grant, 1.25, quiet.map((_, d) => d < 4 ? 2 : 0.2), false);
  assert.deepEqual([drop.closed, drop.days, drop.paidDays], [11, 11, 12]);
  assert.deepEqual(drop.ledger.map(l => l.price), quiet.slice(0, 12).map((_, d) => d < 4 ? 2 : 0.2));
  // A spike after the site has closed changes nothing: payments stopped on the closing morning.
  const spike = S.runSite(quiet, grant, 1.25, quiet.map((_, d) => d < 4 ? 2 : d < 12 ? 0.2 : 50), false);
  assert.deepEqual([spike.closed, spike.paidDays, spike.cash], [drop.closed, drop.paidDays, drop.cash]);
  // The failing morning's instalment counts as paid; later ones do not.
  assert.equal(drop.paidBones, grant / 14 * 12);
  assert.equal(drop.ledger[drop.ledger.length - 1].open, false);
  assert.equal(drop.ledger.length, 12);
});

test('a price list that is short, missing a day or not a number is refused, never filled in', () => {
  for (const bad of [Array(13).fill(2), [...Array(13).fill(2), null], [...Array(13).fill(2), NaN], [...Array(13).fill(2), -1], [...Array(13).fill(2), '2']])
    assert.throws(() => S.runSite(flat(1), 5e8, 1.25, bad, false), /One price for each of the 14 days/);
  assert.throws(() => S.runSite(flat(1), 5e8, 1.25, undefined, false), /One price for each of the 14 days|price/i);
});

test('the reserve, the closing morning and late traffic behave as the written rule says', () => {
  // No grant and no traffic: $5 covers four mornings at $1.25 and the site closes on the fifth.
  const none = S.runSite(flat(0), 0, 1.25, 2, false);
  assert.deepEqual([none.closed, none.days, none.served, none.cash, none.paidDays], [4, 4, 0, 0, 5]);
  // Traffic that would have paid for everything arrives the day after closure. It is never served.
  const late = flat(0); late[5] = 500 * GB;
  assert.deepEqual([S.runSite(late, 0, 1.25, 2, false).closed, S.runSite(late, 0, 1.25, 2, false).served], [4, 0]);
  // One day earlier it keeps the site open to the end.
  const intime = flat(0); intime[3] = 500 * GB;
  assert.equal(S.runSite(intime, 0, 1.25, 2, false).closed, null);
  // Bytes stay whole numbers: what is served is a sum of the day's own integers.
  const odd = Array.from({length: 14}, (_, d) => 1234567891 + d), r = S.runSite(odd, 14e8, 1.25, 2, false);
  assert.equal(r.served, odd.reduce((a, b) => a + b, 0));
  assert.equal(Number.isSafeInteger(r.served), true);
});

test('day 15 and after use the same step: the week after funding is one ledger continued', () => {
  const next = L.rng('carry');
  for (let n = 0; n < 200; n++) {
    const bytes = Array.from({length: 21}, () => Math.floor(next() * 20 * GB)), bones = Math.floor(next() * 12) * 1e8;
    const first = S.runSite(bytes, bones, 1.25, 2, false), tail = L.carryOn({cash: first.cash, closed: first.closed, offset: 14}, bytes.slice(14), 1.25, 0);
    // By hand, with the engine's own step.
    let cash = first.cash, closed = first.closed, served = 0;
    for (let d = 14; d < 21 && closed === null; d++) { const s = S.step(cash, 0, 1.25, bytes[d]); cash = s.end; if (!s.open) closed = d; else served += bytes[d]; }
    assert.deepEqual([tail.cash, tail.closed, tail.served], [cash, closed, served]);
  }
});

test('the daily-price diagnostic has no ledger of its own', () => {
  const src = require('node:fs').readFileSync(require.resolve('../research/prices.js'), 'utf8');
  assert.doesNotMatch(src, /ready \+ 1e-10|M\.fee \*|cash = ready/);          // the transition is written once, in dist/engine.js
  const bytes = flat(3), prices = flat(0).map((_, d) => 0.3 + d * 0.05);
  const a = P.runSiteDaily(bytes, 6, 1.25, prices), b = S.runSite(bytes, 6e8, 1.25, prices, false);
  assert.deepEqual([a.days, a.served, a.closed, a.cash], [b.days, b.served, b.closed, b.cash]);
  assert.match(require('node:fs').readFileSync(require.resolve('../research/lib.js'), 'utf8'), /S\.step\(/);
});
