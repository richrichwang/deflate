/* Which 14-day windows a history pull could really give us.

     node research/calendar.js
     node research/calendar.js --last 2026-12-27 --missing 2026-05-02
     node research/calendar.js --measured          the range the pilot found

   Date arithmetic only. It reads no data and downloads nothing. A day listed
   under `missing` is a day ASSUMED to have no usage partition: only the source
   can confirm it. Until it does, the counts below are upper bounds. */
'use strict';

const DAY = 86400000;
const iso = t => new Date(t).toISOString().slice(0, 10);
const at = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d + 'T00:00:00Z'))) throw Error('Dates are YYYY-MM-DD'); return Date.parse(d + 'T00:00:00Z'); };
const add = (d, n) => iso(at(d) + n * DAY);
const inside = (d, a, z) => d >= a && d <= z;
const touches = (a, z, x, y) => a <= y && x <= z;

// Written down before any history exists on this computer.
const PLAN = Object.freeze({
  first: '2025-12-01',        // first day of daily usage in the catalog
  last: '2026-09-30',         // last day of the pull proposed earlier
  lookback: 56,               // days of history each decision may resample
  window: 14,                 // days scored after each decision
  follow: 7,                  // extra days for the 21-day persistence endpoint
  settle: 3,                  // days allowed for late reports before a window is read
  missing: ['2026-05-02'],    // suspected, NOT confirmed
  // Days the project has already looked at. Nothing here can be a clean test.
  seen: [{from: '2026-09-07', to: '2026-09-20', why: 'the 14 visible days of the six teaching boards'},
         {from: '2026-09-21', to: '2026-09-27', why: 'the held-out week, opened by the teaching diagnostic'}],
});

// What the two-day pilot measured on 2026-12-29, from the pinned snapshots'
// own metadata: daily usage starts on 2025-12-05, not December 1, and May 2
// has usage after all. Development windows are stepped back from the reserved
// block, so the last one ends the day before its first decision. Their first
// lookback day is 2025-12-15. Days inside the span can still be missing: only
// a metadata listing of every day can settle that.
const MEASURED = Object.freeze({...PLAN, usageFrom: '2025-12-05', first: '2025-12-15', last: '2026-10-04', missing: Object.freeze([]), confirmed: true,
  basis: 'pilot probe of the pinned snapshots, 2026-12-29'});
// The reserved evaluation block, approved 2026-12-29. See protocol.json.
const RESERVED = Object.freeze({decisions: Object.freeze(['2026-10-05', '2026-10-19', '2026-11-02', '2026-11-16', '2026-11-30']),
  scoredThrough: '2026-12-13', persistenceThrough: '2026-12-20', independent: Object.freeze(['2026-10-05', '2026-11-02', '2026-11-30'])});

// THE ONE LIST OF DECISION DATES. The harness, the protocol and the calendar
// table all read this. Nothing steps through a panel to find its own dates on
// real history, and no date is ever replaced by another.
//   development  17 dates, 14 days apart, from 2026-02-09
//   exposed      the two of them whose scored days the project has already
//                looked at (the teaching boards and their held-out week)
//   reserved     the five sealed decisions
//   independent  the three whose 21-day follow-ups do not overlap
const MANIFEST = Object.freeze({
  development: Object.freeze(Array.from({length: 17}, (_, i) => add('2026-02-09', 14 * i))),
  exposed: Object.freeze(['2026-09-07', '2026-09-21']),
  // THE DEVELOPMENT ALLOWLIST (Richard, 2026-12-30): the fifteen dates from
  // 2026-02-09 to 2026-08-24. The two exposed dates are not on it and are not
  // scored in a second list either.
  primary: Object.freeze(Array.from({length: 15}, (_, i) => add('2026-02-09', 14 * i))),
  // The 21-day follow-up of 2026-08-24 runs into September 7-13, the first
  // week of the teaching boards, which the project has seen. Its day-21
  // figures are flagged and left out of the clean persistence subset.
  followUpTouchesSeen: Object.freeze(['2026-08-24']),
  reserved: RESERVED.decisions, independent: RESERVED.independent,
  secondary: Object.freeze(RESERVED.independent.map(d => Object.freeze({decision: d, funded: Object.freeze([d, add(d, 13)]), followUp: Object.freeze([add(d, 14), add(d, 20)])}))),
});
// The first day a decision on `date` reads: eight weekday-aligned weeks back
// from its last usable day. One buffer day moves it one day earlier.
const requiredFrom = (date, {lookback = PLAN.lookback, buffer = 0} = {}) => add(date, -(lookback + buffer));

