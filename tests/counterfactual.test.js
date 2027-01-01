const {test} = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const {rounds} = require('../dist/rounds.json');

const sites = rounds[0].sites;
const leaders = S.pick(sites, 'volume');
const funded = ['draft', 'equal', 'weighted', 'capped'];
const named = (result, name) => result.rows.find(r => r.name === name);
const run = (rule, price, cut = false, board = sites, ids = leaders) =>
  S.simulate(board, rule, 1.25, price, cut, ids);

test('Open field reproduces the published policy table at $2 and $1', () => {
  const expected = {
    2: {draft: ['82.26', 5], equal: ['97.91', 8], weighted: ['90.98', 6], capped: ['92.56', 7]},
    1: {draft: ['82.26', 5], equal: ['72.66', 3], weighted: ['85.99', 5], capped: ['89.13', 6]},
  };
  for (const price of [2, 1]) for (const rule of funded) {
    const r = run(rule, price);
    assert.deepEqual([r.share.toFixed(2), r.live], expected[price][rule], rule + ' at $' + price);
  }
  // The rule that serves the most traffic changes with the price alone.
  const best = price => funded.reduce((a, b) => run(a, price).share >= run(b, price).share ? a : b);
  assert.equal(best(2), 'equal');
  assert.equal(best(1), 'capped');
});

test('changing the scenario never changes the recorded draft result', () => {
  const frozen = structuredClone(sites);
  const before = S.score(sites, leaders), rank = S.standing(sites, leaders).rank;
  assert.equal(before.share.toFixed(2), '76.51');
  assert.equal(rank, 2);
  for (const price of [0, 1, 2, 8]) for (const cost of [0.25, 1.25, 5]) for (const cut of [false, true])
    for (const rule of S.policies) S.compare(sites, rule, cost, price, cut, leaders);
  assert.deepEqual(sites, frozen);
  assert.deepEqual(S.score(sites, leaders), before);
  assert.equal(S.standing(sites, leaders).rank, rank);
});

test('the worked Nimbus example matches to display precision', () => {
  const five = named(run('draft', 2), 'Nimbus'), equal = named(run('equal', 2), 'Nimbus');
  assert.equal(five.hnt, 0);
  assert.equal((sites.find(s => s.name === 'Nimbus').bytes[0] / 1e9).toFixed(3), '4.679');
  // Day one: $5.00 - $1.25 + $0.47 of income leaves about $4.22.
  assert.equal(five.ledger[0].income.toFixed(2), '0.47');
  assert.equal(five.ledger[0].end.toFixed(2), '4.22');
  // Day five: $1.13 cannot cover $1.25, so the site closes after four days.
  assert.equal(five.ledger[4].ready.toFixed(2), '1.13');
  assert.equal(five.ledger[4].open, false);
  assert.deepEqual([five.days, five.closed, five.ledger.length], [4, 4, 5]);
  // Equal funding: 5 HNT over 14 days is about $0.71 a day at $2.
  assert.equal(equal.hnt, 5);
  assert.equal(equal.ledger[0].grant.toFixed(2), '0.71');
  assert.equal(equal.ledger[4].ready.toFixed(2), '4.70');
  assert.deepEqual([equal.days, equal.closed], [14, null]);
  // Quartz stays online with nothing, so its grant adds no service.
  assert.equal(named(run('none', 2), 'Quartz').days, 14);
  assert.equal(S.pivot(run('draft', 2), run('equal', 2)).name, 'Nimbus');
});

test('no grants is the same model as a token worth nothing', () => {
  for (const {sites: board} of rounds) for (const cut of [false, true]) {
    const picks = S.pick(board, 'volume');
    const none = run('none', 2, cut, board, picks);
    assert.equal(none.scheduled, 0);
    assert.equal(none.paid, 0);
    assert.ok(none.rows.every(r => r.hnt === 0));
    for (const rule of funded) {
      const worthless = run(rule, 0, cut, board, picks);
      assert.deepEqual([worthless.share, worthless.live, worthless.daily], [none.share, none.live, none.daily]);
      assert.deepEqual(worthless.rows.map(r => r.days), none.rows.map(r => r.days));
    }
  }
  assert.throws(() => run('fictional', 2));
});

