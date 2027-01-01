/* The Funding lab: four plans on one board, replayed through the one ledger.

   Everything the lab shows is worked out by the plain functions in
   dist/policy.js (exported as `lab`). These tests hold them to the engine:
   every figure must equal what Signal.runSite says for the same site, grant
   and price. The made-up boards below are invented for the tests. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../dist/engine.js');
const F = require('../dist/funding.js');
const P = require('../dist/planner.js');
const Lab = require('../dist/policy.js').lab;
const data = require('../dist/rounds.json');
const evidence = require('../dist/evidence.json');

const DIST = path.join(__dirname, '..', 'dist');
const REC = Lab.recorded(evidence, data.dates);
const SETTINGS = ['usd2', 'usd1', 'recorded'];
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, what + ': ' + a + ' against ' + b);
const cut = sites => sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(0, 14)}));
// A hand-made plan for a board: 37 HNT over six sites, the rest left unspent.
const hand = board => Object.fromEntries([[0, 9], [3, 1], [7, 12], [11, 4], [15, 8], [19, 3]].map(([i, g]) => [board.sites[i].id, g]));
const state = (board, extra = {}) => ({...Lab.fresh(), grants: hand(board), ...extra});
const run = (board, st, more = {}) => Lab.compare({sites: board.sites, dates: data.dates, state: st, recorded: REC, ...more});

test('recorded prices: one real price for each of the board\'s own 14 dates, or none at all', () => {
  assert.equal(REC.ok, true);
  assert.equal(REC.prices.length, 14);
  const rows = new Map(evidence.network.rows.map(r => [r[0], r[4]]));
  data.dates.slice(0, 14).forEach((d, i) => assert.equal(REC.prices[i], rows.get(d), d));
  // The file is missing, or is not the file.
  for (const bad of [null, undefined, 7, 'x', {}, {network: {}}, {network: {columns: ['day'], rows: []}}]) {
    const r = Lab.recorded(bad, data.dates);
    assert.equal(r.ok, false);
    assert.equal(r.prices, undefined, 'no price is ever filled in');
    assert.match(r.reason, /\S/);
  }
  // One day with no price switches the whole option off, and the day is named.
  const holed = structuredClone(evidence);
  holed.network.rows.find(r => r[0] === data.dates[5])[4] = null;
  const gap = Lab.recorded(holed, data.dates);
  assert.equal(gap.ok, false);
  assert.equal(gap.prices, undefined);
  assert.match(gap.reason, /Sep 12/);
  assert.match(gap.reason, /1 of the 14 days/);
  assert.match(gap.reason, /No price is filled in/);
  // A day that is not in the file at all, a zero and a negative price are all "no price".
  for (const spoil of [e => { e.network.rows = e.network.rows.filter(r => r[0] !== data.dates[0]); }, e => { e.network.rows.find(r => r[0] === data.dates[13])[4] = 0; },
    e => { e.network.rows.find(r => r[0] === data.dates[13])[4] = -1; }, e => { e.network.rows.find(r => r[0] === data.dates[2])[4] = '0.5'; }]) {
    const e = structuredClone(evidence);
    spoil(e);
    assert.equal(Lab.recorded(e, data.dates).ok, false);
  }
  assert.equal(Lab.recorded(evidence, data.dates.slice(0, 9)).ok, false, 'fewer than 14 dates');
  // Asking for recorded prices without them gives a reason, never a number.
  const none = Lab.priceFor('recorded', gap);
  assert.equal(none.ok, false);
  assert.equal(none.price, undefined);
  assert.deepEqual(Lab.priceFor('usd2', gap).price, 2);
  assert.deepEqual(Lab.priceFor('usd1', null).price, 1);
  assert.deepEqual(Lab.priceFor('recorded', REC).price, REC.prices);
  assert.equal(Lab.priceFor('usd3', REC).ok, false);
});

test('four plans, three price settings: every figure equals Signal.runSite for the same site, grant and price', () => {
  for (const board of data.rounds) for (const setting of SETTINGS) {
    const price = Lab.priceFor(setting, REC).price, c = run(board, state(board, {price: setting, ref: setting}));
    assert.equal(c.ok, true, board.name + ' ' + setting);
    assert.deepEqual(c.plans.map(p => p.key), ['equal', 'mine', 'forecast', 'reference']);
    const none = board.sites.map(s => S.runSite(s.bytes, 0, Lab.COST, price, false));
    for (const p of c.plans) {
      assert.equal(p.ok, true, p.key);
      assert.equal(p.grants.length, 20);
      const direct = board.sites.map((s, i) => S.runSite(s.bytes, p.grants[i] * 1e8, Lab.COST, price, false));
      const m = p.m, label = board.name + ' ' + setting + ' ' + p.key;
      assert.equal(m.servedBytes, S.sum(direct.map(r => r.served)), label + ' served');
      assert.equal(m.extraBytes, m.servedBytes - S.sum(none.map(r => r.served)), label + ' incremental');
      assert.equal(m.baseBytes, S.sum(none.map(r => r.served)));
      assert.equal(m.demandBytes, S.sum(board.sites.map(s => S.sum(s.bytes.slice(0, 14)))));
      assert.equal(m.siteDays, S.sum(direct.map(r => r.days)), label + ' site-days');
      assert.equal(m.live, direct.filter(r => r.closed === null).length);
      assert.equal(m.scheduledHnt, S.sum(p.grants));
      near(m.paidHnt, S.sum(direct.map(r => r.paidBones)) / 1e8, label + ' paid');
      // Dollars: each paid instalment at that morning's price, read from the ledger rows.
      const fromLedger = S.sum(direct.map(r => S.sum(r.ledger.map(l => l.grant))));
      near(m.disbursedUsd, fromLedger, label + ' dollars');
      const byHand = S.sum(direct.map((r, i) => S.sum(r.ledger.map(l => p.grants[i] * (Array.isArray(price) ? price[l.day] : price) / 14))));
      near(m.disbursedUsd, byHand, label + ' dollars by hand');
      if (!Array.isArray(price)) near(m.disbursedUsd, m.paidHnt * price, label + ' fixed price');
      // The two budget identities.
      assert.equal(m.scheduledHnt + m.unspentHnt, Lab.BUDGET);
      near(m.paidHnt + m.unpaidHnt, m.scheduledHnt, label + ' paid plus unpaid');
      assert.ok(m.unspentHnt >= 0 && m.unpaidHnt >= 0 && m.paidHnt >= 0);
      // The ledger a person can open is the engine's own rows.
      m.rows.forEach((row, i) => assert.deepEqual(row.ledger, direct[i].ledger, label + ' ledger ' + i));
      if (m.paidHnt > 0) near(m.perPaidHnt, m.extraBytes / m.paidHnt, label + ' per paid HNT');
    }
    assert.deepEqual(c.plans[0].grants, Array(20).fill(5), 'equal shares is 5 each');
    assert.deepEqual(c.plans[1].grants, board.sites.map(s => hand(board)[s.id] || 0));
    // The reference is the exact optimum for the price it was sized at.
    const best = P.solve(Lab.payoffs(cut(board.sites), Lab.COST, price), 100).plan(0);
    assert.deepEqual(c.plans[3].grants, best.grants);
    assert.equal(c.plans[3].m.servedBytes, best.bytes);
    assert.ok(c.plans.every(p => p.m.servedBytes <= c.plans[3].m.servedBytes), 'nothing beats the reference at its own price');
    assert.equal(c.plans[3].role, 'reference');
    assert.equal(c.plans[3].stale, false);
    assert.match(c.plans[3].uses, /No decision could have used/);
  }
});

test('with one fixed price the lab\'s payoff table is the planner\'s own', () => {
  for (const board of data.rounds.slice(0, 2)) for (const price of [1, 2])
    assert.deepEqual(Lab.payoffs(cut(board.sites), 1.25, price), P.payoffs(P.visible(board.sites), {cost: 1.25, price, cut: false}));
});

test('the historical-forecast plan uses days 1 to 7 and the $2 planning price, and says so', () => {
  for (const board of data.rounds) {
    const c = run(board, state(board, {price: 'recorded', ref: 'recorded'})), f = c.plans[2];
    assert.match(f.uses, /days 1 to 7/);
    assert.match(f.uses, /\$2\.00/);
    assert.match(f.uses, /Sep 7–13/);
    // Days 8 to 14 can be anything: the plan does not move.
    const other = board.sites.map(s => ({...s, bytes: s.bytes.map((v, d) => d >= 7 && d < 14 ? (v * 7 + 13) % 1e9 : v)}));
    assert.deepEqual(Lab.forecastPlan(other), f.grants, board.name);
    // And it cannot even read them.
    const guarded = board.sites.map(s => {
      const bytes = s.bytes.slice(0, 7);
      for (let d = 7; d < 21; d++) Object.defineProperty(bytes, d, {get() { throw Error('read day ' + (d + 1)); }, enumerable: true, configurable: true});
      return {id: s.id, name: s.name, bytes};
    });
    assert.deepEqual(Lab.forecastPlan(guarded), f.grants);
    // It is the exact optimum of its own forecast: week one, twice, at $2.
    const twice = board.sites.map(s => ({id: s.id, name: s.name, bytes: [...s.bytes.slice(0, 7), ...s.bytes.slice(0, 7)]}));
    assert.deepEqual(f.grants, P.solve(P.payoffs(P.visible(twice), {cost: 1.25, price: 2, cut: false}), 100).plan(0).grants);
    assert.equal(f.expectedBytes, S.sum(twice.map(s => S.sum(s.bytes))));
    // The price setting never reaches it.
    for (const setting of SETTINGS) assert.deepEqual(run(board, state(board, {price: setting})).plans[2].grants, f.grants);
  }
});

test('changing the replay price never changes a grant vector', () => {
  for (const board of data.rounds) for (const ref of SETTINGS) {
    const start = state(board, {ref});
    const vectors = SETTINGS.map(setting => {
      const next = Lab.setPrice(start, setting);
      assert.equal(next.price, setting);
      assert.deepEqual(next.grants, start.grants, 'the plan in memory');
      assert.equal(next.ref, ref, 'the reference keeps the price it was sized at');
      assert.deepEqual(next.undo, start.undo, 'a price change is not a plan change');
      return run(board, next).plans.map(p => p.grants);
    });
    assert.deepEqual(vectors[1], vectors[0], board.name + ' $1 against $2');
    assert.deepEqual(vectors[2], vectors[0], board.name + ' recorded against $2');
    // What does change is the valuation.
    const usd = SETTINGS.map(setting => run(board, Lab.setPrice(start, setting)).plans[0].m.disbursedUsd);
    assert.ok(usd[0] > usd[1] && usd[1] > usd[2], 'equal shares is worth less at lower prices: ' + usd);
    // A reference sized at another price is marked, and only a deliberate step moves it.
    const moved = run(board, Lab.setPrice(start, SETTINGS[(SETTINGS.indexOf(ref) + 1) % 3]));
    assert.equal(moved.plans[3].stale, true);
    assert.match(moved.plans[3].uses, ref === 'usd2' ? /\$2\.00 token/ : ref === 'usd1' ? /\$1\.00 token/ : /recorded daily/);
  }
  assert.equal(Lab.FROZEN, 'Same grants. Only what each morning’s payment was worth has changed.');
  assert.equal(Lab.setPrice(Lab.fresh(), 'usd9').price, 'usd2', 'an unknown setting changes nothing');
});

test('re-planning names its inputs and changes grants only when it is applied', () => {
  for (const board of data.rounds.slice(0, 3)) for (const setting of SETTINGS) {
    const st = state(board, {price: setting}), before = structuredClone(st), vis = Lab.seen(board.sites);
    const r = Lab.replan({sites: board.sites, state: st, recorded: REC});
    assert.equal(r.ok, true);
    assert.deepEqual(st, before, 'working out a plan changes nothing');
    assert.match(r.label, /^Re-plan using days 1 to 14 of traffic at /);
    assert.equal(r.label, {usd2: 'Re-plan using days 1 to 14 of traffic at a $2.00 token', usd1: 'Re-plan using days 1 to 14 of traffic at a $1.00 token',
      recorded: 'Re-plan using days 1 to 14 of traffic at the recorded daily token prices'}[setting]);
    assert.equal(r.label, Lab.replanLabel(Lab.priceFor(setting, REC)));
    // With no limits it is the hindsight optimum for the replay price.
    const best = P.solve(Lab.payoffs(cut(board.sites), 1.25, Lab.priceFor(setting, REC).price), 100).plan(0);
    assert.deepEqual(r.grants, best.grants);
    const after = Lab.applyPlan(st, vis, r.grants, r.label);
    assert.deepEqual(Lab.vector(after, vis), r.grants);
    assert.equal(after.price, st.price);
    assert.equal(after.undo.length, 1);
    assert.equal(after.basis.text, r.label);
    const back = Lab.undo(after);
    assert.deepEqual(back.state.grants, before.grants, 'undo brings the hand-made plan back');
    assert.equal(back.label, r.label);
    assert.equal(Lab.undo(Lab.fresh()), null);
  }
  // Re-working the reference is its own step and does not touch the plan.
  const board = data.rounds[1], st = state(board, {price: 'usd1', ref: 'usd2'}), next = Lab.rework(st);
  assert.equal(next.ref, 'usd1');
  assert.deepEqual(next.grants, st.grants);
  assert.equal(Lab.undo(next).state.ref, 'usd2');
});

test('re-plan limits: a cap, held sites and "place all 100" are honoured exactly', () => {
  const board = data.rounds[2], vis = Lab.seen(board.sites), ids = board.sites.map(s => s.id);
  const go = extra => Lab.replan({sites: board.sites, state: state(board, extra), recorded: REC});
  const free = go({});
  // A cap.
  const capped = go({cap: 3});
  assert.equal(capped.ok, true);
  assert.ok(capped.grants.every(g => g <= 3));
  assert.ok(capped.bytes <= free.bytes);
  // Held sites keep their grant, whatever the plan would rather do.
  const held = go({held: [ids[0], ids[7]]});
  assert.equal(held.grants[0], 9);
  assert.equal(held.grants[7], 12);
  // Place all 100: nothing is left over, and no traffic is given up to do it.
  const all = go({all: true});
  assert.equal(S.sum(all.grants), 100);
  assert.equal(all.bytes, free.bytes);
  assert.ok(all.grants.every((g, i) => g >= free.grants[i]));
  const both = go({all: true, cap: 7, held: [ids[3]]});
  assert.equal(S.sum(both.grants), 100);
  assert.equal(both.grants[3], 1, 'the held site keeps its 1 HNT');
  assert.ok(both.grants.every(g => g <= 7));
  // Every result is what the engine says for those grants.
  for (const r of [free, capped, held, all, both])
    assert.equal(r.bytes, S.sum(board.sites.map((s, i) => S.runSite(s.bytes, r.grants[i] * 1e8, 1.25, 2, false).served)));
  // The capped plan is the best plan under the cap: check against every plan on a made-up three-site board.
  const tiny = [[9e9, 2e9, 0, 0, 3e9, 1e9, 0], [1e9, 1e9, 1e9, 30e9, 0, 0, 0], [0, 0, 0, 0, 0, 0, 80e9]].map((week, i) =>
    ({id: 't' + i, name: 'Invented ' + i, bytes: [...week, ...week]}));
  for (const cap of [0, 2, 6, 40]) {
    const r = Lab.replan({sites: tiny, state: {...Lab.fresh(), cap}, recorded: REC});
    let best = -1;
    for (let a = 0; a <= cap; a++) for (let b = 0; b <= cap; b++) for (let c = 0; c <= cap && a + b + c <= 100; c++) {
      if (a + b + c > 100) continue;
      const bytes = S.sum([a, b, c].map((g, i) => S.runSite(tiny[i].bytes, g * 1e8, 1.25, 2, false).served));
      if (bytes > best) best = bytes;
    }
    assert.equal(r.bytes, best, 'cap ' + cap);
  }
});

test('an impossible request gets a reason in words and no plan in its place', () => {
  const board = data.rounds[0], ids = board.sites.map(s => s.id);
  const go = extra => Lab.replan({sites: board.sites, state: state(board, extra), recorded: REC});
  const refused = (r, pattern) => {
    assert.equal(r.ok, false);
    assert.equal(r.grants, undefined, 'no plan is put in its place');
    assert.match(r.reason, pattern);
  };
  // A cap that makes 100 HNT impossible to place.
  refused(go({cap: 4, all: true}), /cap of 4 HNT on 20 sites can place at most 80 HNT/);
  assert.equal(go({cap: 5, all: true}).ok, true, 'cap 5 is just enough');
  assert.equal(go({cap: 4}).ok, true, 'without "place all" a cap only limits');
  // A held set that cannot absorb the budget.
  const held18 = ids.slice(0, 18);
  refused(go({held: held18, cap: 12, all: true}), /18 held sites keep 34 HNT.*other 2 can take at most 12 HNT each.*58 of 100 HNT.*cannot all be placed/s);
  refused(go({held: ids, all: true}), /All 20 sites are held/);
  refused(go({held: ids}), /All 20 sites are held/);
  // A held site above the cap is said, not trimmed.
  refused(go({held: [ids[7]], cap: 10}), /is held at 12 HNT, above the cap of 10 HNT/);
  // A cap that is not a whole number of HNT, or is negative.
  for (const cap of [2.5, -1, 101, NaN, '5']) refused(go({cap}), /whole number of HNT from 0 to 100/);
  // No recorded prices: no plan, and no quiet switch to another price.
  const gap = Lab.recorded(null, data.dates);
  refused(Lab.replan({sites: board.sites, state: state(board, {price: 'recorded'}), recorded: gap}), /No plan was made/);
  const c = Lab.compare({sites: board.sites, dates: data.dates, state: state(board, {price: 'recorded'}), recorded: gap});
  assert.equal(c.ok, false);
  assert.equal(c.plans, undefined, 'nothing is replayed at some other price');
  assert.match(c.reason, /Nothing is replayed/);
  // A reference sized at recorded prices that are missing is left out, with the reason, while the rest is shown.
  const part = Lab.compare({sites: board.sites, dates: data.dates, state: state(board, {price: 'usd1', ref: 'recorded'}), recorded: gap});
  assert.equal(part.ok, true);
  assert.equal(part.plans[3].ok, false);
  assert.equal(part.plans[3].grants, undefined);
  assert.equal(part.plans[3].m, undefined);
  assert.match(part.plans[3].reason, /\S/);
  assert.ok(part.plans.slice(0, 3).every(p => p.ok));
  // Typed amounts: anything but a whole number of HNT is refused whole.
  for (const text of ['2.5', '-1', '', ' ', 'abc', '1e2', '5 HNT', '٣', '0x10', '+4', '00005.0'])
    assert.equal(Lab.amount(text).ok, false, JSON.stringify(text));
  assert.match(Lab.amount('2.5').error, /whole number of HNT/);
  assert.deepEqual(Lab.amount(' 12 '), {ok: true, value: 12});
  assert.deepEqual(Lab.amount('0'), {ok: true, value: 0});
  // An edit that would overspend is refused and the plan is left as it was.
  const st = state(board), vis = Lab.seen(board.sites);
  const over = Lab.setGrant(st, vis, ids[1], 64);
  assert.equal(over.ok, false);
  assert.equal(over.state, undefined);
  assert.match(over.error, /would schedule 101 of 100 HNT\. It can take at most 63\./);
  assert.equal(Lab.setGrant(st, vis, ids[1], 63).ok, true);
  assert.equal(Lab.left(Lab.setGrant(st, vis, ids[1], 63).state), 0);
  for (const bad of [-1, 1.5, NaN, Infinity, '3']) assert.equal(Lab.setGrant(st, vis, ids[1], bad).ok, false, String(bad));
  assert.equal(Lab.setGrant(st, vis, 'nobody', 1).ok, false);
  assert.equal(Lab.left(st), 63);
  assert.equal(Lab.left(Lab.fresh()), 100);
});

test('zero is handled: nothing paid means no ratio, and the reason is said', () => {
  const board = data.rounds[0], c = run(board, Lab.fresh());
  const m = c.plans[1].m;
  assert.equal(m.scheduledHnt, 0);
  assert.equal(m.paidHnt, 0);
  assert.equal(m.unspentHnt, 100);
  assert.equal(m.disbursedUsd, 0);
  assert.equal(m.extraBytes, 0);
  assert.equal(m.perPaidHnt, null, 'not 0, not NaN, not Infinity');
  assert.match(Lab.NO_RATIO, /No HNT was paid/);
  assert.match(Lab.NO_REGION, /no location data/);
});

test('one ledger per site: the morning it could not pay, and the instalments then not paid', () => {
  // Heavy hitters at $1: equal shares gives Neon 5 HNT, and it runs out part way.
  let found = 0;
  for (const board of data.rounds) for (const setting of SETTINGS) {
    const c = run(board, state(board, {price: setting})), price = Lab.priceFor(setting, REC).price;
    for (const p of c.plans) p.m.rows.forEach((row, i) => {
      const direct = S.runSite(board.sites[i].bytes, p.grants[i] * 1e8, 1.25, price, false), text = Lab.closing(row, Lab.COST, data.dates);
      const missed = Lab.unpaid(row);
      if (direct.closed === null) {
        assert.match(text, /opened on all 14 mornings/);
        assert.deepEqual(missed, []);
        return;
      }
      found++;
      const last = direct.ledger.at(-1);
      assert.equal(last.open, false);
      assert.match(text, new RegExp('morning of day ' + (direct.closed + 1) + ' '));
      assert.equal(missed.length, 14 - direct.paidDays);
      assert.deepEqual(missed.map(u => u.day), Array.from({length: 14 - direct.paidDays}, (_, k) => direct.closed + 1 + k));
      near(S.sum(missed.map(u => u.hnt)), p.grants[i] - direct.paidBones / 1e8, 'unpaid HNT');
      if (p.grants[i]) assert.match(text, /counts as paid/);
    });
  }
  assert.ok(found > 50, 'the boards do contain modeled closures: ' + found);
});

test('share links carry public scenario parameters only, and bad ones are refused with a reason', () => {
  const board = data.rounds[1], vis = Lab.seen(board.sites), st = state(board, {price: 'recorded', ref: 'usd2'});
  const link = Lab.makeLink(1, st, vis);
  assert.match(link, /^#lab\?board=2&price=recorded&plan=\d+(,\d+){19}&ref=2$/);
  assert.equal(Lab.makeLink(0, Lab.fresh(), vis), '#lab?board=1&price=2&plan=' + Array(20).fill(0).join(','));
  const back = Lab.parseLink(link, data.rounds);
  assert.deepEqual(back, {present: true, ok: true, board: 1, price: 'recorded', ref: 'usd2', size: null, plan: Lab.vector(st, vis)});
  // A full address works as well as a bare hash.
  assert.deepEqual(Lab.parseLink('http://127.0.0.1:8080/index.html' + link, data.rounds), back);
  // Opening it gives a lab state and nothing else.
  const opened = Lab.applyLink(Lab.fresh(), back, vis);
  assert.deepEqual(Lab.vector(opened, vis), Lab.vector(st, vis));
  assert.equal(opened.price, 'recorded');
  assert.equal(opened.ref, 'usd2');
  assert.deepEqual(Object.keys(opened).sort(), Object.keys(Lab.fresh()).sort(), 'no forecast, no submission, no first attempt');
  assert.equal(opened.undo.length, 1, 'the plan it replaced can be brought back');
  assert.match(opened.basis.text, /shared link/);
  // Not a lab link at all.
  for (const other of ['', '#lab', '#lab/plan', '#draft', '#lab/flex', '#after?board=2', null, undefined])
    assert.deepEqual(Lab.parseLink(other, data.rounds), {present: false}, String(other));
  // Lab links that cannot be used. Each says why, and none yields a plan.
  const plan20 = Array(20).fill(5).join(',');
  const bad = [
    ['#lab?price=2&plan=' + plan20, /does not name a board/],
    ['#lab?board=0&plan=' + plan20, /board 0 does not exist/i],
    ['#lab?board=7&plan=' + plan20, /board 7 does not exist/i],
    ['#lab?board=two&plan=' + plan20, /does not exist/],
    ['#lab?board=2&price=3&plan=' + plan20, /price setting/],
    ['#lab?board=2&price=1&ref=live&plan=' + plan20, /price setting/],
    ['#lab?board=2&plan=5,5,5', /lists 3 grants.*20 sites/],
    ['#lab?board=2&plan=' + Array(20).fill(6).join(','), /adds up to 120 HNT/],
    ['#lab?board=2&plan=' + ['2.5', ...Array(19).fill(1)].join(','), /whole number of HNT/],
    ['#lab?board=2&plan=' + ['-5', ...Array(19).fill(1)].join(','), /whole number of HNT/],
    ['#lab?board=2&plan=' + ['x', ...Array(19).fill(1)].join(','), /whole number of HNT/],
    ['#lab?board=2&board=3&plan=' + plan20, /more than once/],
    ['#lab?board=2&plan=', /lists 0 grants|whole number/],
    ['#lab?', /does not name a board/],
  ];
  for (const [text, why] of bad) {
    const r = Lab.parseLink(text, data.rounds);
    assert.equal(r.present, true, text);
    assert.equal(r.ok, false, text);
    assert.equal(r.plan, undefined, text);
    assert.match(r.reason, why, text);
    assert.match(r.reason, /^That link could not be used/);
    assert.doesNotMatch(r.reason, /[<>]/, 'nothing typed into a link is echoed as markup');
  }
  assert.doesNotMatch(Lab.parseLink('#lab?board=<img src=x onerror=1>', data.rounds).reason, /img|onerror/);
  // A link may name only the board, or the board and a price.
  assert.deepEqual(Lab.parseLink('#lab?board=3', data.rounds), {present: true, ok: true, board: 2, price: null, ref: null, size: null, plan: null});
  const priced = Lab.applyLink(state(board), Lab.parseLink('#lab/plan?board=2&price=1', data.rounds), vis);
  assert.equal(priced.price, 'usd1');
  assert.equal(priced.ref, 'usd1', 'a link that names a price sizes the reference at it unless it says otherwise');
  assert.deepEqual(priced.grants, hand(board), 'no plan in the link, so the plan is left alone');
  assert.equal(priced.undo.length, 0);
});

// Every key the export may contain, at any depth.
const walk = (v, keys = new Set()) => {
  if (Array.isArray(v)) v.forEach(x => walk(x, keys));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.add(k); walk(x, keys); }
  return keys;
};

test('the export is an allowlist: the board, the dates, the price setting, each plan and its figures, and nothing else', () => {
  for (const [n, board] of data.rounds.entries()) for (const setting of SETTINGS) {
    const st = {...state(board, {price: setting}), held: [board.sites[2].id], cap: 9, all: true,
      undo: [{grants: {[board.sites[5].id]: 77}, ref: 'usd2', basis: null, label: 'A secret earlier draft'}]};
    const comparison = run(board, st), out = Lab.exportCase({version: data.version, dates: data.dates, index: n, board, state: st, comparison});
    const text = JSON.stringify(out);
    assert.deepEqual(JSON.parse(text), out, 'plain data');
    for (const key of walk(out)) assert.ok(Lab.EXPORT_KEYS.includes(key), 'unexpected key ' + key);
    assert.equal(out.board.number, n + 1);
    assert.equal(out.board.name, board.name);
    assert.deepEqual(out.replay.dates, data.dates.slice(0, 14));
    assert.equal(out.replay.price.setting, {usd2: 'fixed $2.00', usd1: 'fixed $1.00', recorded: 'recorded daily prices'}[setting]);
    assert.deepEqual(out.replay.price.usdPerHnt, Lab.priceFor(setting, REC).daily);
    assert.deepEqual(out.plans.map(p => p.key), ['equal', 'mine', 'forecast', 'reference']);
    out.plans.forEach((p, k) => {
      const m = comparison.plans[k].m;
      assert.deepEqual(p.grantsHnt, comparison.plans[k].grants);
      assert.deepEqual(Object.keys(p.metrics).sort(), ['demandGb', 'disbursedUsd', 'incrementalGb', 'incrementalGbPerPaidHnt', 'paidHnt', 'postGrantGb', 'regionalPresence',
        'scheduledHnt', 'servedGb', 'siteDaysOpen', 'sitesOpenDay14', 'unpaidHnt', 'unspentHnt'].sort());
      assert.equal(p.metrics.servedGb, m.servedBytes / 1e9);
      assert.equal(p.metrics.incrementalGb, m.extraBytes / 1e9);
      assert.equal(p.metrics.disbursedUsd, m.disbursedUsd);
      assert.equal(p.metrics.siteDaysOpen, m.siteDays);
      assert.equal(p.metrics.regionalPresence, null);
      assert.equal(p.metrics.postGrantGb, null, 'the forecast is not locked, so week three stays out');
    });
    assert.match(out.notAvailable.regionalPresence, /no location data/);
    assert.match(out.notAvailable.postGrantGb, /forecast is locked/);
    assert.equal(out.link, Lab.makeLink(n, st, Lab.seen(board.sites)));
    // No storage, no drafts, no paths, no site keys, nothing from the hidden week.
    assert.doesNotMatch(text, /localStorage|signal-lab|signal-flex|signal-20|undo|held|secret|\/Users\/|\/private\/|file:|\\\\/i);
    for (const s of board.sites) assert.ok(!text.includes(JSON.stringify(s.id)), 'site IDs stay out: ' + s.id);
  }
  // A link is the only thing in the export that could be opened, and it holds scenario parameters only.
  assert.ok(Object.isFrozen(Lab.EXPORT_KEYS));
});

test('sizing the historical-forecast plan: the $2 planning price, or one named day\'s recorded price, and nothing in between', () => {
  // The last known price is the recorded price two days before day 1: before the board, never one of its 14 days.
  const col = evidence.network.columns, at = col.indexOf('day'), usd = col.indexOf('priceUsd');
  const day = new Date(Date.parse(data.dates[0] + 'T00:00:00Z') - 2 * 864e5).toISOString().slice(0, 10);
  assert.deepEqual(REC.last, {day, price: evidence.network.rows.find(r => r[at] === day)[usd]});
  assert.ok(REC.last.day < data.dates[0] && !data.dates.includes(REC.last.day));
  assert.deepEqual(Lab.sizeFor('usd2', REC), {ok: true, key: 'usd2', price: 2, text: 'the $2.00 planning price', short: '$2.00'});
  assert.deepEqual(Lab.sizeFor('usd2', null), Lab.sizeFor('usd2', REC), 'the $2 sizing needs no file');
  const last = Lab.sizeFor('last', REC);
  assert.equal(last.ok, true);
  assert.equal(last.price, REC.last.price);
  assert.match(last.text, /^\$0\.\d\d, the recorded price of Sep 5, two days before day 1$/);
  assert.equal(Lab.sizeFor('cheap', REC).ok, false);
  assert.deepEqual(Object.keys(Lab.SIZES), ['usd2', 'last']);
  assert.ok(Object.isFrozen(Lab.SIZES));
  for (const board of data.rounds) {
    const two = run(board, state(board)), sized = run(board, state(board, {size: 'last'})), f = sized.plans[2];
    assert.equal(two.plans[2].sized, 'usd2');
    assert.equal(two.plans[2].sizedAt, 2);
    assert.equal(f.sized, 'last');
    assert.equal(f.sizedAt, REC.last.price);
    assert.equal(S.sum(f.grants) <= 100 && f.grants.every(g => Number.isInteger(g) && g >= 0), true);
    // It is the exact optimum of the same forecast (week one, twice) at that one price.
    const twice = board.sites.map(s => ({id: s.id, name: s.name, bytes: [...s.bytes.slice(0, 7), ...s.bytes.slice(0, 7)]}));
    assert.deepEqual(f.grants, P.solve(P.payoffs(P.visible(twice), {cost: 1.25, price: REC.last.price, cut: false}), 100).plan(0).grants, board.name);
    assert.deepEqual(Lab.forecastPlan(board.sites, 1.25, REC.last.price), f.grants);
    assert.deepEqual(Lab.forecastPlan(board.sites), two.plans[2].grants, 'the $2 plan is still what it was');
    // It says what it used, and the assumption about when that price was known.
    assert.match(f.uses, /days 1 to 7/);
    assert.match(f.uses, /sized for \$0\.\d\d, the recorded price of Sep 5, two days before day 1\./);
    assert.ok(f.uses.includes(Lab.SIZING_ASSUMPTION));
    assert.match(Lab.SIZING_ASSUMPTION, /No publication time has been verified\./);
    assert.doesNotMatch(f.uses, /\$2\.00 planning price/);
    assert.doesNotMatch(two.plans[2].uses, /recorded price|publication/);
    // Only that one plan moves. Equal shares, your plan, the reference and the no-grant baseline are the same objects of figures.
    for (const k of [0, 1, 3]) assert.deepEqual(sized.plans[k], two.plans[k], board.name + ' plan ' + k);
    assert.deepEqual(sized.none, two.none);
    // The replay price never reaches it, and the 14 replayed days cannot change it.
    for (const setting of SETTINGS) assert.deepEqual(run(board, state(board, {size: 'last', price: setting})).plans[2].grants, f.grants);
    const other = board.sites.map(s => ({...s, bytes: s.bytes.map((v, d) => d >= 7 && d < 14 ? (v * 7 + 13) % 1e9 : v)}));
    assert.deepEqual(Lab.forecastPlan(other, 1.25, REC.last.price), f.grants);
  }
  // Setting it changes one field of the state and nothing else: no grant, no undo entry.
  const board = data.rounds[2], st = state(board, {price: 'recorded', ref: 'usd1', held: [board.sites[1].id], cap: 14});
  assert.deepEqual(Lab.setSize(st, 'last'), {...st, size: 'last'});
  assert.equal(Lab.setSize(st, 'usd9'), st, 'an unknown setting changes nothing');
  assert.equal(Lab.fresh().size, 'usd2');
});

test('sizing for the last known price when that day has no price: a reason, no plan, and no other price in its place', () => {
  const board = data.rounds[0], col = evidence.network.columns, usd = col.indexOf('priceUsd');
  const cases = {
    'no price recorded that day': e => { e.network.rows.find(r => r[0] === REC.last.day)[usd] = null; },
    'the day is not in the file': e => { e.network.rows = e.network.rows.filter(r => r[0] !== REC.last.day); },
    'the day is listed twice': e => { e.network.rows.push(e.network.rows.find(r => r[0] === REC.last.day).slice()); },
    'a price of zero': e => { e.network.rows.find(r => r[0] === REC.last.day)[usd] = 0; },
  };
  for (const [what, edit] of Object.entries(cases)) {
    const e = JSON.parse(JSON.stringify(evidence));
    edit(e);
    const rec = Lab.recorded(e, data.dates);
    assert.equal(rec.ok, true, what + ': the 14 replay prices are still there');
    assert.deepEqual(rec.last, {day: REC.last.day, price: null}, what);
    const to = Lab.sizeFor('last', rec);
    assert.equal(to.ok, false);
    assert.equal(to.price, undefined);
    assert.match(to.reason, /No price was recorded for Sep 5, two days before day 1\. No other day’s price is used in its place\./);
    const c = Lab.compare({sites: board.sites, dates: data.dates, state: state(board, {size: 'last'}), recorded: rec}), f = c.plans[2];
    assert.equal(c.ok, true, 'the other three plans are still shown');
    assert.equal(f.ok, false);
    assert.equal(f.grants, undefined, 'the $2 plan is not shown in its place');
    assert.equal(f.m, undefined);
    assert.match(f.reason, /^No historical-forecast plan is shown\. No price was recorded for Sep 5/);
    for (const k of [0, 1, 3]) assert.equal(c.plans[k].ok, true);
    // The export says the same, with no grants and no figures for that plan.
    const out = Lab.exportCase({version: data.version, dates: data.dates, index: 0, board, state: state(board, {size: 'last'}), comparison: c});
    assert.deepEqual(out.plans[2], {key: 'forecast', name: f.name, role: f.role, uses: f.reason, grantsHnt: null, metrics: null});
    for (const key of walk(out)) assert.ok(Lab.EXPORT_KEYS.includes(key), 'unexpected key ' + key);
  }
  // No file at all, or a file still loading: the reason says which, and the $2 sizing is untouched.
  const none = Lab.recorded(null, data.dates);
  assert.match(Lab.sizeFor('last', none).reason, /did not load/);
  assert.match(Lab.sizeFor('last', {ok: false, loading: true}).reason, /still loading/);
  assert.equal(Lab.compare({sites: board.sites, dates: data.dates, state: state(board), recorded: none}).plans[2].ok, true);
  // The 14 replay prices can be missing while the last known price is there: each is judged on its own.
  const holed = JSON.parse(JSON.stringify(evidence));
  holed.network.rows.find(r => r[0] === data.dates[4])[usd] = null;
  const gap = Lab.recorded(holed, data.dates);
  assert.equal(gap.ok, false);
  assert.deepEqual(gap.last, REC.last);
  assert.equal(Lab.compare({sites: board.sites, dates: data.dates, state: state(board, {size: 'last'}), recorded: gap}).plans[2].sizedAt, REC.last.price);
});

test('the sizing setting in links and saves: carried when it is set, absent in everything older', () => {
  const board = data.rounds[1], vis = Lab.seen(board.sites), st = state(board, {price: 'recorded', ref: 'recorded', size: 'last'});
  const link = Lab.makeLink(1, st, vis);
  assert.match(link, /^#lab\?board=2&price=recorded&plan=\d+(,\d+){19}&size=last$/);
  const back = Lab.parseLink(link, data.rounds);
  assert.equal(back.size, 'last');
  assert.equal(Lab.applyLink(Lab.fresh(), back, vis).size, 'last');
  // A link with no sizing leaves the setting where it was. One that names the $2 sizing sets it.
  assert.equal(Lab.parseLink('#lab?board=2&price=1', data.rounds).size, null);
  assert.equal(Lab.applyLink(st, Lab.parseLink('#lab?board=2&price=1', data.rounds), vis).size, 'last');
  assert.equal(Lab.applyLink(st, Lab.parseLink('#lab?board=2&size=2', data.rounds), vis).size, 'usd2');
  assert.doesNotMatch(Lab.makeLink(1, state(board), vis), /size/);
  for (const [text, why] of [['#lab?board=2&size=recent', /sizing setting is not one of 2 or last/], ['#lab?board=2&size=last&size=2', /gives "size" more than once/], ['#lab?board=2&size=', /sizing setting/]]) {
    const r = Lab.parseLink(text, data.rounds);
    assert.equal(r.ok, false, text);
    assert.match(r.reason, why);
    assert.match(r.reason, /^That link could not be used/);
  }
  // A save keeps the setting. A save written before the setting existed has none and means the $2 planning price.
  const rec = JSON.parse(JSON.stringify(Lab.record(st, board)));
  assert.equal(rec.size, 'last');
  assert.deepEqual(Lab.restore(rec, board), {...st, v: Lab.SCHEMA});
  const old = {...rec};
  delete old.size;
  assert.deepEqual(Lab.restore(old, board), {...st, size: 'usd2', v: Lab.SCHEMA});
  for (const size of ['recent', '', null, 2, 'constructor', 'toString', '__proto__']) assert.equal(Lab.restore({...rec, size}, board), null, 'size ' + JSON.stringify(size));
  // Undo never moves the setting: it is a setting, like the replay price, not part of a plan.
  const moved = Lab.setSize(Lab.applyLink(state(board), Lab.parseLink('#lab?board=2&plan=' + Array(20).fill(5).join(','), data.rounds), vis), 'last');
  assert.equal(Lab.undo(moved).state.size, 'last');
});

// A stand-in for the browser's storage that remembers every key it was asked to write.
function storage(seed = {}) {
  const store = {...seed}, wrote = [];
  return {store, wrote, getItem: k => k in store ? store[k] : null, setItem: (k, v) => { wrote.push(k); store[k] = String(v); }, removeItem: k => { wrote.push(k); delete store[k]; }};
}

test('storage: an experiment has its own key and can never change a submitted challenge result or a first attempt', () => {
  const board = data.rounds[0], ids = board.sites.slice(0, 5).map(s => s.id), other = [...ids.slice(1), board.sites[9].id];
  const CHALLENGE = 'signal-' + data.version, FLEX = 'signal-flex-' + data.version, LAB = Lab.KEY(data.version);
  assert.equal(LAB, 'signal-lab-' + data.version);
  assert.notEqual(LAB, CHALLENGE);
  assert.notEqual(LAB, FLEX);
  // A real challenge save: a locked forecast, a first attempt and a later one.
  const first = F.submission(ids, F.defaults, {informed: false, n: 1}), last = F.submission(other, {cost: 1.25, price: 1, cut: false}, {informed: true, n: 2});
  const save = JSON.stringify({0: {chosen: ids, locked: true, name: board.name, funding: {...F.blank(), first, last, attempts: 2, seen: true, draft: other}}, last: 0});
  const flexSave = JSON.stringify({0: {v: 1, anything: 'at all'}});
  const box = storage({[CHALLENGE]: save, [FLEX]: flexSave, unrelated: 'kept'});
  const vis = Lab.seen(board.sites);
  // A long session of experiments on two boards, written after every step.
  let st = Lab.read(box, data.version)[0] ? null : Lab.fresh();
  const put = (n = 0) => assert.equal(Lab.write(box, data.version, n, st, data.rounds[n]), true);
  put();
  for (const i of [0, 1, 2, 3, 4]) { st = Lab.setGrant(st, vis, board.sites[i].id, 20).state; put(); }
  assert.equal(st.undo.length, 5);
  st = Lab.setPrice(st, 'recorded'); put();
  const plan = Lab.replan({sites: board.sites, state: st, recorded: REC});
  st = Lab.applyPlan(st, vis, plan.grants, plan.label); put();
  st = Lab.undo(st).state; put();
  st = Lab.applyLink(st, Lab.parseLink('#lab?board=1&price=1&plan=' + Array(20).fill(5).join(','), data.rounds), vis); put();
  st = Lab.rework(st); put();
  st = Lab.fresh(); put(1);
  assert.ok(box.wrote.length >= 11);
  assert.deepEqual([...new Set(box.wrote)], [LAB], 'the lab writes its own key and no other');
  assert.equal(box.store[CHALLENGE], save, 'the challenge save is the same text, byte for byte');
  assert.equal(box.store[FLEX], flexSave);
  assert.equal(box.store.unrelated, 'kept');
  // Read back the way the app reads it: same forecast, same first attempt, same last attempt.
  const game = F.restore(F.readSave(box.store[CHALLENGE], data.rounds)[0], board);
  assert.deepEqual(game.chosen, ids);
  assert.equal(game.locked, true);
  assert.deepEqual(game.funding.first, first);
  assert.deepEqual(game.funding.last, last);
  assert.equal(game.funding.attempts, 2);
  // The lab's own record holds grants and settings only.
  const kept = JSON.parse(box.store[LAB]);
  assert.deepEqual(Object.keys(kept).sort(), ['0', '1']);
  for (const entry of Object.values(kept)) {
    assert.deepEqual(Object.keys(entry).sort(), ['all', 'basis', 'board', 'cap', 'grants', 'held', 'price', 'ref', 'size', 'undo', 'v']);
    assert.doesNotMatch(JSON.stringify(entry), /chosen|locked|funding|first|attempts|ids/);
  }
  // A lab record is never accepted as a challenge entry, and the reverse.
  assert.deepEqual(F.readSave(box.store[LAB], data.rounds), {}, 'the challenge reader finds no forecast in a lab record');
  assert.equal(Lab.restore(JSON.parse(save)[0], board), null, 'the lab reader refuses a challenge entry');
  // Clearing an experiment removes only that experiment.
  Lab.write(box, data.version, 0, null, board);
  assert.deepEqual(Object.keys(JSON.parse(box.store[LAB])), ['1']);
  assert.equal(box.store[CHALLENGE], save);
  // Storage that refuses does not throw.
  const blocked = {getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }};
  assert.deepEqual(Lab.read(blocked, data.version), {});
  assert.equal(Lab.write(blocked, data.version, 0, Lab.fresh(), board), false);
  // The app's reset forgets every experiment. It empties the lab's own key and names no other.
  const full = storage({[CHALLENGE]: save, [FLEX]: flexSave, [LAB]: box.store[LAB], unrelated: 'kept'});
  assert.notEqual(full.store[LAB], '{}');
  assert.equal(Lab.forget(full, data.version), true);
  assert.deepEqual(full.wrote, [LAB]);
  assert.deepEqual(full.store, {[CHALLENGE]: save, [FLEX]: flexSave, [LAB]: '{}', unrelated: 'kept'});
  assert.deepEqual(Lab.read(full, data.version), {});
  // A browser that never held an experiment is not given a key by the reset.
  const never = storage({[CHALLENGE]: save});
  assert.equal(Lab.forget(never, data.version), true);
  assert.deepEqual([never.wrote, Object.keys(never.store)], [[], [CHALLENGE]]);
  assert.equal(Lab.forget(blocked, data.version), false);
});

test('a saved experiment is read back only if every part of it is sound', () => {
  const board = data.rounds[3], st = {...state(board, {price: 'usd1', ref: 'recorded', held: [board.sites[4].id], cap: 12, all: true})};
  const rec = JSON.parse(JSON.stringify(Lab.record(st, board)));
  assert.deepEqual(Lab.restore(rec, board), {...st, v: Lab.SCHEMA});
  const broken = [null, 7, 'x', [], {}, {...rec, v: 2}, {...rec, board: 'Another board'}, {...rec, price: 'usd3'}, {...rec, ref: 'live'},
    {...rec, grants: {nobody: 5}}, {...rec, grants: {[board.sites[0].id]: 1.5}}, {...rec, grants: {[board.sites[0].id]: -1}},
    {...rec, grants: {[board.sites[0].id]: 60, [board.sites[1].id]: 41}}, {...rec, grants: [5]}, {...rec, cap: 2.5}, {...rec, cap: 101}, {...rec, all: 'yes'}, {...rec, held: 'x'}];
  for (const raw of broken) assert.equal(Lab.restore(raw, board), null, JSON.stringify(raw)?.slice(0, 60));
  // Held sites that are not on the board are dropped. A damaged undo entry drops itself and everything older.
  const odd = Lab.restore({...rec, held: [board.sites[4].id, 'nobody', 7], undo: [{grants: {}, ref: 'usd2', basis: null, label: 'old'}, {grants: 'x', label: 'bad'}, {grants: {}, ref: 'usd1', basis: null, label: 'new'}]}, board);
  assert.deepEqual(odd.held, [board.sites[4].id]);
  assert.deepEqual(odd.undo.map(u => u.label), ['new']);
  assert.equal(Lab.restore(Lab.record(Lab.fresh(), data.rounds[0]), board), null, 'another board\'s experiment');
});

test('spoiler protection: before the forecast is locked the lab cannot read days 15 to 21 at all', () => {
  for (const [n, board] of data.rounds.entries()) {
    // Poison: any read of a hidden day throws.
    const poisoned = board.sites.map(s => {
      const bytes = s.bytes.slice(0, 14);
      for (let d = 14; d < 21; d++) Object.defineProperty(bytes, d, {get() { throw Error('hidden day ' + (d + 1) + ' was read'); }, enumerable: true, configurable: true});
      return {id: s.id, name: s.name, bones: s.bones, bytes};
    });
    assert.equal(poisoned[0].bytes.length, 21);
    assert.throws(() => poisoned[0].bytes[17], /hidden day 18/);
    for (const setting of SETTINGS) {
      const st = state(board, {price: setting, ref: setting});
      const real = run(board, st), safe = Lab.compare({sites: poisoned, dates: data.dates, state: st, recorded: REC, revealed: false});
      const strip = c => c.plans.map(p => ({key: p.key, grants: p.grants, m: {...p.m, rows: p.m.rows.map(r => r.ledger)}, post: p.post, uses: p.uses}));
      assert.deepEqual(strip(safe), strip(real), board.name + ' ' + setting);
      assert.ok(safe.plans.every(p => p.post === null));
      assert.deepEqual(Lab.replan({sites: poisoned, state: st, recorded: REC}).grants, Lab.replan({sites: board.sites, state: st, recorded: REC}).grants);
      const a = Lab.exportCase({version: data.version, dates: data.dates, index: n, board: {name: board.name, sites: poisoned}, state: st, comparison: safe});
      const b = Lab.exportCase({version: data.version, dates: data.dates, index: n, board, state: st, comparison: real});
      assert.deepEqual(a, b);
      assert.equal(Lab.makeLink(n, st, Lab.seen(poisoned)), Lab.makeLink(n, st, Lab.seen(board.sites)));
    }
    // Poison by value: enormous hidden traffic leaves no trace anywhere.
    const loud = board.sites.map(s => ({...s, bytes: [...s.bytes.slice(0, 14), ...Array(7).fill(987654321987654)]}));
    const st = state(board), c = Lab.compare({sites: loud, dates: data.dates, state: st, recorded: REC});
    const text = JSON.stringify(c.plans.map(p => [p.grants, p.m.servedBytes, p.m.siteDays, p.post, p.uses])) +
      JSON.stringify(Lab.exportCase({version: data.version, dates: data.dates, index: n, board: {name: board.name, sites: loud}, state: st, comparison: c}));
    const quiet = run(board, st);
    assert.equal(text, JSON.stringify(quiet.plans.map(p => [p.grants, p.m.servedBytes, p.m.siteDays, p.post, p.uses])) +
      JSON.stringify(Lab.exportCase({version: data.version, dates: data.dates, index: n, board, state: st, comparison: quiet})), 'the same text with or without the loud week');
    assert.doesNotMatch(text, /987654321987654|6913580253913578/);
    // The dates in an export stop at day 14.
    assert.ok(!text.includes(data.dates[14]) && !text.includes(data.dates[20]));
  }
});

test('post-grant traffic appears only for a revealed board, and is the engine\'s daily step with no grant', () => {
  for (const board of data.rounds.slice(0, 3)) for (const setting of ['usd2', 'recorded']) {
    const st = state(board, {price: setting, ref: setting}), price = Lab.priceFor(setting, REC).price;
    const shown = Lab.compare({sites: board.sites, dates: data.dates, state: st, recorded: REC, revealed: true});
    for (const p of shown.plans) {
      let bytes = 0, days = 0, live = 0;
      board.sites.forEach((s, i) => {
        const r = S.runSite(s.bytes, p.grants[i] * 1e8, 1.25, price, false);
        if (r.closed !== null) return;
        let cash = r.cash, open = true;
        for (let d = 14; d < 21 && open; d++) {
          const step = S.step(cash, 0, 1.25, s.bytes[d]);
          cash = step.end;
          if (!step.open) { open = false; break; }
          bytes += s.bytes[d]; days++;
        }
        if (open) live++;
      });
      assert.deepEqual(p.post, {bytes, days, live}, board.name + ' ' + p.key);
    }
    const out = Lab.exportCase({version: data.version, dates: data.dates, index: 0, board, state: st, comparison: shown});
    assert.equal(out.plans[0].metrics.postGrantGb, shown.plans[0].post.bytes / 1e9);
    assert.equal(out.notAvailable.postGrantGb, null);
    // A board with no week three in the file has no figure, revealed or not.
    const short = Lab.compare({sites: cut(board.sites), dates: data.dates, state: st, recorded: REC, revealed: true});
    assert.ok(short.plans.every(p => p.post === null));
  }
});

test('the lab\'s arithmetic never touches the page, and its screen never writes a challenge save', () => {
  const policy = fs.readFileSync(path.join(DIST, 'policy.js'), 'utf8');
  assert.doesNotMatch(policy, /document\.|localStorage|sessionStorage|querySelector|innerHTML|fetch\(/);
  const view = fs.readFileSync(path.join(DIST, 'planview.js'), 'utf8');
  const at = view.indexOf('/* ============ The Funding lab');
  assert.ok(at > 0, 'planview.js has a Funding lab section');
  const labView = view.slice(at);
  // The only storage call is the lab's own reader and writer.
  assert.doesNotMatch(labView, /localStorage\.(setItem|removeItem|clear)|sessionStorage/);
  assert.match(labView, /Lab\.write\(localStorage,/);
  // It never calls the challenge's or the flexible plan's save, and never even names their state.
  assert.doesNotMatch(labView, /(^|[^\w.])(save|saveFlex|commit|replacePicks|flexCommit)\(/m);
  assert.doesNotMatch(labView, /(^|[^\w.'-])(fund|chosen|flex)([^\w'-]|$)/m);
  assert.doesNotMatch(labView, /(^|[^\w.])locked\s*(=[^=]|\+\+|--)/m);
  // The research harness pins these two files by checksum. The lab added nothing to them.
  const planner = fs.readFileSync(path.join(DIST, 'planner.js'), 'utf8'), funding = fs.readFileSync(path.join(DIST, 'funding.js'), 'utf8');
  assert.doesNotMatch(planner + funding, /SignalLab|Funding lab|recorded daily/);
});