// What one missing usage day would cost, tried at every day of the plan.
function fragility(plan = MEASURED) {
  const base = calendar(plan).counts, worst = {harness: 0, strict: 0}, tally = {harness: {}, strict: {}};
  for (let d = plan.first; d <= plan.last; d = add(d, 1)) {
    const c = calendar({...plan, missing: [d]}).counts;
    for (const [k, key] of [['harness', 'usableHarness'], ['strict', 'usableStrict']]) { const lost = base[key] - c[key]; worst[k] = Math.max(worst[k], lost); tally[k][lost] = (tally[k][lost] || 0) + 1; }
  }
  return {usableWithNoneMissing: base.usableHarness, mostLostToOneMissingDay: worst, daysByWindowsLost: tally};
}

function calendar(plan = PLAN) {
  const windows = [];
  for (let n = 1, decision = add(plan.first, plan.lookback); add(decision, plan.window - 1) <= plan.last; n++, decision = add(decision, plan.window)) {
    const look = [add(decision, -plan.lookback), add(decision, -1)], recent = [add(decision, -plan.window), add(decision, -1)];
    const score = [decision, add(decision, plan.window - 1)], after = [add(decision, plan.window), add(decision, plan.window + plan.follow - 1)];
    const hit = r => plan.missing.filter(d => inside(d, r[0], r[1]));
    const seen = plan.seen.filter(s => touches(score[0], score[1], s.from, s.to));
    const w = {n, decision, lookback: look, score, continuation: after, readFrom: add(score[1], plan.settle + 1),
      scoreMissing: hit(score), recentMissing: hit(recent), lookbackMissing: hit(look),
      continuationMissing: hit(after), continuationKnown: after[1] <= plan.last, continuationSeen: plan.seen.some(s => touches(after[0], after[1], s.from, s.to)),
      seen: seen.map(s => s.why),
      // The 56 days behind this decision are the scoring days of earlier windows.
      trainsOn: windows.filter(p => touches(look[0], look[1], p.score[0], p.score[1])).map(p => p.n)};
    // The harness as written: no decision if the last 14 days have a gap, no
    // score if the scored days have one. An older gap only removes that week
    // from the weeks it resamples.
    w.harness = seen.length ? 'already seen' : w.scoreMissing.length ? 'not scoreable' : w.recentMissing.length ? 'no decision' : 'usable';
    // The strict reading: every day of the 56-day lookback must be present too.
    w.strict = w.harness !== 'usable' ? w.harness : w.lookbackMissing.length ? 'lookback incomplete' : 'usable';
    windows.push(w);
  }
  const count = (key, v) => windows.filter(w => w[key] === v).length;
  // The persistence endpoint needs 21 days. Fourteen-day steps would let one
  // window's last week be the next window's first, so it gets its own steps.
  const long = [];
  for (let decision = add(plan.first, plan.lookback); add(decision, plan.window + plan.follow - 1) <= plan.last; decision = add(decision, plan.window + plan.follow)) {
    const span = [decision, add(decision, plan.window + plan.follow - 1)];
    long.push({decision, span, missing: plan.missing.filter(d => inside(d, span[0], span[1])), seen: plan.seen.some(s => touches(span[0], span[1], s.from, s.to))});
  }
  return {plan, windows, long,
    counts: {windows: windows.length, alreadySeen: count('harness', 'already seen'), notScoreable: count('harness', 'not scoreable'), noDecision: count('harness', 'no decision'),
      usableHarness: count('harness', 'usable'), usableStrict: count('strict', 'usable'), lookbackIncomplete: count('strict', 'lookback incomplete'),
      shortLookback: windows.filter(w => w.harness === 'usable' && w.lookbackMissing.length).length,
      longPeriods: long.length, longUsable: long.filter(p => !p.missing.length && !p.seen).length}};
}

