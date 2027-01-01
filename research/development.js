#!/usr/bin/env node
/* The development comparison: fifteen dates, written down in advance, scored
   with the same functions the reserved run would use.

     node research/development.js plan --panel .cache/dev/panel.json      step 1: counts only, no plan, no score
     node research/development.js run  --panel .cache/dev/panel.json --plan research/reports/<date>-development-plan.json
     node research/development.js rehearse [seed]                         both steps on a made-up panel

   Two steps on purpose. `plan` writes down the configuration, the dates and
   which sites sit on which board (as fingerprints) BEFORE anything is scored.
   `run` refuses unless the panel, the code and the boards still match that
   file. So what was decided before the scores can be checked afterwards.

   What this is: development work on days the reserved block does not touch
   (decisions 2026-02-09 to 2026-08-24, scored through 2026-09-06). What it is
   not: the reserved evaluation. It refuses a panel that reaches October 5.
   The two September dates whose outcomes the project has already seen are not
   on the list and are not scored anywhere here.

   It reads a private panel and writes totals only: no alias, no site row. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const L = require('./lib.js'), W = require('./walkforward.js'), C = require('./calendar.js'), E = require('./evaluate.js'), Paired = require('./paired.js');

// THE ONE DEVELOPMENT CONFIGURATION (Richard's decisions of 2026-12-30).
// run.js and study.js use this same object for a real panel.
//   candidate    exact+topup: every ordered pair of usable past weeks, once each, then leftovers spread
//   baseline     equal shares
//   comparison   robust+topup: the older 200-random-draw version, shown beside it and labelled
//   none         no grants, a reference only. Hindsight is added by the scorer as a bound, not a policy
const CONFIG = Object.freeze({
  name: 'development-1', decidedOn: '2026-12-30', candidate: E.PROPOSED.candidate, baseline: E.PROPOSED.baseline, comparison: 'robust+topup',
  dates: C.MANIFEST.primary,
  cfg: Object.freeze({...E.PROPOSED.cfg, policies: Object.freeze(['none', 'equal', 'exact+topup', 'robust+topup']), calendar: C.MANIFEST.primary}),
});
const LAST_SCORED = C.add(CONFIG.dates[CONFIG.dates.length - 1], CONFIG.cfg.window - 1);
const digestOf = c => L.digest({name: c.name, candidate: c.candidate, baseline: c.baseline, comparison: c.comparison, dates: c.dates, settings: W.settingsOf(c.cfg), model: L.VERSION, code: E.codeSha(), ties: L.digest(E.TIES)});
// Day-21 follow-ups that share no day with each other and touch no day the project has already seen.
const cleanFollowUps = dates => E.independentOf(dates).filter(d => !C.MANIFEST.followUpTouchesSeen.includes(d));

// Everything that can be checked before a single value is used. Throws with the reason.
function check(panel, config = CONFIG) {
  if (!W.isPanel(panel)) throw Error('This is not a loaded panel. Nothing was done.');
  const cfg = config.cfg, last = panel.days[panel.days.length - 1], reserved = C.RESERVED.decisions[0];
  if (panel.days.some(d => d >= reserved)) throw Error('This panel reaches the reserved days (from ' + reserved + '). A development run must end the day before. Nothing was done.');
  const real = panel.kind === 'history';
  if (!real && !E.SYNTHETIC.includes(panel.kind)) throw Error('This panel is of an unknown kind ("' + panel.kind + '"). Nothing was done.');
  if (real) {
    if (config !== CONFIG) throw Error('Real history is run under the one written development configuration and no other. Nothing was done.');
    if (!(panel.provenance || {}).identity) throw Error('This panel does not say which private sampling identity named its sites. Nothing was done.');
    // The development days come from the same pinned snapshots as the sealed days. The sealed ledger is not part of a development panel.
    const want = {...E.pinnedSource(), receipt: null}, have = {...E.expectedSource(panel), receipt: null};
    if (L.digest(want) !== L.digest(have)) throw Error('This panel was not built from the snapshots pinned in this project. Nothing was done.');
  }
  const need = W.historyNeeded(cfg), buffer = need - cfg.lookbackWeeks * cfg.block;
  for (const date of config.dates) {
    const t = panel.days.indexOf(date);
    if (t < 0) throw Error('Decision date ' + date + ' is not in the panel (' + panel.days[0] + ' to ' + last + '). No other date is used in its place.');
    if (t < need) throw Error('Decision date ' + date + ' has ' + t + ' days of history before it and needs ' + need + '. No shorter history is used.');
    const bad = panel.source.slice(t - need, t - buffer).filter(ok => !ok).length;
    if (bad) throw Error('Decision date ' + date + ' has ' + bad + ' day(s) with no verified usage source in its lookback.');
    if (t + cfg.window > panel.days.length) throw Error('The 14 scored days after ' + date + ' are not all in the panel.');
    if (real && (!CONFIG.dates.includes(date) || C.add(date, cfg.window - 1) > LAST_SCORED || C.MANIFEST.exposed.includes(date))) throw Error(date + ' is not on the development allowlist.');
  }
  return {real, need, buffer};
}

const histogram = list => { const out = {}; for (const k of list) out[k] = (out[k] || 0) + 1; return out; };
const panelFacts = panel => { const p = panel.provenance || {}; return {kind: panel.kind, range: [panel.days[0], panel.days[panel.days.length - 1]], days: panel.days.length, sites: panel.sites.length,
  availability: panel.availability, identity: p.identity ?? null, source: L.digest({...E.expectedSource(panel), receipt: null}), files: p.days_sha256 ?? null, daysWithoutUsageSource: panel.source.filter(ok => !ok).length}; };

// STEP 1. Counts only. No funding plan is made (policies: []) and no outcome is read.
function plan(panel, config = CONFIG, written = null) {
  const {need} = check(panel, config), cfg = config.cfg;
  const dates = config.dates.map(date => {
    const t = panel.days.indexOf(date), d = W.decide(panel, t, {...cfg, policies: []}), x = d.diagnostics || {};
    return {date, firstLookbackDay: panel.days[t - need], lastHistoryDay: d.lastHistoryDay, scored: [date, C.add(date, cfg.window - 1)], skipped: d.skipped || null,
      lookbackVerifiedDays: x.lookbackVerifiedDays ?? null, sitesWithAnyReport: x.known ?? null, completeInWindow: x.completeInWindow ?? null, eligible: x.eligible ?? null,
      lost: x.lost || null, reportedInTheEndButNotInTime: d.unseen.notYetVisible, boards: d.boards ? d.boards.length : 0, sampledPlaces: d.boards ? d.boards.length * cfg.boardSize : 0,
      usableWeeks: d.boards ? histogram(d.boards.map(b => b.features.weeks.length)) : {},
      // Which sites sit on which board, as one fingerprint. The aliases themselves stay in the private panel.
      boardsDigest: d.boards ? L.digest(d.boards.map(b => b.ids)) : null,
      followUp: C.MANIFEST.followUpTouchesSeen.includes(date) ? 'runs into days already seen (September 7-13): flagged, not in the clean subset' : 'clean'};
  });
  const all = {};
  for (const d of dates) for (const [k, n] of Object.entries(d.usableWeeks)) all[k] = (all[k] || 0) + n;
  return {report: 'signal-development-plan', written, note: 'Written before any plan was made or any outcome scored. Counts only.',
    config: {name: config.name, decidedOn: config.decidedOn, candidate: config.candidate, baseline: config.baseline, comparison: config.comparison, dates: [...config.dates], settings: W.settingsOf(cfg),
      model: L.VERSION, code: E.codeSha(), ties: L.digest(E.TIES), digest: digestOf(config)},
    labels: Object.fromEntries(cfg.policies.map(p => [p, L.LABELS[p]])),
    panel: panelFacts(panel), basis: W.basis(panel), dates,
    totals: {dates: dates.length, boardsExpected: dates.length * cfg.boardsPerDecision, boards: L.sum(dates.map(d => d.boards)), eligibleSiteDates: L.sum(dates.map(d => d.eligible || 0)),
      siteDatesWithAnyReport: L.sum(dates.map(d => d.sitesWithAnyReport || 0)), sampledPlaces: L.sum(dates.map(d => d.sampledPlaces)), usableWeeks: all},
    cleanFollowUpDates: cleanFollowUps(config.dates)};
}

// STEP 2. The scores. Refuses unless the panel, the code and the boards are the ones the plan file recorded.
function run(panel, planned, config = CONFIG, opt = {}) {
  check(panel, config);
  const cfg = config.cfg, now = plan(panel, config, planned && planned.written);
  if (!planned || planned.report !== 'signal-development-plan' || planned.config.digest !== now.config.digest) throw Error('The plan file was written under a different configuration or different code. Write a new plan first. Nothing was scored.');
  if (L.digest(planned.panel) !== L.digest(now.panel) || L.digest(planned.dates.map(d => d.boardsDigest)) !== L.digest(now.dates.map(d => d.boardsDigest)))
    throw Error('This panel does not give the boards the plan file recorded. Nothing was scored.');
  // Every decision first, each from what was visible on its day. Then the manifest. Outcomes last.
  const made = config.dates.map(date => ({date, decision: W.decide(panel, panel.days.indexOf(date), cfg)}));
  made.forEach(({date, decision}, i) => { if (!decision.boards || L.digest(decision.boards.map(b => b.ids)) !== now.dates[i].boardsDigest) throw Error('The boards of ' + date + ' are not the ones written down. Nothing was scored.'); });
  const manifest = E.manifestOf(made), periods = made.map(({date, decision}) => E.measureOne(panel, decision, date, cfg));
  const clean = cleanFollowUps(config.dates), summary = E.summarize(periods, {independent: clean});
  const block = (a, b) => Paired.block(E.rowsOf(periods, a, b), manifest, {dates: config.dates, boardsPerDate: cfg.boardsPerDecision, budget: cfg.budget});
  const rows = E.rowsOf(periods, config.candidate, config.baseline), primary = block(config.candidate, config.baseline);
  // Thin boards: how many boards had k usable past weeks, how much of the demand they hold and what they add to the difference.
  const demand = L.sum(rows.map(r => r.demandBytes || 0)), byWeeks = {};
  for (const r of rows) {
    const k = byWeeks[r.weeks] || (byWeeks[r.weeks] = {usableWeeks: r.weeks, pairs: r.weeks * r.weeks, boards: 0, demandBytes: 0, bytes: 0n, carry: 0n, ahead: 0, behind: 0, level: 0});
    k.boards++; k.demandBytes += r.demandBytes || 0;
    if (r.state !== 'scored') continue;
    const diff = BigInt(r.candidateBytes) - BigInt(r.equalBytes);
    k.bytes += diff; k.carry += BigInt(r.carryCandidateBytes) - BigInt(r.carryEqualBytes); k[diff > 0n ? 'ahead' : diff < 0n ? 'behind' : 'level']++;
  }
  const steps = made.map(({decision}, i) => ({decision, outcome: {state: periods[i].state}}));
  const account = made.map(({decision}) => W.accounting(panel, decision, cfg)).filter(Boolean), add = k => L.sum(account.map(a => a[k]));
  const perDate = periods.map((p, i) => {
    const mine = rows.filter(r => r.date === p.date && r.state === 'scored'), sum = f => L.sum(mine.map(f));
    return {date: p.date, state: p.state, why: p.why || null, scored: p.from ? [p.from, p.to] : null, eligible: p.eligible, boards: p.made, usableWeeks: now.dates[i].usableWeeks,
      demandGb: sum(r => r.demandBytes) / 1e9, candidateGb: sum(r => r.candidateBytes) / 1e9, equalGb: sum(r => r.equalBytes) / 1e9,
      candidatePaidHnt: sum(r => r.candidatePaidHnt), equalPaidHnt: sum(r => r.equalPaidHnt), boardsAhead: mine.filter(r => r.candidateBytes > r.equalBytes).length, boardsBehind: mine.filter(r => r.candidateBytes < r.equalBytes).length,
      followUp: now.dates[i].followUp, followed: p.followed ?? null};
  });
  return {report: 'signal-development', measured: panel.kind === 'history', generated: opt.date || null,
    plan: {written: planned.written, digest: L.digest(planned), config: now.config}, labels: now.labels, panel: now.panel, basis: now.basis,
    manifest: {boards: manifest.length, expected: config.dates.length * cfg.boardsPerDecision, digest: L.digest(manifest)},
    primary, comparison: {robustAgainstEqual: block(config.comparison, config.baseline), exactAgainstRobust: block(config.candidate, config.comparison)},
    perDate, byUsableWeeks: Object.values(byWeeks).sort((a, b) => a.usableWeeks - b.usableWeeks).map(k => ({usableWeeks: k.usableWeeks, pairs: k.pairs, boards: k.boards, shareOfDemand: demand ? k.demandBytes / demand : null,
      bytes: String(k.bytes), carryBytes: String(k.carry), boardsAhead: k.ahead, boardsBehind: k.behind, boardsLevel: k.level})),
    summary, missingRules: W.sensitivity(panel, steps, cfg),
    accounting: Object.fromEntries(['siteDays', 'reported', 'recordedZero', 'noReport', 'noUsageSource', 'sites', 'sitesWithGap'].map(k => [k, add(k)])),
    unseen: {lateReports: L.sum(made.map(m => m.decision.unseen.late)), corrections: L.sum(made.map(m => m.decision.unseen.stale))},
    // Rewrite every record a decision must not see, decide again, and count the decisions that moved. Zero is the pass.
    leakCheck: opt.leakCheck === false ? null : W.leakCheck(panel, cfg),
    cleanFollowUpDates: clean, limits: E.FROZEN.limits};
}

// Both steps on a made-up panel that follows the real calendar, through the same two functions.
function rehearse(seed = 1, options = {}) {
  const F = require('./fixtures.js'), raw = F.makePanel(seed, {sites: 900, weeks: 43, gapDay: -1, start: '2025-12-08', ...options});
  raw.provenance = {...raw.provenance, label: 'MADE-UP PANEL FOR REHEARSAL', identity: 'rehearsal-identity-' + seed};
  const panel = W.loadPanel(raw), planned = JSON.parse(JSON.stringify(plan(panel, CONFIG, 'rehearsal')));
  return {panel, planned, result: run(panel, planned, CONFIG, {date: 'rehearsal'})};
}

// ------------------------------------------------------------ the readable copies

const n0 = v => v === null || v === undefined ? '–' : Number(v).toLocaleString('en-US', {maximumFractionDigits: 0});
const f = (v, d = 2) => v === null || v === undefined ? '–' : Number(v).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const signed = (v, d = 2) => v === null || v === undefined ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v), d);
const gbOf = bytes => Number(BigInt(bytes)) / 1e9;
const row = cells => '| ' + cells.join(' | ') + ' |', table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');
const weeksText = h => Object.keys(h).sort((a, b) => a - b).map(k => h[k] + '×' + k).join(', ') || '–';
const REAL = '**MEASURED on development days.** These are real Helium days, replayed. They are not the reserved evaluation.';
const FAKE = '**SIMULATED.** Invented numbers. This shows the method runs. It says nothing about Helium.';

function planMarkdown(p) {
  const c = p.config, s = c.settings, t = p.totals;
  return ['# Development plan, written ' + p.written, '', p.panel.kind === 'history' ? 'Real development days. **No funding plan was made and no outcome was scored when this file was written.**' : FAKE, '',
    'Configuration `' + c.name + '` (' + c.digest.slice(0, 16) + '…), decided ' + c.decidedOn + '. Candidate: ' + p.labels[c.candidate] + ' (`' + c.candidate + '`). Baseline: ' + p.labels[c.baseline] + '. Shown beside it: ' + p.labels[c.comparison] + ' (`' + c.comparison + '`, the older random-draw version).',
    'Clock: decided at 00:00 UTC, history ends ' + (s.buffer + 1) + ' days before. ' + s.boardsPerDecision + ' boards of ' + s.boardSize + ' per date, ' + s.budget + ' HNT per board, planning price $' + s.price.toFixed(2) + ', cost $' + s.cost.toFixed(2) + ' a day. Model ' + c.model + ', code ' + c.code.slice(0, 16) + '…, tie rules ' + c.ties.slice(0, 16) + '….',
    'Panel: ' + p.panel.range.join(' to ') + ', ' + n0(p.panel.sites) + ' sites, ' + p.panel.daysWithoutUsageSource + ' days without a usage source, sampling identity `' + p.panel.identity + '`. Basis: ' + p.basis.label + '.', '',
    table(['Decision', 'Lookback from', 'History ends', 'Scored', 'Lookback days verified', 'Sites with any report', 'All 14 days', 'Eligible', 'Share eligible', 'Boards', 'Usable past weeks (boards×weeks)', 'Day-21 follow-up'],
      p.dates.map(d => [d.date, d.firstLookbackDay, d.lastHistoryDay, d.scored.join(' to '), d.lookbackVerifiedDays, n0(d.sitesWithAnyReport), n0(d.completeInWindow), n0(d.eligible),
        d.sitesWithAnyReport ? f(100 * d.eligible / d.sitesWithAnyReport, 1) + '%' : '–', d.boards, weeksText(d.usableWeeks), d.followUp])), '',
    'Over the ' + t.dates + ' dates: ' + n0(t.eligibleSiteDates) + ' eligible site-dates of ' + n0(t.siteDatesWithAnyReport) + ' with any report in the 14 days (' + f(100 * t.eligibleSiteDates / t.siteDatesWithAnyReport, 1) + '%). The boards sample ' + n0(t.sampledPlaces) + ' places, ' + f(100 * t.sampledPlaces / t.eligibleSiteDates, 2) + '% of the eligible site-dates. One hotspot can be counted on several dates.',
    'Boards by usable past weeks: ' + weeksText(t.usableWeeks) + ' (' + t.boards + ' of ' + t.boardsExpected + ' boards). A board with k usable weeks plans over k×k week pairs.',
    'Day-21 figures are read on the dates whose follow-ups share no day and touch no day already seen: ' + p.cleanFollowUpDates.join(', ') + '.', ''].join('\n') + '\n';
}

function markdown(r) {
  const c = r.plan.config, p = r.primary, cand = r.summary.policies[c.candidate], eq = r.summary.policies[c.baseline], rob = r.summary.policies[c.comparison];
  const out = ['# Development comparison' + (r.generated ? ', ' + r.generated : ''), '', r.measured ? REAL : FAKE, '',
    'Plan file written ' + r.plan.written + ' (' + r.plan.digest.slice(0, 16) + '…), before any score. Configuration `' + c.name + '` (' + c.digest.slice(0, 16) + '…). ' + r.manifest.boards + ' of ' + r.manifest.expected + ' boards were written down before outcomes were read.',
    'Candidate: **' + r.labels[c.candidate] + '**. Baseline: **' + r.labels[c.baseline] + '**. Both schedule exactly ' + c.settings.budget + ' whole HNT on every board. Fixed planning price $' + c.settings.price.toFixed(2) + ', which is a what-if: no day in this period had a price that high.',
    'Panel basis: ' + r.basis.label + '. ' + r.basis.why, ''];
  if (p.state !== 'complete') { out.push('## No comparison', '', 'The shared scorer gives no verdict: ' + p.reason + '. No comparative number is shown.', ''); return out.join('\n') + '\n'; }
  out.push('## The primary measure', '',
    'Pooled traffic served over the 14 funded days, candidate minus equal shares, added over all ' + r.manifest.boards + ' boards: **' + signed(gbOf(p.pooledBytes)) + ' GB**. Equal shares served ' + f(eq.pooledServedGb) + ' GB of ' + f(eq.pooledServedGb / (eq.pooledShare / 100)) + ' GB of demand (' + f(eq.pooledShare) + '%); the candidate served ' + f(cand.pooledServedGb) + ' GB (' + f(cand.pooledShare) + '%).',
    'Dates ahead / level / behind on pooled GB: **' + p.datesAhead + ' / ' + p.datesLevel + ' / ' + p.datesBehind + '** of ' + p.byDate.length + '. With a missing report filled by the same weekday from before the decision (carry): ' + signed(gbOf(p.carryBytes)) + ' GB.',
    'This is a description of fifteen development dates. The words "supported" and "not supported" belong to the five reserved dates only and are not used here.', '',
    table(['Decision', 'Scored', 'Eligible', 'Usable weeks (boards×weeks)', 'Demand GB', 'Equal GB', 'Candidate GB', 'Candidate − equal (GB)', 'Carry (GB)', 'Total without this date (GB)', 'Boards ahead / behind', 'HNT paid: candidate / equal'],
      p.byDate.map(d => { const x = r.perDate.find(q => q.date === d.date); return [d.date, x.scored.join(' to '), n0(x.eligible), weeksText(x.usableWeeks), f(x.demandGb), f(x.equalGb), f(x.candidateGb), signed(gbOf(d.bytes)), signed(gbOf(d.carryBytes)), signed(gbOf(d.withoutBytes)),
        x.boardsAhead + ' / ' + x.boardsBehind, f(x.candidatePaidHnt, 1) + ' / ' + f(x.equalPaidHnt, 1)]; })), '',
    '## Beside it', '',
    table(['Plan', 'Pooled GB vs equal', 'Dates ahead / behind', 'Pooled share served', 'Mean board share', 'Worst date (GB)', 'At $' + f(eq.lowestPrice.price) + ' (GB vs equal)', 'HNT scheduled', 'HNT paid', 'Online day 14 (mean per board)', 'Site-days open', 'Hindsight regret (GB)', 'Sign holds without any one date'],
      Object.entries(r.summary.policies).map(([name, v]) => [r.labels[name] || L.LABELS[name] || name, name === c.baseline ? '–' : v.sameScheduledAsEqual ? signed(v.pooledVsEqualGb) : signed(v.pooledVsEqualGb) + ' (schedules ' + n0(v.scheduledHnt) + ' HNT, not like for like)',
        name === c.baseline ? '–' : v.periodsAhead + ' / ' + v.periodsBehind, f(v.pooledShare) + '%', f(v.meanBoardShare) + '%', name === c.baseline ? '–' : signed(v.worstPeriod.vsEqualGb), name === c.baseline ? '–' : signed(v.lowestPrice.pooledVsEqualGb),
        n0(v.scheduledHnt), f(v.paidHnt, 1), f(v.onlineDay14), n0(v.siteDays), f(v.hindsightRegretGb), name === c.baseline || name === 'none' ? '–' : v.signHoldsWithoutAnyOneDate ? 'yes' : 'no'])), '',
    '"No grants" and the hindsight bound are references, not plans anyone proposes. Mean board share counts a small board as much as a large one and can point the other way from pooled GB; pooled GB decides every date.', '');
  const ra = r.comparison.robustAgainstEqual, er = r.comparison.exactAgainstRobust;
  if (ra.state === 'complete' && er.state === 'complete') out.push('### Exact week pairs against 200 random draws', '',
    'The older version draws 200 week pairs at random. Against equal shares it gives ' + signed(gbOf(ra.pooledBytes)) + ' GB (' + ra.datesAhead + ' dates ahead, ' + ra.datesBehind + ' behind). The exact version against the random-draw version: ' + signed(gbOf(er.pooledBytes)) + ' GB (' + er.datesAhead + ' ahead, ' + er.datesBehind + ' behind, ' + er.datesLevel + ' level). This is a labelled development comparison, not a second candidate.', '');
  out.push('### Thin boards', '', 'A board plans over every ordered pair of its usable past weeks. Fewer usable weeks means fewer possible futures.', '',
    table(['Usable weeks', 'Week pairs', 'Boards', 'Share of demand', 'Candidate − equal (GB)', 'Carry (GB)', 'Boards ahead / level / behind'],
      r.byUsableWeeks.map(k => [k.usableWeeks, k.pairs, k.boards, f(100 * k.shareOfDemand, 1) + '%', signed(gbOf(k.bytes)), signed(gbOf(k.carryBytes)), k.boardsAhead + ' / ' + k.boardsLevel + ' / ' + k.boardsBehind])), '');
  const a = r.accounting, m = r.missingRules;
  out.push('### What the scored site-days were made of', '',
    n0(a.siteDays) + ' site-days on ' + n0(a.sites) + ' board places: ' + n0(a.reported) + ' reported (' + n0(a.recordedZero) + ' a recorded zero), ' + n0(a.noReport) + ' with no report, ' + n0(a.noUsageSource) + ' on days with no usage source. ' + n0(a.sitesWithGap) + ' places had at least one missing report. A missing report is scored as no traffic; the site is not assumed to have closed.', '',
    table(['Rule for a missing site-day', 'Boards', 'Missing site-days', 'Sites left out', 'Candidate vs equal (GB)', 'Like for like'],
      Object.entries(m).map(([rule, v]) => [{zero: 'No traffic (the primary rule)', carry: 'Same weekday from before the decision', drop: 'Leave the site out (descriptive only: uses the future)'}[rule], v.boards, n0(v.missingSiteDays), n0(v.sitesDropped),
        v.policies[c.candidate] ? signed(v.policies[c.candidate].vsEqualGb) : '–', v.policies[c.candidate] && v.policies[c.candidate].equalBudget ? 'yes' : 'no: budgets differ'])), '');
  const after = cand.afterFunding, ea = eq.afterFunding;
  out.push('### After the grants stop (secondary)', '',
    'Read under the written tie rules. Dates whose 21-day windows share no day and touch no day already seen: ' + r.cleanFollowUpDates.join(', ') + '.', '',
    table(['', 'Periods', 'Boards', 'Candidate online day 14', 'Candidate online day 21', 'Equal online day 21', 'Candidate − equal on day 21', 'Week-three traffic served: candidate', 'Equal', 'Week three vs equal (GB)'],
      [['Clean, separate periods', after.independent, ea.independent], ['All followed periods (adjacent ones share 7 days; 2026-08-24 runs into days already seen)', after.all, ea.all]].map(([name, x, e]) =>
        x ? [name, x.periods, x.boards, f(x.onlineDay14), f(x.onlineDay21), f(e.onlineDay21), signed(x.vsEqualOnlineDay21), f(x.weekThreeShare) + '%', f(e.weekThreeShare) + '%', signed(x.weekThreeVsEqualGb)] : [name, 0, 0, '–', '–', '–', '–', '–', '–', '–'])), '',
    '### Checks', '',
    '- Late reports hidden from decisions: ' + n0(r.unseen.lateReports) + '. Corrections hidden: ' + n0(r.unseen.corrections) + '.',
    '- Leak check: ' + (r.leakCheck ? r.leakCheck.leaks.length + ' of ' + r.leakCheck.decisions + ' decisions moved when every later record was rewritten.' : 'not run.'),
    '- Every board: both plans scheduled exactly ' + c.settings.budget + ' HNT, or the scorer would have refused.',
    ...r.limits.map(x => '- ' + x), '');
  return out.join('\n') + '\n';
}

function writeOnce(files, force) {
  const changed = Object.entries(files).filter(([file, body]) => fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== body).map(([file]) => path.relative(process.cwd(), file));
  if (changed.length && !force) throw Error(changed.join(' and ') + ' already exist with different contents. Nothing was written. Use --date for a new copy.');
  for (const [file, body] of Object.entries(files)) fs.writeFileSync(file, body);
}

if (require.main === module) {
  try {
    const argv = process.argv.slice(2), what = argv[0], at = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
    const date = at('--date') || new Date().toISOString().slice(0, 10), out = path.resolve(at('--out') || path.join(__dirname, 'reports'));
    const load = () => { if (!at('--panel')) throw Error('Give --panel, a private development panel exported by pipeline/panel.py'); return W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(at('--panel')), 'utf8'))); };
    if (what === 'plan') {
      const p = plan(load(), CONFIG, date), base = path.join(out, date + '-development-plan');
      writeOnce({[base + '.json']: JSON.stringify(p) + '\n', [base + '.md']: planMarkdown(p)});
      console.log('Wrote ' + path.relative(process.cwd(), base) + '.json and .md. No plan was made and nothing was scored.');
    } else if (what === 'run') {
      if (!at('--plan')) throw Error('Give --plan, the plan file written by the first step');
      const r = run(load(), JSON.parse(fs.readFileSync(path.resolve(at('--plan')), 'utf8')), CONFIG, {date}), base = path.join(out, date + '-development');
      writeOnce({[base + '.json']: JSON.stringify(r) + '\n', [base + '.md']: markdown(r)});
      console.log('Wrote ' + path.relative(process.cwd(), base) + '.json and .md');
    } else if (what === 'rehearse') {
      const r = rehearse(Number(argv[1]) || 1);
      if (at('--out')) { fs.mkdirSync(out, {recursive: true}); writeOnce({[path.join(out, 'rehearsal-development-plan.md')]: planMarkdown(r.planned), [path.join(out, 'rehearsal-development.md')]: markdown(r.result)}, true); }
      const p = r.result.primary;
      console.log('REHEARSAL ON A MADE-UP PANEL. Nothing below is evidence about Helium.');
      console.log(p.state === 'complete' ? r.result.manifest.boards + ' boards on ' + p.byDate.length + ' dates, ' + p.byDate[0].date + ' to ' + p.byDate[p.byDate.length - 1].date + '. Made-up primary: ' + signed(gbOf(p.pooledBytes)) + ' GB, ' + p.datesAhead + ' dates ahead, ' + p.datesBehind + ' behind. Leak check: ' + r.result.leakCheck.leaks.length + ' moved.'
        : 'No comparison: ' + p.reason);
    } else console.log('node research/development.js plan --panel FILE [--date D]\nnode research/development.js run --panel FILE --plan FILE [--date D]\nnode research/development.js rehearse [seed]');
  } catch (e) { console.error(e.message); process.exit(1); }
}
module.exports = {CONFIG, LAST_SCORED, digestOf, cleanFollowUps, check, plan, run, rehearse, planMarkdown, markdown};
