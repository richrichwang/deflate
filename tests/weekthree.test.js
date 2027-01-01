/* The numbers behind the "What happens after day 14?" replay.

   research/weekthree.js builds them from dist/rounds.json and the project's
   own 21-day replay. Every figure quoted below is a claim to check, not a
   value the generator is allowed to copy. Several checks are worked out a
   second way here, so the generator is not marking its own homework. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const X = require('../research/separation.js');
const W = require('../research/weekthree.js');
const data = require('../dist/rounds.json');

const two = v => v.toFixed(2);
const gb = bytes => two(bytes / 1e9);
const sum = a => a.reduce((x, y) => x + y, 0);
const first14 = sites => sites.map(s => ({...s, bytes: s.bytes.slice(0, 14)}));
// Days a site was open, counted two ways: in days 1-14 only, and over all 21.
const openDays = row => row.closed === null ? 21 : row.closed;
const early = row => Math.min(14, openDays(row));

const built = W.build(data);
const detail = W.witness(data.rounds);
const plan = key => built.plans.find(p => p.key === key);
const KEYS = ['fewest', 'original', 'most'];

// ---------------------------------------------------------------- three plans

test('the three plans cannot be told apart by anything measured through day 14', () => {
  assert.deepEqual(built.plans.map(p => p.key), KEYS);
  for (const key of KEYS) {
    const p = plan(key);
    assert.equal(p.scheduled, 600, key + ' schedules 100 HNT on each of six boards');
    assert.equal(two(p.paid), '594.57', key + ' HNT paid');
    assert.equal(gb(p.firstBytes), '7825.46', key + ' GB served in days 1-14');
    assert.equal(p.daily.length, 21);
    assert.equal(p.daily[13], 108, key + ' online on day 14');
    // Not just the same totals: the same count online on every funded day.
    assert.deepEqual(p.daily.slice(0, 14), plan('original').daily.slice(0, 14));
  }
  assert.equal(built.sites, 120);
  assert.equal(built.boards, 6);
});

test('a week later they are far apart', () => {
  assert.deepEqual(KEYS.map(k => plan(k).daily[20]), [18, 28, 40]);
  assert.deepEqual(KEYS.map(k => gb(plan(k).lateBytes)), ['2225.30', '2808.29', '2934.98']);
});

test('every site has the same open and closed days through day 14 under all three plans', () => {
  assert.equal(detail.length, 6);
  for (const board of detail) {
    const sites = data.rounds.find(r => r.name === board.name).sites;
    // The original plan is the project's own: best for days 1-14, leftovers spread.
    assert.deepEqual(board.grants.original, X.plan14(first14(sites))['flex+topup']);
    const ref = X.continueBoard(sites, board.grants.original);
    for (const key of KEYS) {
      const grants = board.grants[key], run = X.continueBoard(sites, grants);
      assert.equal(grants.length, 20);
      assert.ok(grants.every(g => Number.isInteger(g) && g >= 0), 'whole HNT only');
      assert.equal(sum(grants), 100, board.name + ' ' + key + ' schedules exactly 100');
      assert.deepEqual(run.rows.map(early), ref.rows.map(early), board.name + ' ' + key + ' opening history');
      assert.deepEqual(run.daily.slice(0, 14), ref.daily.slice(0, 14));
      assert.equal(run.firstServed, ref.firstServed, 'same bytes served in days 1-14');
      assert.ok(Math.abs(run.paid - ref.paid) < 1e-8, 'same HNT paid');
      // The restriction itself: a site that closed in days 1-14 keeps its grant.
      ref.rows.forEach((r, i) => { if (early(r) < 14) assert.equal(grants[i], board.grants.original[i], sites[i].name + ' closed early and keeps its grant'); });
    }
  }
});

// The fewest and most online on day 21 that the restriction allows, worked out
// here without the generator: a count-only search over whole HNT that add up
// to exactly 100. best[h] is the best count so far with h HNT handed out.
function limit(sites, original, sign) {
  const ref = X.continueBoard(sites, original);
  let best = [0];
  sites.forEach((s, i) => {
    const next = [];
    const tryGrant = g => {
      const one = X.continueBoard([s], [g]).rows[0];
      return early(ref.rows[i]) < 14 || early(one) === 14 ? {g, live: openDays(one) === 21 ? 1 : 0} : null;
    };
    const options = early(ref.rows[i]) < 14 ? [tryGrant(original[i])] : Array.from({length: 101}, (_, g) => tryGrant(g)).filter(Boolean);
    for (let h = 0; h <= 100; h++) if (best[h] !== undefined) for (const o of options) {
      if (h + o.g > 100) continue;
      const v = best[h] + sign * o.live;
      if (next[h + o.g] === undefined || v > next[h + o.g]) next[h + o.g] = v;
    }
    best = next;
  });
  return sign * best[100] + 0;                                  // + 0 turns a minus zero into zero
}

test('"fewest" and "most" really are the limits of the day-21 count, board by board', () => {
  for (const board of detail) {
    const sites = data.rounds.find(r => r.name === board.name).sites;
    const live = key => X.continueBoard(sites, board.grants[key]).daily[20];
    assert.equal(live('fewest'), limit(sites, board.grants.original, -1), board.name + ' fewest');
    assert.equal(live('most'), limit(sites, board.grants.original, 1), board.name + ' most');
  }
});

test('many plans tie on the day-21 count, and the tie-break is the stated one', () => {
  // Stated rule: among equal counts, give the site with the highest site ID as
  // much as possible, then the next highest, and so on. Open field, by hand:
  const open = detail.find(b => b.name === 'Open field');
  assert.deepEqual(open.grants.original, [6, 7, 6, 6, 4, 6, 7, 3, 6, 5, 4, 2, 6, 5, 6, 7, 3, 6, 3, 2]);
  assert.deepEqual(open.grants.fewest, [6, 7, 6, 6, 4, 6, 7, 3, 6, 5, 4, 0, 6, 5, 6, 7, 3, 6, 5, 2]);
  assert.deepEqual(open.grants.most, [6, 7, 6, 6, 4, 6, 7, 3, 6, 5, 4, 0, 6, 5, 6, 7, 3, 6, 3, 4]);
  // A different plan with the same day-21 count serves different traffic, so
  // the week-three GB of the two extreme plans are examples and not limits.
  const sites = data.rounds.find(r => r.name === 'Open field').sites;
  const other = open.grants.fewest.slice(); other[18]++; other[19]--;           // one HNT from Ember to Lunar
  const a = X.continueBoard(sites, open.grants.fewest), b = X.continueBoard(sites, other);
  assert.equal(b.daily[20], a.daily[20]);
  assert.notEqual(b.lateServed, a.lateServed);
  assert.match(built.tieBreak, /^Where two plans tie on the day-21 count/);
  assert.match(built.tieBreak, /highest site ID/);
  assert.doesNotMatch(built.tieBreak, /board order/, 'the rule must not depend on the order sites arrive in');
});

// ---------------------------------------------------------------- ties and site order

// The same board with its sites in another order. Turn 0 is back to front.
// The other turns are fixed shuffles, the same on every run.
function reorder(board, turn) {
  const sites = board.sites.slice();
  if (turn === 0) sites.reverse();
  else {
    let x = 12345 + turn;
    for (let i = sites.length - 1; i > 0; i--) {
      x = (x * 1103515245 + 12345) % 2147483648;
      const j = x % (i + 1);
      [sites[i], sites[j]] = [sites[j], sites[i]];
    }
  }
  return {...board, sites};
}

test('the order sites arrive in changes nothing: the same plans for each site ID, the same file', () => {
  for (const turn of [0, 1, 2]) {
    const mixed = {...data, rounds: data.rounds.map(b => reorder(b, turn))};
    assert.notDeepEqual(mixed.rounds[0].sites.map(s => s.id), data.rounds[0].sites.map(s => s.id), 'the order really changed');
    W.witness(mixed.rounds).forEach((b, k) => {
      // Plans come back in site-ID order, with the IDs listed beside them.
      assert.deepEqual(b.ids, data.rounds[k].sites.map(s => s.id), b.name + ' IDs, order ' + turn);
      for (const key of KEYS) assert.deepEqual(b.grants[key], detail[k].grants[key], b.name + ' ' + key + ', order ' + turn);
    });
    assert.equal(W.text(W.build(mixed)), W.text(built), 'the whole file, order ' + turn);
  }
});

test('ties on the day-21 count go to the highest site ID first, checked without the generator', () => {
  // For each site from the highest ID down: no plan that reaches the same
  // count could have given that site more HNT than the plan that was kept.
  for (const board of detail) {
    const sites = data.rounds.find(r => r.name === board.name).sites, original = board.grants.original;
    assert.deepEqual(sites.map(s => s.id), sites.map(s => s.id).slice().sort(), 'the round file lists sites in site-ID order');
    const ref = X.continueBoard(sites, original);
    const options = sites.map((s, i) => {
      const at = g => { const one = X.continueBoard([s], [g]).rows[0]; return {g, first: early(one), live: openDays(one) === 21 ? 1 : 0}; };
      return early(ref.rows[i]) < 14 ? [at(original[i])] : Array.from({length: 101}, (_, g) => at(g)).filter(o => o.first === 14);
    });
    for (const [key, sign] of [['fewest', -1], ['most', 1]]) {
      // upTo[i][h] is the best count from the first i sites with exactly h HNT handed out.
      const upTo = [[0]];
      options.forEach((site, i) => {
        const next = [];
        for (let h = 0; h <= 100; h++) if (upTo[i][h] !== undefined) for (const o of site) {
          if (h + o.g > 100) continue;
          const v = upTo[i][h] + sign * o.live;
          if (next[h + o.g] === undefined || v > next[h + o.g]) next[h + o.g] = v;
        }
        upTo.push(next);
      });
      const grants = board.grants[key], best = upTo[sites.length][100];
      let left = 100, after = 0;
      for (let i = sites.length - 1; i >= 0; i--) {
        for (const o of options[i]) {
          if (o.g <= grants[i] || o.g > left) continue;
          const before = upTo[i][left - o.g];
          assert.ok(before === undefined || before + sign * o.live + after < best,
            board.name + ' ' + key + ': ' + sites[i].id + ' could have had ' + o.g + ' HNT instead of ' + grants[i]);
        }
        after += sign * options[i].find(o => o.g === grants[i]).live;
        left -= grants[i];
      }
      assert.equal(left, 0);
      assert.equal(after, best);
    }
  }
});

test('ties between one-HNT moves go to the lowest giving site ID, then the lowest receiving site ID', () => {
  // The practice board has a real tie: one HNT from Demo A or from Demo D
  // helps Demo B by exactly the same amount.
  const board = W.practiceBoard(), grants = W.PRACTICE.sites.map(s => s.grant);
  const ids = board.sites.map(s => s.id);
  assert.deepEqual(ids, ids.slice().sort());
  const gain = from => {
    const moved = grants.slice(); moved[from]--; moved[1]++;
    return X.continueBoard(board.sites, moved).lateServed - X.continueBoard(board.sites, grants).lateServed;
  };
  assert.ok(gain(0) > 0);
  assert.equal(gain(0), gain(3), 'a true tie between two giving sites');
  for (const turn of [0, 1, 2]) {
    const m = W.bestMove(reorder(board, turn), grants);
    assert.deepEqual(m.board.sites.map(s => s.id), ids, 'worked through in site-ID order');
    assert.deepEqual([m.board.sites[m.best.from].id, m.board.sites[m.best.to].id], [ids[0], ids[1]], 'order ' + turn);
    assert.equal(m.best.gain, gain(0));
  }
  assert.match(built.tieBreak, /Where two one-HNT moves tie/);
  assert.match(built.tieBreak, /lowest site ID/);
});

test('ties between boards go to the earlier round', () => {
  // The same board twice, under two names: its best move ties with itself.
  const first = data.rounds[0], twin = {...first, name: 'Twin of round one'};
  const a = W.build({...data, rounds: [first, twin]}), b = W.build({...data, rounds: [twin, first]});
  assert.equal(a.move.board, first.name);
  assert.equal(b.move.board, twin.name);
  assert.deepEqual({...a.move, board: ''}, {...b.move, board: ''});
  assert.equal(a.move.qualifyingAllBoards, 2 * a.move.qualifying);
  assert.match(built.tieBreak, /earliest round/);
});

// ---------------------------------------------------------------- one HNT

test('one HNT from Quartz to Flint: same first 14 days, five more days for Flint', () => {
  const m = built.move;
  assert.equal(m.board, 'Open field');
  assert.equal(m.qualifying, 36);
  assert.deepEqual([m.from.name, m.from.before, m.from.after], ['Quartz', 2, 1]);
  assert.deepEqual([m.to.name, m.to.before, m.to.after], ['Flint', 3, 4]);
  assert.equal(m.scheduled, 100);
  assert.equal(two(m.paid), '98.50');
  assert.equal(gb(m.firstBytes), '991.94');
  assert.deepEqual(m.online.map(d => d[20]), [2, 2], 'the same count online on day 21');
  assert.deepEqual(m.online[0].slice(0, 14), m.online[1].slice(0, 14));
  assert.deepEqual(m.to.openDays, [15, 20]);
  assert.equal(m.to.openDays[1] - m.to.openDays[0], 5);
  assert.deepEqual(m.from.openDays, [21, 21]);
  assert.deepEqual(m.lateBytes.map(gb), ['272.38', '316.66']);
  assert.equal(gb(m.lateBytes[1] - m.lateBytes[0]), '44.27');
  assert.deepEqual(m.from.cash14.map(two), ['20.24', '18.24']);
  assert.deepEqual(m.to.cash14.map(two), ['1.95', '3.95']);
  assert.deepEqual(m.to.cashDay16.map(two), ['0.97', '2.97']);
  // Flint's own seven days: reported traffic, and which of them it is open for.
  const flint = data.rounds[0].sites.find(s => s.name === 'Flint');
  assert.deepEqual(m.to.lateBytes, flint.bytes.slice(14, 21));
  assert.deepEqual(m.to.open, [[true, false, false, false, false, false, false], [true, true, true, true, true, true, false]]);
  // The whole gain is Flint's traffic on the five extra days.
  assert.equal(sum(m.to.lateBytes.slice(1, 6)), m.lateBytes[1] - m.lateBytes[0]);
});

test('the move is the best of every qualifying one-HNT move, counted again here', () => {
  let all = 0;
  const bests = data.rounds.map(b => {
    const grants = X.plan14(first14(b.sites))['flex+topup'], ref = X.continueBoard(b.sites, grants);
    let count = 0, gain = -1;
    for (let i = 0; i < 20; i++) if (grants[i] > 0) for (let j = 0; j < 20; j++) if (i !== j) {
      const moved = grants.slice(); moved[i]--; moved[j]++;
      const run = X.continueBoard(b.sites, moved);
      if (Math.abs(run.paid - ref.paid) > 1e-8 || run.firstServed !== ref.firstServed || run.rows.some((r, k) => early(r) !== early(ref.rows[k]))) continue;
      count++; gain = Math.max(gain, run.lateServed - ref.lateServed);
    }
    all += count;
    return {name: b.name, count, gain};
  });
  const top = bests.reduce((a, b) => b.gain > a.gain ? b : a);
  assert.equal(top.name, built.move.board);
  assert.equal(top.count, built.move.qualifying);
  assert.equal(top.gain, built.move.lateBytes[1] - built.move.lateBytes[0]);
  assert.equal(all, built.move.qualifyingAllBoards);
});

// ---------------------------------------------------------------- the file

test('dist/weekthree.json is exactly what the generator produces now', () => {
  const file = path.join(__dirname, '..', 'dist', 'weekthree.json');
  assert.ok(fs.existsSync(file), 'run: node research/weekthree.js --write');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), JSON.parse(JSON.stringify(built)));
  assert.equal(fs.readFileSync(file, 'utf8'), W.text(built), 'same bytes, so a stale file cannot hide behind key order');
});

test('the file holds totals, the one named example and the made-up practice board, nothing else', () => {
  assert.deepEqual(Object.keys(built).sort(), ['boards', 'dates', 'model', 'move', 'plans', 'practice', 'sites', 'tieBreak', 'version']);
  assert.equal(built.version, data.version);
  assert.deepEqual(built.dates, data.dates);
  assert.deepEqual(built.model, {reserve: 5, cost: 1.25, fee: 0.1, price: 2, budget: 100, installments: 14, days: 21});
  const text = JSON.stringify(built);
  // No site ID, and no alias other than the two in the example.
  for (const b of data.rounds) for (const s of b.sites) {
    assert.ok(!text.includes('"' + s.id + '"'), 'site ID ' + s.id);
    if (!['Quartz', 'Flint'].includes(s.name)) assert.ok(!text.includes('"' + s.name + '"'), s.name);
  }
  // No per-board series: the three lines are pooled over all six boards.
  for (const p of built.plans) assert.deepEqual(Object.keys(p).sort(), ['daily', 'firstBytes', 'key', 'lateBytes', 'paid', 'scheduled']);
});

// ---------------------------------------------------------------- the practice board

test('the practice board is made up, says so, and shares nothing with the six Challenge boards', () => {
  const P = W.PRACTICE, p = built.practice;
  assert.match(P.label, /made up/i);
  assert.match(P.label, /not Helium data/);
  assert.equal(p.label, P.label, 'the label travels with the numbers into the app');
  assert.equal(p.board, P.name);
  assert.equal(p.sites, P.sites.length);
  // The numbers are written in the generator, under a plain warning.
  const source = fs.readFileSync(path.join(__dirname, '..', 'research', 'weekthree.js'), 'utf8');
  assert.match(source, /MADE UP, NOT HELIUM DATA/);
  for (const s of P.sites) assert.ok(source.includes("name: '" + s.name + "'"), s.name + ' is written in the file');
  // No name, ID or daily figure is shared with any real board.
  const real = data.rounds.flatMap(b => b.sites);
  const lower = v => String(v).toLowerCase();
  const names = new Set([...real.map(s => lower(s.name)), ...data.rounds.map(b => lower(b.name))]);
  const ids = new Set(real.map(s => s.id)), days = new Set(real.flatMap(s => s.bytes));
  assert.ok(!names.has(lower(P.name)), P.name);
  for (const s of P.sites) {
    assert.ok(!names.has(lower(s.name)), s.name + ' is not a Challenge hotspot');
    assert.ok(!ids.has(s.id), s.id + ' is not a Challenge site ID');
    assert.equal(s.gb.length, 21);
    for (const g of s.gb) assert.ok(Number.isInteger(g) && g > 0 && !days.has(g * 1e9), s.name + ' ' + g + ' GB is not a real reading');
    assert.ok(Number.isInteger(s.grant) && s.grant >= 0);
  }
  assert.deepEqual([p.from.name, p.to.name].filter(n => names.has(lower(n))), []);
  // The practice numbers do not depend on the round file at all.
  const other = JSON.parse(JSON.stringify(data));
  for (const b of other.rounds) for (const s of b.sites) s.bytes = s.bytes.slice().reverse();
  assert.deepEqual(W.practice(), JSON.parse(JSON.stringify(p)));
  assert.deepEqual(JSON.parse(JSON.stringify(W.build(other).practice)), JSON.parse(JSON.stringify(p)));
});

// One made-up site, by hand: $5 to start, $1.25 a day, $0.10 per GB, and a
// grant paid at $2 per HNT in 14 equal installments. Closed stays closed.
function byHand(gbPerDay, hnt) {
  let cash = 5, open = 0, cash14 = null, day16 = null;
  for (let d = 0; d < 21; d++) {
    const ready = cash + (d < 14 ? hnt * 2 / 14 : 0);
    if (d === 15) day16 = ready;
    if (ready + 1e-9 < 1.25) break;
    cash = ready - 1.25 + 0.1 * gbPerDay[d];
    open++;
    if (d === 13) cash14 = cash;
  }
  return {open, cash14, day16};
}

test('the practice move: one HNT from Demo A to Demo B, worked out a second way', () => {
  const P = W.PRACTICE, p = built.practice;
  const a = P.sites.find(s => s.name === 'Demo A'), b = P.sites.find(s => s.name === 'Demo B');
  assert.deepEqual([p.from.name, p.from.before, p.from.after], ['Demo A', 4, 3]);
  assert.deepEqual([p.to.name, p.to.before, p.to.after], ['Demo B', 2, 3]);
  // The same kind of facts as the real example, minus the count of moves it was picked from.
  assert.deepEqual(Object.keys(p).sort(), [...Object.keys(built.move).filter(k => !k.startsWith('qualifying')), 'label'].sort());
  assert.deepEqual(Object.keys(p.to).sort(), Object.keys(built.move.to).sort());
  assert.deepEqual(Object.keys(p.from).sort(), Object.keys(built.move.from).sort());
  const before = byHand(b.gb, 2), after = byHand(b.gb, 3);
  assert.deepEqual(p.to.openDays, [before.open, after.open]);
  assert.deepEqual(p.to.openDays, [15, 19]);
  assert.deepEqual(p.to.cash14.map(two), [before.cash14, after.cash14].map(two));
  assert.deepEqual(p.to.cash14.map(two), ['1.60', '3.60']);
  assert.deepEqual(p.to.cashDay16.map(two), [before.day16, after.day16].map(two));
  assert.deepEqual(p.to.cashDay16.map(two), ['0.75', '2.75']);
  assert.deepEqual(p.from.openDays, [byHand(a.gb, 4).open, byHand(a.gb, 3).open]);
  assert.deepEqual(p.from.openDays, [21, 21]);
  assert.deepEqual(p.from.cash14.map(two), ['24.40', '22.40']);
  assert.deepEqual(p.to.lateBytes, b.gb.slice(14).map(g => g * 1e9));
  assert.deepEqual(p.to.open, [[true, false, false, false, false, false, false], [true, true, true, true, true, false, false]]);
  // Days 1-14 are the same either way. The gain is Demo B's four extra days.
  assert.equal(p.scheduled, 10);
  assert.equal(two(p.paid), '9.36');
  assert.equal(gb(p.firstBytes), '551.00');
  assert.deepEqual(p.online[0].slice(0, 14), p.online[1].slice(0, 14));
  assert.deepEqual(p.online.map(d => d[20]), [2, 2], 'the same count online on day 21');
  assert.deepEqual(p.lateBytes.map(gb), ['227.00', '260.00']);
  assert.equal(p.lateBytes[1] - p.lateBytes[0], sum(p.to.lateBytes.slice(1, 5)));
});

test('nothing is read from the game engine that the game does not already use', () => {
  // The generator must not carry its own copy of the cash rules.
  const source = fs.readFileSync(path.join(__dirname, '..', 'research', 'weekthree.js'), 'utf8');
  assert.match(source, /require\('\.\/separation\.js'\)/);
  assert.doesNotMatch(source, /594\.57|7825|2225|2808|2934|44\.27|272\.38|316\.66|'Quartz'|'Flint'|'Open field'/);
});
