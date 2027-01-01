/* The sentence that explains why a site closed (P.liquidity in planner.js).

   A site closes on the first morning its cash is below the daily cost. When it
   is short by less than half a cent, rounding to cents used to print
   "held $1.25 ... $0.00 short of the $1.25 daily cost", which reads as if it
   had enough. These tests pin the fixed wording for those cases and check
   that every other sentence is the same, character for character. */
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../dist/planner.js');
const F = require('../dist/funding.js');
const {rounds} = require('../dist/rounds.json');

const D = F.defaults;
const cents = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});   // same output as planner.js, faster in a loop
const fmt = v => cents.format(v);
const money = v => '$' + fmt(Math.abs(v) < 0.005 ? 0 : v);
// The wording as it was before the fix, kept here to compare against.
function before(name, look, set) {
  if (look.fail) return 'On the morning of day ' + look.fail.day + ' ' + name + ' held ' + money(look.fail.ready) +
    (look.fail.grant > 0 ? ' after its ' + money(look.fail.grant) + ' installment' : '') + ', ' + money(look.fail.short) + ' short of the ' +
    money(set.cost) + ' daily cost. It closed and missed ' + F.gbText(look.fail.missedBytes) + ' GB.';
  return name + ' opened all 14 days. Its tightest morning was day ' + look.low.day + ', with ' + money(look.low.ready) + ' against the ' + money(set.cost) + ' cost.';
}
// Every board, site and whole grant from 0 to 100 at one group of settings.
function* everyCase(set) {
  for (const b of rounds) for (const s of P.visible(b.sites)) for (let g = 0; g <= 100; g++) yield {board: b.name, site: s.name, grant: g, look: P.inspect(s, g, set)};
}
const SETTINGS = [D, {...D, price: 1.75}, {...D, cut: true}, {cost: 1.5, price: 2.25, cut: false}];

test('at the standard settings exactly seven sentences rounded a shortfall to $0.00', () => {
  const tiny = [...everyCase(D)].filter(c => c.look.fail && money(c.look.fail.short) === '$0.00');
  assert.deepEqual(tiny.map(c => [c.board, c.site, c.grant]), [
    ['Open field', 'Delta', 3], ['Middle mile', 'Aurora', 5], ['Middle mile', 'Maple', 4], ['Underdogs', 'Ash', 1],
    ['Underdogs', 'Copper', 5], ['Close call', 'Solstice', 4], ['Close call', 'Pinecone', 4]]);
  for (const c of tiny) {
    assert.ok(c.look.fail.short > 0 && c.look.fail.ready < D.cost, 'the site really was short');
    const text = P.liquidity(c.site, c.look, D);
    assert.doesNotMatch(text, /\$0\.00 short/, text);
    assert.doesNotMatch(text, /held \$1\.25/, 'the cash held must not read as equal to the cost: ' + text);
    assert.match(text, /held just under \$1\.25 after its \$\d\.\d\d installment, less than \$0\.01 short of the \$1\.25 daily cost\. It closed and missed [\d.]+ GB\.$/);
  }
});

test('Copper with 5 HNT on Underdogs, word for word', () => {
  const copper = P.visible(rounds.find(b => b.name === 'Underdogs').sites).find(s => s.name === 'Copper');
  const look = P.inspect(copper, 5, D);
  assert.equal(look.fail.ready.toFixed(5), '1.24935');
  assert.equal(P.liquidity('Copper', look, D),
    'On the morning of day 10 Copper held just under $1.25 after its $0.71 installment, less than $0.01 short of the $1.25 daily cost. It closed and missed 3.38 GB.');
});

test('every other sentence is unchanged, character for character', () => {
  let same = 0, changed = 0;
  for (const set of SETTINGS) for (const c of everyCase(set)) {
    const now = P.liquidity(c.site, c.look, set), was = before(c.site, c.look, set);
    if (c.look.fail && money(c.look.fail.short) === '$0.00') { changed++; assert.notEqual(now, was); }
    else { same++; assert.equal(now, was, c.board + ' ' + c.site + ' ' + c.grant); }
    assert.doesNotMatch(now, /\$0\.00 short/);
  }
  assert.equal(same + changed, SETTINGS.length * 120 * 101);
  assert.ok(changed >= 7);
});

test('the rule is about rounding, not about one price or one cost', () => {
  // A shortfall is shown as "less than $0.01" exactly when cents would print it as $0.00.
  const look = short => ({fail: {day: 3, ready: 1.5 - short, grant: 0.25, short, missedBytes: 2e9}});
  const set = {cost: 1.5, price: 1.75, cut: false};
  for (const short of [1e-9, 0.0001, 0.0049])
    assert.equal(P.liquidity('Toy', look(short), set),
      'On the morning of day 3 Toy held just under $1.50 after its $0.25 installment, less than $0.01 short of the $1.50 daily cost. It closed and missed 2.00 GB.');
  // From half a cent up, the rounded figures already agree with each other.
  assert.equal(P.liquidity('Toy', look(0.006), set),
    'On the morning of day 3 Toy held $1.49 after its $0.25 installment, $0.01 short of the $1.50 daily cost. It closed and missed 2.00 GB.');
  // No installment that morning: the clause about it is left out, as before.
  assert.equal(P.liquidity('Toy', {fail: {day: 9, ready: 1.4999, grant: 0, short: 0.0001, missedBytes: 5e8}}, set),
    'On the morning of day 9 Toy held just under $1.50, less than $0.01 short of the $1.50 daily cost. It closed and missed 0.50 GB.');
});

test('the sentences the browser check quotes are still exact', () => {
  const neon = P.visible(rounds.find(b => b.name === 'Heavy hitters').sites).find(s => s.name === 'Neon');
  const shock = {...D, price: 1.75};
  assert.equal(P.liquidity('Neon', P.inspect(neon, 6, shock), shock),
    'On the morning of day 12 Neon held $0.98 after its $0.75 installment, $0.27 short of the $1.25 daily cost. It closed and missed 92.53 GB.');
  assert.equal(P.liquidity('Neon', P.inspect(neon, 7, shock), shock),
    'Neon opened all 14 days. Its tightest morning was day 12, with $2.48 against the $1.25 cost.');
});
