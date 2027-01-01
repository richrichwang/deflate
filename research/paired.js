/* The one paired comparison. Development runs, rehearsals and the reserved
   run all add up "candidate minus equal shares" here and nowhere else.

   Pure arithmetic. This file reads no data, checks no permission and knows
   nothing about Helium. The caller must already have checked the approval,
   where the data came from, the order of events and who is on each board.

   Adapted from the independent reviewer's reference (review of 2026-12-30),
   with the budget and the calendar passed in so one function serves both the
   development dates and the reserved dates.

   Rules, all of them:
     - Bytes are whole numbers and are added exactly (BigInt). GB is for display.
     - A date is "ahead" when its POOLED bytes are above zero. A small board
       that gains a lot in percent does not outvote a large board that loses
       more bytes. A tie is not a win.
     - Every expected board must come back exactly once, scored, with both
       plans scheduling exactly the budget. Anything else: no verdict, and no
       number at all. */
'use strict';

const deny = reason => ({state: 'no verdict', reason});
const total = list => list.reduce((a, b) => a + b, 0n);
const whole = n => Number.isSafeInteger(n) && n >= 0;
const key = (date, board) => JSON.stringify([date, board]);

// Exact sum of (candidate - baseline) over a list of pairs of whole byte counts.
// The two summaries use this, so a date win means the same thing everywhere.
const pooled = pairs => total(pairs.map(([a, b]) => BigInt(a) - BigInt(b)));
const sign = v => v > 0n ? 1 : v < 0n ? -1 : 0;
const gb = v => Number(v) / 1e9;                       // display only

// rows      one per board: {date, board, state, candidateHnt, equalHnt, candidateBytes, equalBytes, carryCandidateBytes, carryEqualBytes}
// expected  the manifest, written down before any outcome was read: [{date, board}]
// A board's identifier stands for its date, its ordered sites and its frozen plans.
function paired(rows, expected, {budget = 100} = {}) {
  if (!Array.isArray(rows) || !Array.isArray(expected) || rows.length !== expected.length) return deny('different number of results and expected boards');
  const want = new Set(), got = new Set(), byDate = new Map();
  for (const x of expected) {
    if (!x || !/^\d{4}-\d\d-\d\d$/.test(x.date) || typeof x.board !== 'string' || !x.board) return deny('bad manifest entry');
    const k = key(x.date, x.board);
    if (want.has(k)) return deny('duplicate board in manifest');
    want.add(k);
    if (!byDate.has(x.date)) byDate.set(x.date, {n: 0, primary: 0n, carry: 0n});
  }
  for (const r of rows) {
    if (!r || !want.has(key(r.date, r.board)) || got.has(key(r.date, r.board))) return deny('wrong board or duplicate result');
    if (r.state !== 'scored' || r.candidateHnt !== budget || r.equalHnt !== budget) return deny('failed pair or incorrect scheduled budget');
    if (![r.candidateBytes, r.equalBytes, r.carryCandidateBytes, r.carryEqualBytes].every(whole)) return deny('invalid or missing byte count');
    got.add(key(r.date, r.board));
    const d = byDate.get(r.date);
    d.n++;
    d.primary += BigInt(r.candidateBytes) - BigInt(r.equalBytes);
    d.carry += BigInt(r.carryCandidateBytes) - BigInt(r.carryEqualBytes);
  }
  if (!byDate.size) return deny('empty block');
  const dates = [...byDate.keys()].sort(), periods = dates.map(d => byDate.get(d));
  const all = total(periods.map(d => d.primary)), carry = total(periods.map(d => d.carry));
  return {state: 'complete', pooledBytes: String(all), carryBytes: String(carry),
    datesAhead: periods.filter(d => d.primary > 0n).length, datesBehind: periods.filter(d => d.primary < 0n).length, datesLevel: periods.filter(d => d.primary === 0n).length,
    byDate: dates.map((date, i) => ({date, boards: periods[i].n, bytes: String(periods[i].primary), carryBytes: String(periods[i].carry), withoutBytes: String(all - periods[i].primary)}))};
}

// The same arithmetic on a list of dates written down in advance, each with a
// fixed number of boards. Used for the development dates. It gives totals and
// date counts and NO label: "supported" is a word for the reserved block only.
function block(rows, expected, {dates, boardsPerDate, budget = 100} = {}) {
  if (!Array.isArray(dates) || !dates.length || !Number.isSafeInteger(boardsPerDate) || boardsPerDate < 1) return deny('the dates and boards per date must be written down first');
  if (!Array.isArray(expected) || expected.length !== dates.length * boardsPerDate || !dates.every(d => expected.filter(b => b && b.date === d).length === boardsPerDate))
    return deny('require every named date with ' + boardsPerDate + ' boards each');
  return paired(rows, expected, {budget});
}

// The reserved decision rule, adopted by Richard on 2026-12-30 (amendment
// question 7). All four must hold, each strictly:
//   primary            the pooled sum of extra bytes is above zero
//   fourWins           at least four of the five dates are above zero
//   everyLeaveOneOut   the sum stays above zero with any one date removed
//   carry              the pooled sum is above zero when a missing report is
//                      filled with the same weekday from before the decision
// A pass means "supported on these five dates under these assumptions". It is
// a rule for describing five dates. It cannot show that one plan is better in
// general.
const DATES = Object.freeze(['2026-10-05', '2026-10-19', '2026-11-02', '2026-11-16', '2026-11-30']);
const SUPPORTED = 'supported on these five dates', NOT = 'not supported';
function reservedDecision(rows, expected, {budget = 100} = {}) {
  const p = block(rows, expected, {dates: DATES, boardsPerDate: 10, budget});
  if (p.state !== 'complete') return p.reason && p.reason.startsWith('require every named date') ? deny('require the five named dates and ten boards each') : p;
  if (p.byDate.length !== DATES.length) return deny('require the five named dates and ten boards each');
  const tests = {primary: BigInt(p.pooledBytes) > 0n, fourWins: p.datesAhead >= 4, everyLeaveOneOut: p.byDate.every(d => BigInt(d.withoutBytes) > 0n), carry: BigInt(p.carryBytes) > 0n};
  return {...p, state: Object.values(tests).every(Boolean) ? SUPPORTED : NOT, tests};
}

module.exports = {DATES, SUPPORTED, NOT, pooled, sign, gb, paired, block, reservedDecision};