test('scheduled grants split into paid and unpaid with nothing lost', () => {
  for (const {sites: board} of rounds) for (const price of [0.5, 1, 2]) for (const cut of [false, true]) {
    const picks = S.pick(board, 'growth');
    for (const rule of funded) {
      const r = run(rule, price, cut, board, picks);
      assert.equal(r.scheduled, 100);
      // Whole bones times whole days, so the identity is exact in integers.
      const bones = r.rows.map(row => Math.round(row.hnt * 1e8));
      assert.equal(S.sum(bones), 1e10);
      const paid = S.sum(r.rows.map((row, i) => bones[i] * row.paidDays));
      const unpaid = S.sum(r.rows.map((row, i) => bones[i] * (14 - row.paidDays)));
      assert.equal(paid + unpaid, 14e10);
      assert.ok(Math.abs(r.paid - paid / 14e8) < 1e-9);
      assert.ok(Math.abs(r.paid + r.unpaid - 100) < 1e-9);
      for (const row of r.rows) {
        // An installment is paid on each active morning until payouts stop.
        const stop = cut ? 7 : 14;
        assert.equal(row.paidDays, Math.min(row.closed === null ? 14 : row.closed + 1, stop));
        assert.equal(row.ledger.length, row.closed === null ? 14 : row.closed + 1);
        assert.equal(row.ledger.filter(l => l.open).length, row.days);
      }
      if (cut) assert.ok(r.unpaid >= 50 - 1e-9);
    }
  }
});

test('grants never reduce service, and the gap adds up site by site', () => {
  for (const {sites: board} of rounds) for (const price of [0.5, 1, 2, 8]) {
    const picks = S.pick(board, 'typical');
    for (const rule of funded) {
      const c = S.compare(board, rule, 1.25, price, false, picks);
      assert.ok(c.rows.every(r => r.extraDays >= 0 && r.extraGb >= 0));
      assert.equal(c.extraDays, S.sum(c.rows.map(r => r.extraDays)));
      assert.ok(Math.abs(c.extraGb - S.sum(c.rows.map(r => r.extraGb))) < 1e-6);
      assert.ok(Math.abs(c.extraShare - 100 * c.extraGb / c.funded.demand) < 1e-9);
      assert.equal(c.extraLive, c.funded.live - c.base.live);
      // Idle grants went to sites whose service did not change at all.
      assert.ok(c.idle >= 0 && c.idle <= c.funded.paid + 1e-9);
      // Demand is recorded history, so no rule can change it.
      assert.equal(c.funded.demand, c.base.demand);
    }
  }
  const mine = S.compare(sites, 'draft', 1.25, 2, false, leaders);
  assert.equal(mine.extraShare.toFixed(2), '29.13');
  assert.deepEqual([mine.extraDays, mine.extraLive, mine.idle], [30, 4, 20]);
});

test('the explaining site flips with the price, and identical runs have none', () => {
  assert.equal(S.pivot(run('draft', 1), run('equal', 1)).name, 'Lunar');
  assert.ok(S.pivot(run('draft', 1), run('equal', 1)).gap > 0);
  assert.ok(S.pivot(run('draft', 2), run('equal', 2)).gap < 0);
  assert.equal(S.pivot(run('draft', 0), run('equal', 0)), null);
});

test('the replay reads only the 14 visible days', () => {
  const visible = sites.map(s => ({...s, bytes: s.bytes.slice(0, 14)}));
  for (const rule of S.policies) {
    const a = S.compare(sites, rule, 1.25, 2, false, leaders);
    const b = S.compare(visible, rule, 1.25, 2, false, leaders);
    assert.deepEqual(a.rows, b.rows);
    assert.deepEqual([a.extraGb, a.extraDays, a.extraLive], [b.extraGb, b.extraDays, b.extraLive]);
  }
});
