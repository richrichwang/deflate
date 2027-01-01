/* The numbers for the app's "What happens after day 14?" replay.

   The game scores a funding plan on days 1 to 14. This file asks what the
   same plans leave behind in days 15 to 21, when no more grants arrive.

     node research/weekthree.js            print the totals and check the file
     node research/weekthree.js --write    rebuild dist/weekthree.json

   It reads dist/rounds.json and nothing else. Every opening, closure and
   dollar comes from the project's own 21-day replay (X.plan14 and
   X.continueBoard in separation.js, which use the game's ledger). There is no
   second copy of the cash rules here.

   HINDSIGHT WARNING. Two of the three plans, and the one-HNT move, are picked
   by looking at days 15 to 21. They are examples that show a limit of a
   14-day score. They are not forecasts and nobody could have chosen them in
   advance. The third plan, the original one, is given days 1 to 14 only and
   never sees week three. The six boards are the teaching boards, also picked
   with hindsight.

   SITE ORDER. Every board is worked through in site-ID order, whatever order
   its sites arrive in. Every tie is broken by a written rule that uses site
   IDs only (see TIE-BREAK below). So the same sites always give the same
   plans, site by site. tests/weekthree.test.js shuffles the sites to check.

   PRACTICE BOARD. The file also carries one small board that is MADE UP, NOT
   HELIUM DATA (see PRACTICE below). The app shows it to every visitor, so
   anyone can see a one-HNT move without being shown a real hotspot. The real
   example is shown only to a player who has already revealed its board.

   Unlike the other research files, this one writes ONE file into dist/, and
   only when asked with --write: the screen needs these totals and must not
   work them out in the browser. tests/weekthree.test.js fails if that file
   and this code ever disagree. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.js');
const X = require('./separation.js');

const FUNDED = L.DAYS, ALL = X.ALL, BUDGET = L.DEFAULTS.budget;
const OUT = path.join(__dirname, '..', 'dist', 'weekthree.json');
const sum = L.sum;

// The same board with its sites in site-ID order. Everything below works on
// this copy, so the order the sites arrive in can never change a result.
// Two sites with one ID would make "site-ID order" unclear, so that is refused.
function inIdOrder(board) {
  const sites = board.sites.slice().sort((a, b) => L.cmp(a.id, b.id));
  if (sites.some((s, i) => i > 0 && s.id === sites[i - 1].id)) throw Error(board.name + ': two sites share one ID');
  return {...board, sites};
}

// Days a site was open. Closed sites stay closed, so this one number is the
// site's whole open-and-closed record: open on days 1..n, closed after.
const openDays = row => row.closed === null ? ALL : row.closed;
const early = row => Math.min(FUNDED, openDays(row));

// True when two replays of one board look the same through day 14: every site
// opened on the same days, the same HNT was paid and the same bytes served.
function sameFirst14(a, b) {
  return Math.abs(a.paid - b.paid) < 1e-8 && a.firstServed === b.firstServed &&
    a.rows.every((r, i) => early(r) === early(b.rows[i]));
}

// ------------------------------------------------------------ three plans

// The restriction, site by site. `ref` is the replay of the original plan.
//   A site that closed in days 1-14 keeps its original grant. No choice.
//   A site still open on day 14 may hold any whole grant that keeps it open
//   on all 14 days. Days 1-14 are then the same whatever it holds.
// Each option also says whether the site is still online on day 21.
function choices(sites, original, ref) {
  return sites.map((s, i) => {
    const at = g => { const r = X.continueBoard([s], [g]).rows[0]; return {grant: g, early: early(r), live: openDays(r) === ALL ? 1 : 0}; };
    if (early(ref.rows[i]) < FUNDED) return [at(original[i])];
    return Array.from({length: BUDGET + 1}, (_, g) => at(g)).filter(o => o.early === FUNDED);
  });
}

// Among every allowed plan that hands out exactly 100 HNT, the one with the
// most sites online on day 21 (sign = 1) or the fewest (sign = -1).
//
// Worked through one site at a time. best[h] is the best count so far with
// exactly h HNT handed out, and took[i][h] remembers what site i was given.
//
// TIE-BREAK. Many plans reach the same count. `options` must be in site-ID
// order (boardPlans sees to that). The plan kept is then fixed by one rule:
//   give the site with the HIGHEST site ID as much HNT as any best plan
//   gives it, then the next highest ID, and so on down.
// How the code does it: when two ways reach the same count with the same HNT
// handed out, the first one found is kept (`count > next[total]`, never >=),
// and the first one found leaves the least for the earlier sites. Reading the
// answer back from the last site then gives the rule above.
// The rule looks at no traffic. So the week-three GB of the two extreme plans
// are examples: another plan with the same count can serve more or less.
function extreme(options, sign) {
  let best = [0];
  const took = [];
  for (const site of options) {
    const next = [], take = [];
    for (let h = 0; h <= BUDGET; h++) {
      if (best[h] === undefined) continue;                      // h HNT cannot be reached exactly
      for (const o of site) {
        const total = h + o.grant;
        if (total > BUDGET) break;                              // options are in rising order of grant
        const count = best[h] + sign * o.live;
        if (next[total] === undefined || count > next[total]) { next[total] = count; take[total] = o.grant; }
      }
    }
    took.push(take);
    best = next;
  }
  if (best[BUDGET] === undefined) throw Error('No allowed plan schedules exactly ' + BUDGET + ' HNT');
  const grants = [];
  let h = BUDGET;
  for (let i = options.length - 1; i >= 0; i--) { grants[i] = took[i][h]; h -= grants[i]; }
  return grants;
}
// The tie rules in plain words. The app prints this text in its notes.
const TIE_BREAK = 'Where two plans tie on the day-21 count, the plan kept gives the most HNT to the site with the highest site ID, then to the next highest, and so on. ' +
  'Where two one-HNT moves tie, the move kept is on the earliest round, takes from the lowest site ID, then gives to the lowest site ID. ' +
  'Traffic plays no part in either rule, so the week-three GB of the fewest and most plans are examples, not limits.';

// One board: the original plan and the two extremes, each replayed for 21 days.
// Everything that comes back is in site-ID order. `ids` lists that order, so
// grants[key][i] is the grant of the site whose ID is ids[i].
function boardPlans(board) {
  const {sites} = inIdOrder(board);
  const first = sites.map(s => ({...s, bytes: s.bytes.slice(0, FUNDED)}));         // all the planner is shown
  const original = X.plan14(first)['flex+topup'];
  const ref = X.continueBoard(sites, original);
  const options = choices(sites, original, ref);
  const grants = {fewest: extreme(options, -1), original, most: extreme(options, 1)};
  const runs = {};
  for (const [key, g] of Object.entries(grants)) {
    const run = X.continueBoard(sites, g);
    if (sum(g) !== BUDGET || !sameFirst14(ref, run)) throw Error(board.name + ': the ' + key + ' plan changes days 1-14');
    runs[key] = run;
  }
  return {name: board.name, ids: sites.map(s => s.id), grants, runs};
}
const KEYS = ['fewest', 'original', 'most'];

// Per-board detail, for the tests. None of this goes into the app's file.
const witness = rounds => rounds.map(boardPlans);

// ------------------------------------------------------------ one HNT

// Every way to move one HNT from one site to another that leaves days 1-14
// exactly as they were. The best is the one that serves the most extra
// traffic in days 15-21.
//
// TIE-BREAK. The board is worked through in site-ID order, and `grants` must
// be in that order too (boardPlans returns them that way). A later move
// replaces the best so far only if its gain is strictly bigger (`>`, never
// >=). So among equal gains the move kept takes from the LOWEST site ID, and
// among those gives to the LOWEST site ID. `from` and `to` in the answer are
// places in the returned board's site list, which is in site-ID order.
function bestMove(given, grants) {
  const board = inIdOrder(given);
  const ref = X.continueBoard(board.sites, grants);
  let count = 0, best = null;
  for (let i = 0; i < grants.length; i++) {
    if (grants[i] === 0) continue;
    for (let j = 0; j < grants.length; j++) {
      if (i === j) continue;
      const moved = grants.slice();
      moved[i]--; moved[j]++;
      const run = X.continueBoard(board.sites, moved);
      if (!sameFirst14(ref, run)) continue;
      count++;
      const gain = run.lateServed - ref.lateServed;
      if (!best || gain > best.gain) best = {gain, from: i, to: j, moved, run};
    }
  }
  return {board, grants, ref, count, best};
}

// What the screen shows about one of the two sites in the move.
function moveSite(m, i) {
  const s = m.board.sites[i], rows = [m.ref.rows[i], m.best.run.rows[i]];
  return {name: s.name, before: m.grants[i], after: m.best.moved[i], openDays: rows.map(openDays), cash14: rows.map(r => r.cash14)};
}

// Everything the screen says about one move: the board's totals before and
// after, the giving site, and the receiving site's seven unfunded days.
// The real example and the practice board both go through here, so the two
// always have the same shape.
function moveFacts(m) {
  const to = moveSite(m, m.best.to), tail = m.board.sites[m.best.to].bytes.slice(FUNDED, ALL);
  // The receiving site's week: its traffic, the days it is open, and the cash
  // it holds on the morning of day 16 (day 15 is one more day of the same
  // ledger, with no installment).
  to.lateBytes = tail;
  to.open = to.openDays.map(n => tail.map((_, d) => FUNDED + d < n));
  to.cashDay16 = to.cash14.map(cash => L.carryOn({cash, closed: null, offset: FUNDED}, tail.slice(0, 1), L.DEFAULTS.cost, 0).cash);
  return {board: m.board.name, sites: m.board.sites.length,
    scheduled: m.ref.scheduled, paid: m.ref.paid, firstBytes: m.ref.firstServed,
    lateBytes: [m.ref.lateServed, m.best.run.lateServed], online: [m.ref.daily, m.best.run.daily],
    from: moveSite(m, m.best.from), to};
}

// ------------------------------------------------------------ the practice board

// MADE UP, NOT HELIUM DATA.
//
// Every number below was typed in by hand to make a small, clear example.
// None of it was measured, and none of it comes from the round file. The
// names are not the names of any hotspot on the six Challenge boards
// (practice() checks that when it is given the real boards). The app shows
// this board to everyone, including players who have not revealed week three
// yet, so it must never borrow anything from a real board.
//
//   gb     made-up traffic, in whole GB, for days 1 to 21
//   grant  made-up grant, in whole HNT
//
// What it is built to show, under the same cash rules as the real boards:
//   Demo A has cash to spare. Demo B runs out on the morning of day 16.
//   Move one HNT from Demo A to Demo B. Days 1-14 do not change at all.
//   Demo B then stays open 4 more days, and the day-21 count is the same.
const PRACTICE = Object.freeze({
  label: 'Made up, not Helium data',
  name: 'Practice board',
  sites: Object.freeze([
    {id: 'practice-1', name: 'Demo A', grant: 4, gb: [20, 22, 19, 21, 23, 20, 18, 22, 21, 20, 19, 23, 21, 20, 21, 22, 20, 19, 23, 21, 20]},
    {id: 'practice-2', name: 'Demo B', grant: 2, gb: [7, 8, 6, 7, 9, 7, 6, 8, 7, 7, 6, 8, 7, 8, 4, 9, 8, 7, 9, 6, 5]},
    {id: 'practice-3', name: 'Demo C', grant: 1, gb: [1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 2, 1, 1, 1, 1]},
    {id: 'practice-4', name: 'Demo D', grant: 3, gb: [11, 12, 10, 11, 13, 11, 10, 12, 11, 11, 10, 12, 11, 11, 11, 12, 10, 11, 12, 11, 10]},
  ]),
  move: Object.freeze({from: 'practice-1', to: 'practice-2'}),     // one HNT from Demo A to Demo B
});

// The practice sites as a board the replay can run: GB turned into bytes.
const practiceBoard = () => inIdOrder({name: PRACTICE.name, sites: PRACTICE.sites.map(s => ({id: s.id, name: s.name, bytes: s.gb.map(g => g * 1e9)}))});

// The practice move, replayed with the project's own 21-day ledger. `rounds`
// is optional: when the real boards are given, any name or ID shared with
// them stops the build.
function practice(rounds = []) {
  const board = practiceBoard(), grants = PRACTICE.sites.map(s => s.grant);       // PRACTICE.sites is written in site-ID order
  const plain = v => String(v).trim().toLowerCase();
  const taken = new Set(rounds.flatMap(b => [plain(b.name), ...b.sites.flatMap(s => [plain(s.name), plain(s.id)])]));
  for (const word of [PRACTICE.name, ...PRACTICE.sites.flatMap(s => [s.name, s.id])])
    if (taken.has(plain(word))) throw Error('The practice board must not reuse "' + word + '" from a real board');
  const at = id => board.sites.findIndex(s => s.id === id), from = at(PRACTICE.move.from), to = at(PRACTICE.move.to);
  const moved = grants.slice();
  moved[from]--; moved[to]++;
  const ref = X.continueBoard(board.sites, grants), run = X.continueBoard(board.sites, moved);
  // It has to teach the same thing as the real example, or it is refused here.
  if (!sameFirst14(ref, run)) throw Error('The practice move must leave days 1-14 unchanged');
  if (openDays(ref.rows[to]) !== FUNDED + 1 || openDays(run.rows[to]) <= FUNDED + 1) throw Error('The practice site must first close on day ' + (FUNDED + 2) + ' and gain days from the move');
  if (ref.daily[ALL - 1] !== run.daily[ALL - 1]) throw Error('The practice move must leave the day-' + ALL + ' count unchanged');
  return {label: PRACTICE.label, ...moveFacts({board, grants, ref, best: {from, to, moved, run}})};
}

// ------------------------------------------------------------ the app's file

function build(data) {
  const rounds = data.rounds.map(inIdOrder);                    // site-ID order, whatever order the file is in
  const boards = witness(rounds);
  const plans = KEYS.map(key => {
    const runs = boards.map(b => b.runs[key]);
    return {key, scheduled: sum(runs.map(r => r.scheduled)), paid: sum(runs.map(r => r.paid)),
      firstBytes: sum(runs.map(r => r.firstServed)), lateBytes: sum(runs.map(r => r.lateServed)),
      daily: runs[0].daily.map((_, d) => sum(runs.map(r => r.daily[d])))};
  });

  // The single best one-HNT move on any board. TIE-BREAK between boards: a
  // later board replaces an earlier one only if its gain is strictly bigger,
  // so the earlier round in the round file wins a tie.
  const moves = boards.map((b, k) => bestMove(rounds[k], b.grants.original));
  const m = moves.reduce((a, b) => b.best && (!a.best || b.best.gain > a.best.gain) ? b : a);
  if (!m.best) throw Error('No one-HNT move leaves days 1-14 unchanged');
  const {board, sites, ...move} = moveFacts(m);

  return {
    version: data.version, dates: data.dates,
    model: {reserve: L.S.model.reserve, cost: L.DEFAULTS.cost, fee: L.S.model.fee, price: L.DEFAULTS.price, budget: BUDGET, installments: FUNDED, days: ALL},
    boards: boards.length, sites: sum(data.rounds.map(b => b.sites.length)),
    plans, tieBreak: TIE_BREAK,
    // One real hotspot's week three. The app may show this only to a player
    // who has already revealed week three on this board.
    move: {board, sites, qualifying: m.count, qualifyingAllBoards: sum(moves.map(x => x.count)), ...move},
    // Made up, not Helium data. Safe to show to anyone.
    practice: practice(data.rounds),
  };
}
// The exact text of the file. One fixed layout, so the test can compare bytes.
const text = built => JSON.stringify(built, null, 1) + '\n';

if (require.main === module) {
  const built = build(require('../dist/rounds.json'));
  const gb = b => (b / 1e9).toFixed(2);
  for (const p of built.plans)
    console.log(p.key.padEnd(9), 'scheduled', p.scheduled, 'paid', p.paid.toFixed(2), 'days 1-14', gb(p.firstBytes), 'GB',
      '| online day 14:', p.daily[FUNDED - 1], 'day 21:', p.daily[ALL - 1], '| days 15-21', gb(p.lateBytes), 'GB');
  const m = built.move;
  console.log(m.board + ':', m.from.name, m.from.before + '→' + m.from.after + ',', m.to.name, m.to.before + '→' + m.to.after,
    '| best of', m.qualifying, 'moves here,', m.qualifyingAllBoards, 'on all boards | days 15-21', gb(m.lateBytes[0]), '→', gb(m.lateBytes[1]), 'GB');
  const p = built.practice;
  console.log(p.board + ' (' + p.label + '):', p.from.name, p.from.before + '→' + p.from.after + ',', p.to.name, p.to.before + '→' + p.to.after,
    '| days 15-21', gb(p.lateBytes[0]), '→', gb(p.lateBytes[1]), 'GB');
  if (process.argv.includes('--write')) { fs.writeFileSync(OUT, text(built)); console.log('Wrote', path.relative(process.cwd(), OUT)); }
  else {
    const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text(built);
    console.log(same ? 'dist/weekthree.json matches.' : 'dist/weekthree.json is missing or out of date. Run again with --write.');
    if (!same) process.exitCode = 1;
  }
}

module.exports = {KEYS, TIE_BREAK, PRACTICE, openDays, early, sameFirst14, inIdOrder, choices, extreme, boardPlans, witness, bestMove, moveFacts,
  practiceBoard, practice, build, text};