// A block nobody has looked at, for the one final test. It starts after the
// last day already seen and keeps the same 14-day steps.
function untouched(plan = PLAN, today = null, steps = 5) {
  const lastSeen = plan.seen.map(s => s.to).sort().pop();
  let decision = add(plan.first, plan.lookback);
  while (decision <= lastSeen) decision = add(decision, plan.window);
  const out = [];
  for (let i = 0; i < steps; i++, decision = add(decision, plan.window)) {
    const score = [decision, add(decision, plan.window - 1)], after = add(decision, plan.window + plan.follow - 1), readFrom = add(after, plan.settle + 1);
    out.push({decision, lookback: [add(decision, -plan.lookback), add(decision, -1)], score, continuationTo: after, readFrom, finished: today ? readFrom <= today : null});
  }
  return out;
}

function text(c) {
  const row = cells => '| ' + cells.join(' | ') + ' |', span = r => r[0] + ' to ' + r[1];
  const lines = ['Pull ' + c.plan.first + ' to ' + c.plan.last + '. Lookback ' + c.plan.lookback + ' days, windows of ' + c.plan.window + ' days.',
    (c.plan.confirmed ? 'Missing usage days, confirmed by listing every day: ' : 'Assumed missing usage days (unconfirmed): ') + (c.plan.missing.join(', ') || 'none') + '.', '',
    row(['#', 'Decision', 'Scored', 'Read from', 'As the harness runs', 'If the lookback must be complete', 'Notes']), row(Array(7).fill('---'))];
  for (const w of c.windows) {
    const notes = [];
    if (w.scoreMissing.length) notes.push('scored days include ' + w.scoreMissing.join(', '));
    else if (w.recentMissing.length) notes.push('last 14 days include ' + w.recentMissing.join(', '));
    else if (w.lookbackMissing.length) notes.push('lookback includes ' + w.lookbackMissing.join(', ') + ': one fewer week to resample');
    if (w.seen.length) notes.push(w.seen.join('; '));
    if (w.continuationSeen && !w.seen.length) notes.push('21-day follow-up runs into days already seen');
    if (!w.continuationKnown) notes.push('21-day follow-up ends after the pull');
    lines.push(row([w.n, w.decision, span(w.score), w.readFrom, w.harness, w.strict, notes.join('. ') || '–']));
  }
  const k = c.counts;
  lines.push('', k.windows + ' windows fit. ' + k.alreadySeen + ' already seen, ' + k.notScoreable + ' not scoreable, ' + k.noDecision + ' without a decision.',
    'Usable as the harness runs: ' + k.usableHarness + ' (of which ' + k.shortLookback + ' resample one week fewer). Usable if the whole lookback must be complete: ' + k.usableStrict + '.',
    'Separate 21-day periods for the persistence endpoint: ' + k.longPeriods + ' fit, ' + k.longUsable + ' usable.',
    'These are upper bounds until the source confirms which days exist.');
  return lines.join('\n');
}

if (require.main === module) {
  const argv = process.argv.slice(2), plan = {...PLAN};
  try {
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] === '--measured') Object.assign(plan, MEASURED, {missing: [...MEASURED.missing]});
      else if (argv[i] === '--first') plan.first = argv[++i];
      else if (argv[i] === '--last') plan.last = argv[++i];
      else if (argv[i] === '--missing') plan.missing = argv[++i].split(',').filter(Boolean);
      else throw Error('Unknown option ' + argv[i]);
    }
    [plan.first, plan.last, ...plan.missing].forEach(at);
    console.log(text(calendar(plan)));
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {PLAN, MEASURED, RESERVED, MANIFEST, requiredFrom, add, calendar, fragility, untouched, text};
