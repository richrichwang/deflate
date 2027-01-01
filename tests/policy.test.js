const {test} = require('node:test');
const assert = require('node:assert/strict');
const policy = require('../dist/policy.js');
const S = require('../dist/engine.js');
const {rounds} = require('../dist/rounds.json');

const sites = rounds[0].sites;
const rules = ['equal', 'weighted', 'capped'];

test('price curves agree with the existing simulator at every slider stop', () => {
  for (const board of rounds) for (const cut of [false, true]) {
    const {points, current} = policy.frontier(board.sites, 1.25, 2, cut);
    assert.equal(points.length, 33);
    assert.equal(current, points[8]);
    points.forEach((p, i) => {
      assert.equal(p.price, i / 4);
      for (const rule of rules) {
        const {live, share} = S.simulate(board.sites, rule, 1.25, p.price, cut);
        assert.deepEqual(p[rule], {live, share});
        if (i) {
          assert.ok(live >= points[i-1][rule].live);
          assert.ok(share + 1e-8 >= points[i-1][rule].share);
        }
      }
    });
    assert.deepEqual(points[0].equal, points[0].weighted);
    assert.deepEqual(points[0].equal, points[0].capped);
  }
});

test('no hidden days or site metadata needed for a curve or its rendered takeaway', () => {
  const onlyHistory = sites.map(s => ({bytes: s.bytes.slice(0, 14)}));
  assert.deepEqual(policy.frontier(onlyHistory, 2, 0, false), policy.frontier(sites, 2, 0, false));
  const guarded = onlyHistory.map(s => {
    Object.defineProperty(s.bytes, 14, {get() { throw Error('week-three leakage'); }});
    return s;
  });
  const curve = policy.render(guarded, 3, 8, true, 'weighted');
  assert.equal(curve, policy.render(sites, 3, 8, true, 'weighted'));
  assert.doesNotMatch(curve, /undefined|NaN|Infinity/);
  assert.match(curve, /Traffic served at \$8.00 per HNT/);
});

test('the reported 90% threshold is the first sampled price meeting the target', () => {
  const {points} = policy.frontier(sites, 1.25, 2, false);
  assert.ok(points[5].capped.share < 90 && points[6].capped.share >= 90);
  assert.match(policy.render(sites, 1.25, 2, false, 'capped'), /\$1\.50<\/b> per HNT/);
  assert.match(policy.render(sites, 5, 8, true, 'equal'), /Even at/);
});

test('an off-grid price is exact, while mistyped inputs or missing reports fail visibly', () => {
  const {current, points} = policy.frontier(sites, 1.25, 1.33, false);
  assert.equal(current.price, 1.33);
  assert.equal(points.length, 34);
  assert.equal(current.equal.live, S.simulate(sites, 'equal', 1.25, 1.33, false).live);
  for (const p of [NaN, -1, 8.01]) assert.throws(() => policy.frontier(sites, 1, p, false));
  assert.throws(() => policy.frontier(sites.slice(1), 1, 2, true));
  const missing = structuredClone(sites);
  missing[2].bytes[13] = null;
  assert.throws(() => policy.frontier(missing, 1, 2, false));
  assert.throws(() => policy.render(sites, 1, 2, false, 'fictional'));
});

test('lineup rule pays only the five picks and never uses future outcomes',()=>{
  for(const {sites} of rounds) {
    const picked=S.pick(sites,'growth');
    const subset=sites.map(({id,bytes})=>({id,bytes:bytes.slice(0,14)}));
    const grant=S.simulate(subset,'draft',1.25,2,false,picked);
    assert.equal(grant.top,100);
    for(const row of grant.rows)assert.equal(row.hnt,picked.includes(row.id)?20:0);
    const frontier=policy.frontier(sites,1.25,2,false,picked);
    assert.deepEqual(frontier,policy.frontier(subset,1.25,2,false,picked));
    assert.equal(frontier.current.draft.share,grant.share);
    assert.equal(frontier.current.draft.live,grant.live);
    assert.deepEqual(frontier.points[0].draft,frontier.points[0].equal);
    assert.throws(()=>S.simulate(sites,'draft',1.25,2,false,Array(5).fill(picked[0])));
    assert.throws(()=>S.simulate(sites,'draft',1.25,2,false,[...picked.slice(1),'wrong']));
    assert.throws(()=>S.simulate(sites,'draft',1.25,2,false));
  }
});
