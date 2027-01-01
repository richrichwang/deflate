#!/usr/bin/env node
/* Development-only timing and eligibility counts. Facts about the data, not results.

     node research/qa.js --panel .cache/qa/panel-dev.json [--out research/reports/2026-12-30-development-qa]

   For each of the 17 development decision dates (research/calendar.js
   MANIFEST) it asks: how many sites could a decision have used, and why were
   the others lost? It asks twice, once under each clock:
     buffer 0   history runs to the day before the decision (protocol 1.0)
     buffer 1   history runs to two days before (the proposed amendment)

   What it does NOT do: it makes no funding plan, scores no outcome, and
   prints no traffic total and no site name. It refuses a panel that reaches
   the reserved days. Counts only. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const W = require('./walkforward.js'), C = require('./calendar.js');
const RESERVED_FROM = C.RESERVED.decisions[0];

function run(panel) {
  if (panel.days.some(d => d >= RESERVED_FROM)) throw Error('This panel reaches the reserved days (from ' + RESERVED_FROM + '). Nothing was counted.');
  const n = panel.days.length, lag = {sameMorning: 0, oneMorningLate: 0, twoMorningsLate: 0, later: 0};
  let reports = 0, corrections = 0;
  for (const s of panel.sites) {
    corrections += s.earlier.length;
    s.bytes.forEach((v, d) => { if (v === null) return; reports++; const late = s.arrived[d] - (d + 1); lag[late <= 0 ? 'sameMorning' : late === 1 ? 'oneMorningLate' : late === 2 ? 'twoMorningsLate' : 'later']++; });
  }
  // Of the reports that exist in the end for a day, how many were visible at midnight starting day t?
  const visible = (d, t) => { let all = 0, seen = 0; for (const s of panel.sites) if (s.bytes[d] !== null) { all++; if (W.firstVisible(s)[d] <= t) seen++; } return {reports: all, visible: seen}; };
  const dates = C.MANIFEST.development.map(date => {
    const t = panel.days.indexOf(date);
    if (t < 0) throw Error('Decision date ' + date + ' is not in the panel');
    const clock = buffer => {
      // policies: [] means no plan is made. Only the cohort and its counts are built.
      const d = W.decide(panel, t, {...W.PROTOCOL, policies: [], buffer}), x = d.diagnostics;
      return {lastHistoryDay: d.lastHistoryDay, skipped: d.skipped || null, verifiedDays: x.verifiedDays, sitesWithAnyReport: x.known, completeInWindow: x.completeInWindow, eligible: x.eligible,
        lostMissingDays: x.lost.missingDays, lostOnlyNewestDayMissing: x.lost.onlyNewestDayMissing, lostNoTraffic: x.lost.noTraffic, reportedInTheEndButNotInTime: d.unseen.notYetVisible,
        disjointBoardsOf20Possible: Math.floor(x.eligible / W.PROTOCOL.boardSize), boardsDrawn: x.boards, usableWeeksMin: x.usableWeeks.length ? Math.min(...x.usableWeeks) : null, usableWeeksMax: x.usableWeeks.length ? Math.max(...x.usableWeeks) : null};
    };
    return {date, exposed: C.MANIFEST.exposed.includes(date), firstDayNeeded: {buffer0: C.requiredFrom(date, {buffer: 0}), buffer1: C.requiredFrom(date, {buffer: 1})},
      dayBefore: visible(t - 1, t), twoDaysBefore: visible(t - 2, t), buffer0: clock(0), buffer1: clock(1)};
  });
  return {report: 'signal-development-qa', kind: panel.kind, availability: panel.availability, range: [panel.days[0], panel.days[n - 1]], days: n, daysWithoutUsageSource: panel.source.filter(ok => !ok).length,
    daysWithoutPaymentSource: panel.days.filter((_, d) => !panel.rewards[d]), sites: panel.sites.length, reports, earlierVersionsKept: corrections,
    arrival: {note: 'Mornings between the end of a report\'s day and the first midnight at or after Helium received it. "sameMorning" means it was in by the midnight that ends its own day.', ...lag},
    dates, notScored: 'No plan was made and no outcome was scored.'};
}

function markdown(r) {
  const row = c => '| ' + c.join(' | ') + ' |', pct = (a, b) => b ? (100 * a / b).toFixed(2) + '%' : '–';
  const out = ['# Development-only timing and eligibility counts', '',
    'Range ' + r.range.join(' to ') + ' (' + r.days + ' days, ' + r.daysWithoutUsageSource + ' without a usage source; no payment source on: ' + (r.daysWithoutPaymentSource.join(', ') || 'none') + '). ' +
    r.sites.toLocaleString('en-US') + ' sites, ' + r.reports.toLocaleString('en-US') + ' site-days with a report. Site-days whose amount changed from one midnight to a later one: ' + r.earlierVersionsKept.toLocaleString('en-US') + '.',
    'Arrival times are when Helium RECEIVED a report, not when it was published. ' + r.notScored + ' The reserved days are not in the panel.', '',
    '## When reports arrive', '', r.arrival.note, '',
    row(['In by the midnight ending its own day', 'One midnight later', 'Two midnights later', 'Later still']), row(['---', '---', '---', '---']),
    row(['sameMorning', 'oneMorningLate', 'twoMorningsLate', 'later'].map(k => r.arrival[k].toLocaleString('en-US') + ' (' + pct(r.arrival[k], r.reports) + ')')), '',
    '## What each decision date had to work with', '',
    'A decision is made at 00:00 UTC on its date. "Day before visible" is the share of that day\'s reports (as finally known) that had arrived by then.', '',
    row(['Decision date', 'Day before visible', 'Two days before visible', 'Clock', 'History ends', 'Sites with any report', 'All 14 days', 'Eligible', 'Lost: a day missing', '…only the newest day', 'Lost: no traffic', 'Reported in the end, not in time', 'Boards of 20 possible', 'Usable weeks (min–max over 10 boards)', 'Outcome']),
    row(Array(15).fill('---'))];
  for (const d of r.dates) for (const [name, c] of [['buffer 0 (protocol 1.0)', d.buffer0], ['buffer 1 (proposed)', d.buffer1]])
    out.push(row([d.date + (d.exposed ? ' (exposed)' : ''), pct(d.dayBefore.visible, d.dayBefore.reports), pct(d.twoDaysBefore.visible, d.twoDaysBefore.reports), name, c.lastHistoryDay, c.sitesWithAnyReport, c.completeInWindow, c.eligible,
      c.lostMissingDays, c.lostOnlyNewestDayMissing, c.lostNoTraffic, c.reportedInTheEndButNotInTime, c.disjointBoardsOf20Possible, c.usableWeeksMin === null ? '–' : c.usableWeeksMin + '–' + c.usableWeeksMax, c.skipped || 'cohort formed']));
  return out.join('\n') + '\n';
}

if (require.main === module) {
  try {
    const argv = process.argv.slice(2), at = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
    if (!at('--panel')) throw Error('Give --panel, a private panel exported by pipeline/panel.py');
    const r = run(W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(at('--panel')), 'utf8'))));
    if (at('--out')) { fs.writeFileSync(at('--out') + '.json', JSON.stringify(r) + '\n'); fs.writeFileSync(at('--out') + '.md', markdown(r)); console.log('Wrote ' + at('--out') + '.json and .md'); }
    else console.log(markdown(r));
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {run, markdown};
