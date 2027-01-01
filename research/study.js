#!/usr/bin/env node
/* The follow-up study: one command, one dated report.

     node research/study.js                 every part
     node research/study.js separation      one part: separation | design | gaps | calendar
     node research/study.js gaps --panel .cache/panel.json --run-on-history

   Reads dist/rounds.json and, if asked, a private panel. Downloads nothing.
   Writes research/reports/<date>-study.json and .md: totals only. The earlier
   validation report is written by run.js and is not touched from here. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const L = require('./lib.js'), X = require('./separation.js'), W = require('./walkforward.js'), F = require('./fixtures.js');
const G = require('./gaps.js'), C = require('./calendar.js'), Price = require('./price.js'), E = require('./evaluate.js');

const ROOT = path.resolve(__dirname, '..'), PARTS = ['separation', 'design', 'gaps', 'calendar', 'pilot'];
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');
const SOURCES = ['dist/engine.js', 'dist/planner.js', 'dist/rounds.json', ...['lib', 'price', 'separation', 'walkforward', 'fixtures', 'gaps', 'calendar', 'evaluate'].map(f => 'research/' + f + '.js'), 'research/protocol.json'];

function args(argv) {
  const out = {parts: [], date: new Date().toISOString().slice(0, 10), out: path.join(__dirname, 'reports'), panel: null, runOnHistory: false, write: true, force: false};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (PARTS.includes(a)) out.parts.push(a);
    else if (a === '--panel') out.panel = argv[++i];
    else if (a === '--date') out.date = argv[++i];
    else if (a === '--out') out.out = path.resolve(argv[++i]);
    else if (a === '--run-on-history') out.runOnHistory = true;
    else if (a === '--no-write') out.write = false;
    else if (a === '--force') out.force = true;
    else throw Error('Unknown option ' + a);
  }
  if (!out.parts.length) out.parts = [...PARTS];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date)) throw Error('--date takes YYYY-MM-DD');
  return out;
}

// Totals from the pipeline's own summaries, if they exist. No hotspot key is in any of them.
function sourceFacts() {
  const read = name => { const file = path.join(ROOT, 'pipeline', name); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; };
  const cover = read('coverage.json'), hist = read('history.json'), sealed = read('sealed.json'), audit = read('audit.json'), out = {};
  if (cover) out.coverage = {start: cover.start, end: cover.end, days: cover.days, gaps: cover.gaps};
  if (hist) { const built = new Map(hist.days.map(d => [d.day, d]));
    out.built = {start: hist.start, end: hist.end, complete: hist.days.length, usageOnly: hist.partial.filter(p => p.coverage.usage && !p.coverage.rewards).length,
      auditDays: audit.days.filter(d => built.has(d.day) && ['reported', 'rewarded', 'total_bytes', 'total_bones'].every(k => built.get(d.day)[k] === d[k])).length}; }
  if (sealed) out.sealed = {start: sealed.start, end: sealed.end, files: sealed.files, opened: sealed.contents_opened};
  return out;
}

function build(opt) {
  const rounds = require(path.join(ROOT, 'dist/rounds.json'));
  // The implementation is part of the record: one checksum per file that can change a number.
  const report = {report: 'signal-study', generated: opt.date, model: {version: L.VERSION, engine: {...L.S.model}, defaults: {...L.DEFAULTS},
    files: Object.fromEntries(SOURCES.map(f => [f, sha(f)]))}, frozenBoards: {version: rounds.version, dates: [rounds.dates[0], rounds.dates[rounds.dates.length - 1]]}};
  const real = opt.panel ? W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(opt.panel), 'utf8'))) : null;
  if (opt.parts.includes('separation')) {
    const known = Price.run(rounds.rounds);
    report.separation = {...X.run(rounds.rounds), knownDemandReversals: X.reversals(known.boards, 'average', 'lowest')};
  }
  if (opt.parts.includes('design')) {
    // A real panel is walked under the one written development configuration (fifteen dates, buffer-day clock). Made-up panels keep protocol 1.0's settings.
    const panel = real || W.loadPanel(F.withCorrections(F.makePanel(1), 1)), cfg = {...(real ? require('./development.js').CONFIG.cfg : W.PROTOCOL), cache: new Map()};
    const walk = W.walk(panel, cfg), scored = walk.development.filter(s => s.outcome && s.outcome.state === 'scored');
    const parts = scored.map(s => W.accounting(panel, s.decision, cfg)), add = k => L.sum(parts.map(p => p[k]));
    report.design = {measured: panel.kind === 'history', basis: W.basis(panel), windows: {decided: walk.development.length, scored: scored.length, heldBack: walk.final.length},
      unseen: {lateReports: walk.summary.development.counts.lateReportsHidden, corrections: walk.summary.development.counts.correctionsHidden},
      leakCheck: W.leakCheck(panel, cfg),
      accounting: Object.fromEntries(['siteDays', 'reported', 'recordedZero', 'noReport', 'noUsageSource', 'sites', 'sitesWithGap'].map(k => [k, add(k)])),
      missingRules: W.sensitivity(panel, walk.development, cfg)};
    // The approved measures, run end to end on a made-up panel so the method is on record before any real outcome is read.
    if (!real) {
      // 420 made-up sites, so that every date can fill its ten boards of twenty. With fewer the comparison is withheld, as it should be.
      const fake = W.loadPanel(F.makePanel(1, {sites: 420, weeks: 20, gapDay: -1})), dates = [56, 70, 84, 98, 112].map(t => fake.days[t]);
      const small = {...W.PROTOCOL, policies: ['none', 'equal', 'flex', 'flex+topup', 'robust', 'robust+topup']};
      const locked = E.lock(fake, dates, small);
      report.design.evaluation = {measured: false, protocol: E.FROZEN.version, protocolSha: E.protocolSha(), lock: locked.hash, dates, ...E.summarize(E.measure(fake, locked, small))};
    }
  }
  if (opt.parts.includes('gaps')) {
    const panel = real || W.loadPanel(F.withGaps(F.makePanel(1), 1));
    report.gaps = G.study(panel, G.DEFINITION, {runOnHistory: opt.runOnHistory});
  }
  if (opt.parts.includes('calendar')) report.calendar = {...C.calendar(), text: C.text(C.calendar()), untouched: C.untouched(C.PLAN, opt.date, 6),
    measured: {...C.calendar(C.MEASURED), text: C.text(C.calendar(C.MEASURED)), fragility: C.fragility()}, reserved: C.RESERVED, protocol: {version: E.FROZEN.version, sha256: E.protocolSha()}, ...sourceFacts()};
  if (opt.parts.includes('pilot')) {
    // Totals only. These two files are written by pipeline/pilot.py and hold no hotspot keys.
    const read = name => { const file = path.join(ROOT, 'pipeline', name); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; };
    report.pilot = {run: read('pilot.json'), probe: read('pilot-probe.json')};
  }
  return report;
}

// ------------------------------------------------------------ the readable copy

const f = (v, n = 2) => v === null || v === undefined ? '–' : v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
const signed = (v, n = 2) => v === null || v === undefined ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v), n);
const row = cells => '| ' + cells.join(' | ') + ' |';
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const wtl = v => v.ahead + ' / ' + v.level + ' / ' + v.behind;
const SIM = '**SIMULATED.** Invented numbers. This shows the method runs. It says nothing about Helium.';

// The worked example under "traffic overestimated", written from the ledger's
// own numbers. No figure in this sentence is typed in.
function explain(e) {
  const money = v => '$' + f(v), gap = e.costs - e.forecastFees;
  return e.name + ' is the clear case. Its forecast was ' + f(e.forecastGbPerDay) + ' GB a day, ' + (e.forecastAboveBreakEven ? 'above' : 'below') + ' the ' + f(e.breakEvenGbPerDay) +
    ' GB a day at which fees alone cover the daily cost: forecast fees were ' + money(e.forecastFees) + ' of the ' + money(e.costs) + ' the ' + e.days + ' days cost. ' +
    (e.forecastAboveBreakEven ? 'The plan judged it self-sufficient' : 'The plan counted on the ' + money(e.reserve) + ' starting reserve and ' + f(e.hnt, e.hnt % 1 ? 1 : 0) + ' HNT (' + money(e.grantAtPlanningPrice) + ' at $' + f(e.planningPrice) + ') to bridge the ' + money(gap) + ' shortfall') +
    '. Actual traffic was ' + f(e.actualGbPerDay) + ' GB a day, worth ' + money(e.actualFees) + ' in fees, and the site ran out of cash in ' + e.closedCases + ' of ' + e.cases + ' price cases. Under equal shares (' + f(e.equalHnt, 1) + ' HNT) it closed in ' + e.equalClosedCases + '.';
}

function markdown(r) {
  const out = ['# Deflate study report, ' + r.generated, '', 'Model ' + r.model.version + '. Frozen boards ' + r.frozenBoards.version + ' (' + r.frozenBoards.dates.join(' to ') + ').',
    'Every figure is produced by `node research/study.js`. The six boards were chosen with knowledge of all 21 days. They are teaching examples, not independent trials and not a holdout.', '',
    'Changed since the first copy of this report: the Middle mile example is now labelled by experiment (it belonged to the original September 7–20 replay, not the forecast comparison); the reporting-gap rules are the approved ones; the calendar uses the date range the pilot measured; the pilot totals and the forecast attribution were added.', ''];
  if (r.separation) {
    const i = r.separation.information, k = r.separation.persistence, a = r.separation.assumptions, h = r.separation.heterogeneity;
    out.push('## 1. Same scoring days, different information', '',
      'Scored on ' + i.scored + ' at every price in each of the five price sets (' + i.cases + ' cases: 6 boards × 5 sets). Hindsight plans were given the scored days. Forecast plans were given September 7–13, used twice. One plan per board and set, never re-solved per price.', '',
      table(['Method', 'Mean traffic', 'Traffic at lowest price', 'Day-14 sites at lowest price', 'Ahead / level / behind equal', 'Mean gap to equal (pts)', 'Range (pts)', 'Mean gap (GB)', 'Pooled, every price case equal', 'Pooled, every price set equal', 'Pooled at lowest price', 'HNT scheduled', 'HNT paid'],
        i.methods.map(m => { const s = i.summary[m]; return [i.labels[m], f(s.meanShare) + '%', f(s.lowShare) + '%', f(s.lowLive), m === 'equal' ? '–' : wtl(s.vsEqual.mean),
          signed(s.vsEqual.meanPoints.mean), signed(s.vsEqual.meanPoints.min) + ' to ' + signed(s.vsEqual.meanPoints.max), signed(s.vsEqual.meanGb), f(s.pooledShare) + '%', f(s.pooledShareEqualSets) + '%', f(s.pooledLowShare) + '%', f(s.scheduled, 1), f(s.meanPaid, 1)]; })), '',
      '"Mean traffic" averages 30 percentages, so a small board counts as much as a large one. "Pooled" adds the bytes first, so large boards dominate. Both are shown because they can disagree.',
      'There are two pooled columns because the five price sets do not hold the same number of prices. "Every price case equal" counts each board-and-price run once, so a three-price set weighs more than a two-price set. "Every price set equal" counts each set once and each price inside it equally. The attribution further down uses the second.', '',
      '### The same count, by board', '', 'Thirty cases are six boards seen five times. Ahead / level / behind equal shares, out of five price sets:', '',
      table(['Method', ...i.byBoard.equal.map(b => b.board)], i.methods.filter(m => m !== 'equal' && m !== 'none').map(m => [i.labels[m], ...i.byBoard[m].map(wtl)])), '',
      '### Best on average is not best at the lowest price', '',
      table(['Information', 'Average-price plan vs lowest-price plan, on average traffic', 'At the lowest price'],
        Object.entries(i.duel).filter(([n]) => !n.includes('+')).map(([n, d]) => [n, wtl(d.mean), wtl(d.low)])), '',
      'Cases where the order of the two plans flips from one price to another: ' + r.separation.knownDemandReversals.length + ' in the original replay, ' + i.reversals.hindsight.length + ' with hindsight on the later days, ' + i.reversals.forecast.length + ' with the forecast.', '',
      'These are three different experiments. They must not be mixed:', '',
      '- **Original replay.** Planned on September 7–20 and scored on September 7–20. The plan saw the days it is scored on. This is the earlier price experiment.',
      '- **Hindsight.** Planned on September 14–27 and scored on September 14–27. Also saw its own scoring days, but a different fortnight.',
      '- **Forecast.** Planned on September 7–13 used twice, scored on September 14–27. The only one of the three that did not see its scoring days.', '',
      'One board and price set where the order flips in all three, Middle mile with set C (average-price plan against lowest-price plan, traffic served and sites online on day 14):', '');
    const pick = list => list.find(x => x.board === 'Middle mile' && x.set === 'C');
    const three = [['Original replay (September 7–20)', pick(r.separation.knownDemandReversals)], ['Hindsight (September 14–27)', pick(i.reversals.hindsight)], ['Forecast (September 14–27)', pick(i.reversals.forecast)]].filter(x => x[1]);
    if (three.length) out.push(table(['Experiment', ...three[0][1].prices.flatMap(p => ['$' + p.price.toFixed(2) + ' average', '$' + p.price.toFixed(2) + ' lowest'])],
      three.map(([name, v]) => [name, ...v.prices.flatMap(p => [f(p.a) + '% (' + p.aLive + ')', f(p.b) + '% (' + p.bLive + ')'])])), '',
      'In each row the average-price plan is ahead at $2.00 and behind at $1.50. The size of the numbers differs because the days and the information differ. A plan chosen for the best average is not the plan with the best worst case.', '');
    const at = r.separation.attribution;
    if (at) {
      const line = w => [w.board, w.name, f(w.predictedGb), f(w.actualGb), f(w.hnt, 1), f(w.equalHnt, 1), w.closedCases + ' of ' + w.cases, w.equalClosedCases + ' of ' + w.cases, signed(w.vsEqualGb), w.kind];
      out.push('### Where the forecast plan lost (exploratory)', '',
        'Forecast multi-price plan with leftovers spread, against equal shares, scored September 14–27. Every price set counts the same and every price inside a set counts the same. Both plans schedule ' + f(at.total.plan.scheduledHnt, 0) + ' HNT over the six boards.', '',
        table(['', 'GB served', 'HNT paid', 'HNT scheduled'], [['Equal shares', f(at.total.equal.servedGb), f(at.total.equal.paidHnt), f(at.total.equal.scheduledHnt, 0)],
          ['Forecast plus leftovers', f(at.total.plan.servedGb), f(at.total.plan.paidHnt), f(at.total.plan.scheduledHnt, 0)], ['Difference', signed(at.total.vsEqualGb), signed(at.total.plan.paidHnt - at.total.equal.paidHnt), '0']]), '',
        'Of ' + at.sites + ' sites, ' + at.ahead + ' did better than under equal shares and ' + at.behind + ' did worse. Two sites lost ' + f(-at.worstTwoGb) + ' GB between them. The other ' + at.otherSites + ' gained ' + f(at.everyOtherSiteGb) + ' GB together.', '',
        table(['Board', 'Site', 'Forecast GB', 'Actual GB', 'HNT given', 'Equal share', 'Closed, forecast plan', 'Closed, equal shares', 'GB against equal', 'What went wrong'], at.top.behind.map(line)), '',
        'Two different mistakes lead to the same result, a site given too little:', '',
        '- **Traffic underestimated** (' + (at.kinds['traffic underestimated'] || {sites: 0}).sites + ' sites, ' + signed((at.kinds['traffic underestimated'] || {vsEqualGb: 0}).vsEqualGb) + ' GB). Last week the site carried almost nothing, so the plan sees almost nothing to protect and gives it nothing. Then the traffic comes and the site is closed.',
        '- **Traffic overestimated** (' + (at.kinds['traffic overestimated'] || {sites: 0}).sites + ' sites, ' + signed((at.kinds['traffic overestimated'] || {vsEqualGb: 0}).vsEqualGb) + ' GB). The plan expects more fee income than arrives, so it judges the site can nearly pay its own way and gives it little.' + (at.example ? ' ' + explain(at.example) : '') + ' This is overestimated self-sufficiency.', '',
        'Equal shares makes neither mistake because it does not use the forecast. This is a description of six hindsight-chosen boards. Nothing in the model was changed because of it.', '');
    }
    out.push('', '## 2. Grants stop after day 14', '',
      'One run from September 7 at $' + k.price.toFixed(2) + '. Plans use September 7–20 only. No installment is paid from day 15. Cash and closures carry over. Six boards, 120 sites.', '',
      table(['Rule', 'Scheduled HNT', 'Paid HNT', 'Online day 14', 'Day 15', 'Day 21', 'Days 1–14 traffic', 'Week 3 traffic', '21-day served GB'],
        k.rules.map(n => { const p = k.pooled[n]; return [k.labels[n], p.scheduled, f(p.paid), p.daily[13], p.daily[14], p.daily[20], f(p.firstShare) + '%', f(p.lateShare) + '%', f(p.servedGb)]; })), '',
      'Sites online, day by day (days 1 to 21):', '', table(['Rule', ...Array.from({length: 21}, (_, d) => d + 1)], k.rules.map(n => [k.labels[n], ...k.pooled[n].daily])), '',
      'By board, sites online on day 14 → day 15 → day 21:', '',
      table(['Board', ...k.rules.map(n => k.labels[n])], k.boards.map(b => [b.name, ...k.rules.map(n => { const x = b.rules[n]; return x.daily[13] + ' → ' + x.daily[14] + ' → ' + x.daily[20] + ' (' + x.scheduled + ' HNT)'; })])), '',
      '## 3. Modelling assumptions', '', '### Whole HNT against tenths, 100 HNT budget, days 1–14', '',
      table(['Board', 'Price', 'Whole: traffic · HNT · online', 'Tenths: traffic · HNT · online', 'Gain (pts)', 'Most sites online: whole / tenths', 'HNT for 18 online: whole / tenths', 'HNT for all 20: whole / tenths', 'Formula vs ledger mismatches'],
        a.boards.flatMap(b => b.prices.map(c => [b.name, '$' + c.price.toFixed(2), f(c.whole.share) + '% · ' + c.whole.scheduled + ' · ' + c.whole.live, f(c.tenths.share) + '% · ' + f(c.tenths.scheduled, 1) + ' · ' + c.tenths.live,
          signed(c.gainPoints), c.whole.maxLive + ' / ' + c.tenths.maxLive, f(c.whole.ladder[17].hnt, 0) + ' / ' + f(c.tenths.ladder[17].hnt, 1), f(c.whole.ladder[19].hnt, 0) + ' / ' + f(c.tenths.ladder[19].hnt, 1), c.mismatches.length]))), '',
      'A figure above 100 means that many sites cannot be kept online within the budget. Whole tokens are a rule of the game. Real payments are not limited to whole HNT.', '');
    if (a.fixedDollars) out.push('### Promising dollars instead of tokens', '', 'The ' + a.fixedDollars.board + ' plan (' + a.fixedDollars.plan + '), with each grant fixed in dollars:', '',
      table(['Price', 'Traffic', 'Online day 14', 'HNT needed', 'Dollars'], a.fixedDollars.at.map(x => ['$' + x.price.toFixed(2), f(x.share) + '%', x.live, f(x.hntScheduled), '$' + f(x.dollars)])), '',
      'The sites are protected from the price. The funder is not: the same promise costs more HNT when the price falls.', '');
    out.push('### Costs and reserves that differ, and are not known to the planner', '',
      'Each site draws a daily cost between $' + h.settings.cost[0].toFixed(2) + ' and $' + h.settings.cost[1].toFixed(2) + ' and a starting balance between $' + h.settings.start[0].toFixed(2) + ' and $' + h.settings.start[1].toFixed(2) +
      '. ' + h.settings.seeds + ' draws per board, averaged. These ranges are assumptions, not measurements. Days 1–14 at $' + h.price.toFixed(2) + '.', '',
      table(['Rule', 'Pooled traffic', 'Sites online day 14 (of 120)', 'HNT scheduled', 'Boards ahead / behind equal', ...h.boards.map(b => b.name)],
        h.rules.map(n => { const p = h.pooled[n]; return [h.labels[n], f(p.share) + '%', f(p.live, 1), f(p.scheduled, 1), p.boardsAheadOfEqual + ' / ' + p.boardsBehindEqual, ...h.boards.map(b => f(b.rules[n].share) + '%')]; })), '');
  }
  if (r.design) {
    const d = r.design, a = d.accounting;
    out.push('## 4. Study design checks', '', d.measured ? 'MEASURED on an exported history panel.' : SIM, '',
      'Panel basis: **' + d.basis.label + '**. ' + d.basis.why + ' Arrival times: ' + d.basis.availability + '. Corrections on record: ' + d.basis.corrections + '.',
      d.windows.decided + ' windows decided, ' + d.windows.scored + ' scored, ' + d.windows.heldBack + ' held back. ' + d.unseen.lateReports + ' late reports and ' + d.unseen.corrections +
      ' corrections had not arrived when decisions were made, and were not shown to them. Leak check: ' + d.leakCheck.leaks.length + ' of ' + d.leakCheck.decisions + ' decisions moved when the future was rewritten.', '',
      'What the scored site-days were made of: ' + f(a.siteDays, 0) + ' site-days on ' + f(a.sites, 0) + ' board places. ' + f(a.reported, 0) + ' reported (' + f(a.recordedZero, 0) + ' of them a recorded zero), ' +
      f(a.noReport, 0) + ' with no report, ' + f(a.noUsageSource, 0) + ' on days with no usage source. ' + f(a.sitesWithGap, 0) + ' board places had at least one missing report.', '',
      '### How much the rule for missing days moves the answer', '',
      table(['Rule for a missing site-day', 'Boards', 'Missing site-days', 'Sites left out', ...['equal', 'flex+topup', 'robust+topup'].flatMap(p => [L.LABELS[p] + ': pooled traffic', 'vs equal (GB)'])],
        Object.entries(d.missingRules).map(([rule, v]) => [{zero: 'No recorded traffic (the headline rule)', carry: 'Same weekday, week before the decision', drop: 'Leave the site out (uses the future: sensitivity only)'}[rule], v.boards, v.missingSiteDays, v.sitesDropped,
          ...['equal', 'flex+topup', 'robust+topup'].flatMap(p => v.policies[p] ? [f(v.policies[p].pooledShare) + '%', signed(v.policies[p].vsEqualGb) + (v.policies[p].equalBudget ? '' : ' (budgets differ)')] : ['–', '–'])])),
      '', 'Each rule builds one cohort and scores everything on it. Leaving a site out also leaves out its grant, so where a row says "budgets differ" the two plans no longer promise the same HNT and the gap is not a like-for-like comparison.', '');
  }
  if (r.gaps) {
    const g = r.gaps;
    out.push('## 5. Reporting gaps', '', g.measured ? 'MEASURED on an exported history panel, with the approved definition.' : SIM, '',
      'A reporting gap is a run of days with no usage report. It is not a closure, and nothing here measures the effect of any payment.',
      'Definition approved ' + g.definition.approvedOn + ', before any real history was read: ' + g.definition.threshold + ' calendar days in a row with no usage report, the source verified on every one. Return: any report in the ' + g.definition.returnWithin + ' calendar days after the gap qualifies. Repeated at ' + g.definition.compare.join(' and ') + ' days as sensitivity checks.' + (g.measured ? '' : ' The study has not been run on real history.'), '',
      ...g.rules.map(x => '- ' + x), '',
      'Coverage: ' + g.range.join(' to ') + ', ' + g.coverage.days + ' days (' + g.coverage.withoutUsageSource + ' with no usage source), ' + f(g.coverage.sites, 0) + ' sites, ' + f(g.coverage.reports, 0) + ' reports, ' + f(g.coverage.recordedZeros, 0) + ' of them zeros.', '',
      'A return rate is taken only over gaps whose whole 28-day follow-up could be watched. Gaps too close to the end of the data are listed beside it, with what has been seen so far and no rate.', '',
      table(['Threshold (days)', 'Gaps', 'Sites affected', 'Repeat gaps', 'Fully followed', 'Returned', 'Not returned', 'Return rate', 'Median days to return', 'Partly followed (returned so far)', 'Alerts on the morning', 'Of those, still a gap in the final data', 'Of those, filled by a late report'],
        g.results.map(x => [x.threshold, x.gaps, x.sitesAffected, x.repeatGaps, x.fullyFollowed, x.returned, x.notReturned, x.returnRate === null ? '–' : f(100 * x.returnRate, 1) + '%', x.medianDaysToReturn ?? '–',
          x.partlyFollowed.gaps + ' (' + x.partlyFollowed.returnedSoFar + ')', x.seenAtTheTime.alertsAtTheTime, x.seenAtTheTime.laterConfirmed, x.seenAtTheTime.vanishedLater])), '',
      'The last three columns are alerts, not gaps. An alert is a site that looked silent for the whole threshold on the morning after, judged only from the reports that had arrived by then. Some alerts are still a gap in the final data. The others were filled by a late report.', '');
    // 2026-12-30 review 2: which months can be reported at all. Months next to each other are written as a range.
    const runs = list => { const parts = []; let from = null, to = null;
      for (const m of [...list, null]) { if (m) { from = from || m; to = m; } else if (from) { parts.push(from === to ? from : from + ' to ' + to); from = null; } }
      return parts.join(', ') || 'none'; };
    out.push('### Which months can be reported', '',
      'A month\'s risk needs three stretches of days, all in the data and all verified: the ' + g.definition.pre + ' days before the month, every day of the month, and the days after it that a silence starting on its last day needs to reach the threshold. A month\'s return rate needs every day of the month and every day through the end of the last possible ' + g.definition.returnWithin + '-day return window. Any other month is marked incomplete. It has no rate, and it is never shown as zero.', '',
      table(['Threshold (days)', 'Months with a risk', 'Months with a return rate'],
        g.availability.map(a => [a.threshold, runs(a.months.map(m => m.risk ? m.month : null)), runs(a.months.map(m => m.returns ? m.month : null))])), '');
    out.push('### Sensitivity: following for 28 covered days instead', '',
      'The approved rule watches the 28 calendar days after a gap qualifies. If one of them could not be verified and no return was seen, the outcome is unknown. This check skips an unverified day and watches one day longer instead, so fewer outcomes are unknown and some windows are longer than 28 calendar days.', '',
      table(['Threshold (days)', 'Gaps', 'Fully followed', 'Returned', 'Not returned', 'Return rate', 'Partly followed (returned so far)', 'Windows that run longer', 'Most extra days', 'Outcomes that change'],
        g.sensitivity.results.map(x => [x.threshold, x.gaps, x.fullyFollowed, x.returned, x.notReturned, x.returnRate === null ? '–' : f(100 * x.returnRate, 1) + '%', x.partlyFollowed.gaps + ' (' + x.partlyFollowed.returnedSoFar + ')', x.windowsRunLonger, x.mostExtraDays,
          Object.entries(x.outcomesChanged).map(([k, v]) => v + ' ' + k).join('; ') || 'none'])), '');
    const main = g.results.find(x => x.threshold === g.definition.threshold), pct = v => v === null ? '–' : f(100 * v) + '%';
    // 2026-12-30 review 2: a month that could not be watched prints "incomplete". A count from it is labelled, so it cannot be read as a result.
    const soFar = (have, v) => 'incomplete' + (have && v !== null ? ' (' + v + ' so far, not an estimate)' : '');
    const count = (x, k) => x[k] !== null ? x[k] : soFar(x.soFar, x.soFar && x.soFar[k]);
    const rate = (x, v) => x.observable ? pct(v) : 'incomplete';
    const back = v => v.observable ? (v.gaps ? v.returned + ' / ' + v.gaps + ' (' + f(100 * v.returnRate, 1) + '%)' : 'no gaps') : 'incomplete (' + v.soFar.returned + ' / ' + v.soFar.gaps + ' so far, not an estimate)';
    const why = x => [x.incomplete, x.returns.incomplete && x.returns.incomplete !== x.incomplete ? 'return rate: ' + x.returns.incomplete : null].filter(Boolean).join('; ');
    out.push('At ' + main.threshold + ' days, by the site\'s own traffic in the 28 days before its silence. These are counts of gaps:', '',
      table(['Earlier traffic', 'Gaps', 'Sites affected', 'Fully followed', 'Returned', 'Not returned', 'Return rate', 'Partly followed (returned so far)'],
        main.groups.map(x => [x.name, x.gaps, x.sitesAffected, x.fullyFollowed, x.returned, x.notReturned, x.returnRate === null ? '–' : f(100 * x.returnRate, 1) + '%', x.partlyFollowed.gaps + ' (' + x.partlyFollowed.returnedSoFar + ')'])), '',
      'By the month the silence began. The cohort is fixed before the month starts: sites with a report in the 28 days before it. A site already ' + main.threshold + ' days into a silence is not at risk. Each site counts once. The share is baseline traffic of the sites that went silent over baseline traffic of every site at risk, on the same 28 days. A month that could not be watched to the end says "incomplete" and why. It has no rate. A count marked "so far" is not an estimate. The last rate is for gaps whose silence began in the month.', '',
      table(['Month', 'Cohort', 'Already in a gap', 'At risk', 'Sites with a new gap', 'Risk', 'Repeat gaps', 'Gaps outside the at-risk group', 'Baseline GB at risk', 'Share of it that went silent', 'Returned within ' + g.definition.returnWithin + ' days / gaps that began', 'If incomplete, why'],
        main.months.map(x => [x.month, x.baseline === 'verified' ? x.cohort : 'no cohort (baseline ' + x.baseline + ')', ...(x.baseline === 'verified' ? [x.ongoing, x.atRisk] : ['–', '–']), count(x, 'incidentSites'), rate(x, x.incidentRisk), count(x, 'repeatGaps'), count(x, 'gapsOutsideAtRisk'),
          x.baselineGb === null ? '–' : f(x.baselineGb, 1), rate(x, x.shareOfBaselineTraffic), back(x.returns), why(x)])), '',
      'The same months by how much each site carried in the baseline. Every rate is shown with the number of sites it is a rate of:', '',
      table(['Month', ...g.definition.groups.map(x => x.name + ': new gap / at risk')],
        main.months.filter(x => x.baseline === 'verified').map(x => [x.month, ...x.groups.map(y => x.observable ? y.incidentSites + ' / ' + y.atRisk + (y.atRisk ? ' (' + pct(y.incidentRisk) + ')' : '') : 'incomplete / ' + y.atRisk)])), '');
  }
  if (r.design && r.design.evaluation) {
    const e = r.design.evaluation, names = Object.keys(e.policies).filter(n => n !== 'equal');
    out.push('## 6. The approved measures, run on a made-up panel', '', SIM, '',
      'Protocol ' + e.protocol + ' (sha256 ' + e.protocolSha.slice(0, 16) + '…). Five decisions, 14 days apart, locked from as-of copies before any outcome was read (lock ' + e.lock.slice(0, 16) + '…). Primary measure: pooled GB against equal shares over the 14 funded days, only where the same HNT is scheduled.', '',
      e.verdict.complete ? 'Complete: ' + e.verdict.datesScored.length + ' of ' + e.verdict.datesExpected.length + ' dates scored, every declared board filled, so the comparison is shown.'
        : '**No comparison is shown.** ' + e.verdict.withheld.join('; ') + '. The other columns are diagnostics.', '',
      table(['Plan', 'Primary: pooled GB vs equal', 'Mean board share', 'Worst period (GB)', 'At $' + e.policies.equal.lowestPrice.price.toFixed(2) + ' (GB vs equal)', 'HNT paid', 'GB per HNT paid', 'Online day 14', 'Site-days', 'Online day 21 (' + e.policies.equal.afterFunding.independentDates.length + ' separate periods)', 'Hindsight regret (GB)', 'Sign holds without any one date'],
        ['equal', ...names].map(n => { const p = e.policies[n]; return [L.LABELS[n] || n, p.sameScheduledAsEqual ? signed(p.primaryPooledVsEqualGb) : 'not comparable: schedules ' + f(p.scheduledHnt, 0) + ' HNT', f(p.meanBoardShare) + '%',
          signed(p.worstPeriod.vsEqualGb), signed(p.lowestPrice.pooledVsEqualGb), f(p.paidHnt, 1), p.servedGbPerPaidHnt === null ? '–' : f(p.servedGbPerPaidHnt), f(p.onlineDay14), f(p.siteDays, 0),
          p.afterFunding.independent ? f(p.afterFunding.independent.onlineDay21) : '–', f(p.hindsightRegretGb), n === 'equal' ? '–' : p.signHoldsWithoutAnyOneDate ? 'yes' : 'no']; })), '',
      'Adjacent 21-day windows share ' + e.policies.equal.afterFunding.overlapDays + ' days, so day-21 figures are shown on the periods that share none: ' + e.policies.equal.afterFunding.independentDates.join(', ') + '.',
      ...e.limits.map(x => '- ' + x), '');
  }
  if (r.calendar) {
    const m = r.calendar.measured, fr = m.fragility, res = r.calendar.reserved;
    out.push('## 7. Evaluation calendar', '', '### As measured by the pilot', '',
      'Daily usage in the pinned snapshot starts on ' + m.plan.usageFrom + ' (' + m.plan.basis + '). Windows are stepped back from the reserved block.', '', m.text, '',
      (r.calendar.coverage ? 'Every one of the ' + r.calendar.coverage.days + ' days from ' + r.calendar.coverage.start + ' to ' + r.calendar.coverage.end + ' has a usage file in the pinned snapshot (`pipeline/coverage.json`, metadata only). Payments are missing on ' + (Object.keys(r.calendar.coverage.gaps).join(', ') || 'no day') + '; usage for that day is kept and its payments are unknown, not zero. So there are ' + fr.usableWithNoneMissing + ' development windows that touch no day already seen.'
        : 'With no missing day: ' + fr.usableWithNoneMissing + ' development windows that touch no day already seen. One missing usage day would cost up to ' + fr.mostLostToOneMissingDay.harness + ' of them as the harness runs, or up to ' + fr.mostLostToOneMissingDay.strict + ' if the whole lookback must be complete. Which days exist is not known until every day is listed from metadata.'), '',
      ...(r.calendar.built ? ['Development days built and checked from that snapshot: ' + r.calendar.built.complete + ' complete and ' + r.calendar.built.usageOnly + ' with usage only, ' + r.calendar.built.start + ' to ' + r.calendar.built.end + '. The ' + r.calendar.built.auditDays + ' days the game was built from match its audit. The reserved days are held as ' + (r.calendar.sealed ? r.calendar.sealed.files + ' sealed files whose contents have not been opened.' : 'nothing yet.'), ''] : []),
      '### The reserved evaluation block', '',
      'Protocol ' + r.calendar.protocol.version + ', sha256 `' + r.calendar.protocol.sha256 + '`. Decisions on ' + res.decisions.join(', ') + '. Fourteen-day outcomes need data through ' + res.scoredThrough + ', day-21 outcomes through ' + res.persistenceThrough + '. Day-21 results are headlined on ' + res.independent.join(', ') + ', which share no days. **None of these outcomes has been downloaded or opened.**', '',
      table(['Decision', 'Lookback', 'Scored', '21-day follow-up ends', 'Readable from', 'Finished by ' + r.generated],
        r.calendar.untouched.slice(0, res.decisions.length).map(u => [u.decision, u.lookback.join(' to '), u.score.join(' to '), u.continuationTo, u.readFrom, u.finished ? 'yes' : 'no'])), '',
      '### The earlier assumption, kept for the record', '',
      'Before the pilot the plan assumed usage from December 1, 2025 and a missing May 2. Both were wrong: usage starts December 5, and May 2 is present.', '', r.calendar.text, '');
  }
  if (r.pilot && r.pilot.run) {
    const p = r.pilot.run, q = r.pilot.probe, s = p.suspect.totals, usage = q && q.tables['hotspots.usage_stats'], rewards = q && q.tables['rewards.data_transfer'];
    out.push('## 8. Two-day pilot on real data', '', '**MEASURED.** Totals only. Read from the pinned snapshots ' + Object.values(p.snapshots).join(' and ') + '. No hotspot key is in this report.', '',
      '- ' + p.match.day + ': ' + p.verdict + '. ' + p.match.fields_compared.length + ' totals compared with `pipeline/audit.json`, ' + p.match.differences.length + ' differences.',
      '- ' + p.suspect.day + ': ' + ({neither: 'usage and payments are both present', usage: 'usage is missing', rewards: 'payments are missing, usage was kept', both: 'usage and payments are both missing'})[p.suspect.missing] + '. ' + f(s.reported, 0) + ' hotspots reported (' + f(s.recorded_zero, 0) + ' recorded zeros), ' + f(s.rewarded, 0) + ' were paid, ' + f(s.both, 0) + ' in both, ' + f(s.usage_only, 0) + ' usage only, ' + f(s.rewards_only, 0) + ' payments only. ' + f(s.total_bytes / 1e12, 2) + ' TB of usage, ' + f(s.total_bones / 1e8, 2) + ' HNT paid.',
      '- Duplicate usage reports: ' + s.duplicate_reports + ' on ' + p.suspect.day + '. Latest report received ' + p.match.lateness.latest_hours + ' and ' + p.suspect.lateness.latest_hours + ' hours after the day ended.',
      '- Downloaded ' + f(p.measured.downloaded_bytes / 1e6, 2) + ' MB in ' + p.measured.files + ' files, ' + p.measured.seconds + ' seconds, ' + f(p.measured.disk_bytes / 1e6, 2) + ' MB on disk.');
    if (q) out.push('- Metadata read by the probe: ' + f(q.metadata_bytes / 1e3, 0) + ' KB. Usage table spans ' + usage.table_span.join(' to ') + ' in ' + usage.manifests_listed + ' manifests; payments table ' + rewards.table_span.join(' to ') + ' in ' + rewards.manifests_listed + '.',
      '- The catalog lists ' + usage.snapshots_listed + ' snapshots, ' + usage.oldest_listed.slice(0, 10) + ' to ' + usage.newest_listed.slice(0, 10) + '. The pinned ones were made ' + usage.pinned_made.slice(0, 10) + '. Older snapshots are no longer listed, so the pins can be expected to drop off the list within days.',
      '- Publication times recovered from snapshots: ' + (q.publication_times_known ? 'yes' : 'no') + '. Storage write times: payments files about ' + rewards.days[p.match.day].file_written_hours_after_day_end + ' hour after the day ended; usage files for both days written ' + usage.days[p.match.day].file_written.slice(0, 10) + ', long after, so they say nothing about when usage first became public.');
    out.push('');
  }
  return out.join('\n') + '\n';
}

function main(argv) {
  const opt = args(argv), report = build(opt);
  if (opt.write) {
    fs.mkdirSync(opt.out, {recursive: true});
    const base = path.join(opt.out, opt.date + '-study' + (opt.parts.length === PARTS.length ? '' : '-' + opt.parts.join('-')));
    const files = {[base + '.json']: JSON.stringify(report) + '\n', [base + '.md']: markdown(report)};
    const changed = Object.entries(files).filter(([file, body]) => fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== body).map(([file]) => path.relative(process.cwd(), file));
    if (changed.length && !opt.force) throw Error(changed.join(' and ') + ' already exist with different contents. Nothing was written. Use --date or --out for a new copy, or --force to replace.');
    for (const [file, body] of Object.entries(files)) fs.writeFileSync(file, body);
    console.log('Wrote ' + path.relative(process.cwd(), base) + '.json and .md');
  }
  return report;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {PARTS, SOURCES, args, build, markdown, explain, main};
