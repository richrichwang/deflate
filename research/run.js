#!/usr/bin/env node
/* Run the offline research and write one versioned report.

     node research/run.js                 all three parts, fixtures for the walk-forward
     node research/run.js price           one part: price | diagnostic | walkforward
     node research/run.js walkforward --panel .cache/panel.json
     node research/run.js walkforward --panel .cache/panel.json --buffer 1
     node research/run.js --open-final    also score the held-back final windows (made-up panels only)

   A real panel is run on the 17 dates of research/calendar.js MANIFEST and on
   no others. --buffer is the number of newest days a decision leaves out.
   Protocol 1.0 has none (0). With 0, real reports arrive too late and the run
   stops and says so. --buffer 1 is the clock proposed in
   research/PROTOCOL-AMENDMENT-DRAFT.md. It has not been approved, and a report
   made with it says so.

   Reads dist/rounds.json and, if asked, a private panel. Downloads nothing.
   Writes research/reports/<date>-validation.json and .md: totals and
   averages only, never a site's ID from a private panel. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const L = require('./lib.js'), Price = require('./price.js'), Diagnostic = require('./diagnostic.js');
const W = require('./walkforward.js'), Fixtures = require('./fixtures.js'), C = require('./calendar.js');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE_SEEDS = Object.freeze([1, 2, 3]);      // fixed before the first run
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, file))).digest('hex');

function args(argv) {
  const out = {parts: [], date: new Date().toISOString().slice(0, 10), out: path.join(__dirname, 'reports'), panel: null, openFinal: false, boards: null, write: true};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['price', 'diagnostic', 'walkforward'].includes(a)) out.parts.push(a);
    else if (a === '--panel') out.panel = argv[++i];
    else if (a === '--date') out.date = argv[++i];
    else if (a === '--out') out.out = path.resolve(argv[++i]);
    else if (a === '--boards') out.boards = Number(argv[++i]);
    else if (a === '--buffer') out.buffer = Number(argv[++i]);
    else if (a === '--open-final') out.openFinal = true;
    else if (a === '--no-write') out.write = false;
    else if (a === '--force') out.force = true;
    else throw Error('Unknown option ' + a);
  }
  if (!out.parts.length) out.parts = ['price', 'diagnostic', 'walkforward'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date)) throw Error('--date takes YYYY-MM-DD');
  return out;
}

// A walk-forward result with everything site-level removed.
function publicWalk(panel, result) {
  const step = s => ({date: s.date, asOfDay: s.decision.asOfDay, lastHistoryDay: s.decision.lastHistoryDay, decisionHash: s.decision.hash, skipped: s.decision.skipped || null,
    eligible: s.decision.eligible ?? null, boards: s.decision.boards ? s.decision.boards.length : 0, diagnostics: s.decision.diagnostics || null,
    lateReportsHidden: s.decision.unseen ? s.decision.unseen.late : 0, notYetVisible: s.decision.unseen ? s.decision.unseen.notYetVisible : 0, scored: s.outcome ? s.outcome.state : 'held back',
    window: s.outcome && s.outcome.from ? [s.outcome.from, s.outcome.to] : null});
  return {kind: panel.kind, provenance: panel.provenance, days: [panel.days[0], panel.days[panel.days.length - 1]], sites: panel.sites.length,
    sourceGaps: panel.days.filter((_, d) => !panel.source[d]), finalOpened: result.finalOpened,
    development: result.development.map(step), exposed: result.exposed.map(step), final: result.final.map(step), summary: result.summary};
}

function build(opt) {
  const rounds = require(path.join(ROOT, 'dist/rounds.json')), audit = require(path.join(ROOT, 'dist/audit.json'));
  const report = {
    report: 'signal-validation', generated: opt.date, model: {version: L.VERSION, engine: {...L.S.model}, defaults: {...L.DEFAULTS},
      files: Object.fromEntries(['dist/engine.js', 'dist/planner.js', 'dist/rounds.json'].map(f => [f, sha(f)]))},
    frozenBoards: {version: rounds.version, dates: [rounds.dates[0], rounds.dates[rounds.dates.length - 1]], snapshots: audit.snapshots},
  };
  if (opt.parts.includes('price')) {
    const r = Price.run(rounds.rounds), under = rounds.rounds.find(b => b.name === 'Underdogs');
    const days = under.sites.map(s => ({...s, bytes: s.bytes.slice(0, L.DAYS)}));
    const nominal = r.boards.find(b => b.name === 'Underdogs').sets.find(s => s.id === 'A').methods.nominal.grants;
    report.price = {...r, tally: Price.tally(r), underdogs: {from: 2, to: 1.75, crossings: Price.crossings(days, nominal, 2, 1.75)}};
  }
  if (opt.parts.includes('diagnostic')) report.diagnostic = Diagnostic.run(rounds.rounds);
  if (opt.parts.includes('walkforward')) {
    const cfg = {...W.PROTOCOL, openFinal: opt.openFinal, ...(opt.boards ? {boardsPerDecision: opt.boards} : {}), ...(opt.buffer ? {buffer: opt.buffer} : {})};
    // Real history runs under the ONE written development configuration (research/development.js): fifteen dates, the
    // buffer-day clock, one candidate. The two September dates whose outcomes were already seen are not scored at all.
    // Options that would change it are refused. The paired report itself comes from `node research/development.js`.
    const Dev = require('./development.js');
    const dated = p => {
      if (p.kind !== 'history') return cfg;
      if (opt.boards || opt.openFinal || (opt.buffer !== undefined && opt.buffer !== Dev.CONFIG.cfg.buffer)) throw Error('A real panel is run under the written development configuration. --boards, --open-final and another --buffer are not accepted.');
      Dev.check(p);                          // pinned source, the fifteen dates, 57 verified days behind each, nothing from October 5 on
      return Dev.CONFIG.cfg;
    };
    const panels = opt.panel ? [W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(opt.panel), 'utf8')))]
      : FIXTURE_SEEDS.map(seed => W.loadPanel(Fixtures.makePanel(seed)));
    const used = panels.length && panels.every(p => p.kind === 'history') ? dated(panels[0]) : cfg;
    report.walkforward = {protocol: {...used, policies: [...used.policies]}, labels: L.LABELS,
      clock: {buffer: used.buffer || 0, approved: !used.buffer, note: used.buffer ? 'Decisions leave out the newest ' + used.buffer + ' day(s). This clock is a proposal (research/PROTOCOL-AMENDMENT-DRAFT.md) and has not been approved.' : 'Protocol 1.0: history runs to the day before the decision.'},
      measured: panels.every(p => p.kind === 'history'),
      runs: panels.map(p => ({...publicWalk(p, W.walk(p, dated(p))), leakCheck: W.leakCheck(p, dated(p))}))};
  }
  return report;
}

// ------------------------------------------------------------ the readable copy

const f = (v, n = 2) => v === null || v === undefined ? '–' : v.toFixed(n);
const signed = (v, n = 2) => v === null || v === undefined ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(n);
const row = cells => '| ' + cells.join(' | ') + ' |';
const table = (head, rows) => [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

function markdown(r) {
  const out = ['# Deflate validation report, ' + r.generated, '',
    'Model ' + r.model.version + '. Frozen boards ' + r.frozenBoards.version + ' (' + r.frozenBoards.dates.join(' to ') + ').',
    'Every figure below is produced by `node research/run.js`. Nothing here is typed in by hand.', ''];
  if (r.price) {
    const p = r.price;
    out.push('## 1. Price experiment (known demand, uncertain price)', '',
      'Demand is the 14 visible days of each frozen board. One plan is chosen, then replayed unchanged at each price.',
      'Cells show traffic served and sites online on day 14.', '');
    for (const set of p.sets) {
      out.push('### Set ' + set.id + ': ' + set.label + ' ($' + set.prices.map(x => x.toFixed(2)).join(', $') + ')', '');
      out.push(table(['Board', 'Method', ...set.prices.map(x => 'At $' + x.toFixed(2)), 'Average', 'Worst', 'HNT scheduled', 'Average vs equal'],
        p.boards.flatMap(b => { const s = b.sets.find(x => x.id === set.id); return p.methods.map(m => { const v = s.methods[m];
          return [b.name, p.labels[m], ...v.at.map(a => f(a.share) + '% · ' + a.live), f(v.meanShare) + '%', f(v.worstShare) + '%', v.scheduled, signed(v.vsEqual.meanPoints) + ' pts']; }); })), '');
    }
    out.push('### How often each method beats equal shares', '',
      table(['Set', 'Method', 'Average: ahead / level / behind', 'Worst price: ahead / level / behind', 'Average gap (pts)', 'Range (pts)'],
        p.tally.filter(t => t.method !== 'none').map(t => [t.set, p.labels[t.method], t.mean.ahead + ' / ' + t.mean.level + ' / ' + t.mean.behind,
          t.worst.ahead + ' / ' + t.worst.level + ' / ' + t.worst.behind, signed(t.meanPoints.mean), signed(t.meanPoints.min) + ' to ' + signed(t.meanPoints.max)])), '');
    const u = p.underdogs;
    out.push('### Underdogs: the $2.00 plan replayed at $' + u.to.toFixed(2), '',
      table(['Site', 'HNT', 'Installment at $2.00', 'At $' + u.to.toFixed(2), 'Fees per day', 'Tightest morning at $2.00', 'Closes on day', 'Short by', 'Traffic lost (GB)', 'HNT needed at $' + u.to.toFixed(2)],
        u.crossings.map(c => [c.name, c.hnt, '$' + f(c.installmentFrom, 3), '$' + f(c.installmentTo, 3), '$' + f(c.feesPerDay, 3), '$' + f(c.slackFrom, 3) + ' spare',
          c.closedDay ?? 'stays open', c.short === null ? '–' : '$' + f(c.short, 3), f(c.lostBytes / 1e9), c.needsAtNewPrice ?? 'none within 100'])), '');
  }
  if (r.diagnostic) {
    const d = r.diagnostic;
    out.push('## 2. Teaching diagnostic (exploratory)', '',
      'Plan with September 7–13 repeated twice. Score on September 14–27. The cohort was chosen in hindsight, so treat this as an illustration.',
      'Cells show traffic served · sites online · HNT scheduled.', '');
    for (const price of d.prices) out.push('### At $' + price.toFixed(2), '',
      table(['Board', ...d.methods.map(m => d.labels[m])],
        d.boards.map(b => { const x = b.prices.find(q => q.price === price).results; return [b.name, ...d.methods.map(m => f(x[m].share) + '% · ' + x[m].live + ' · ' + x[m].scheduled)]; })), '');
  }
  if (r.walkforward) {
    const w = r.walkforward;
    out.push('## 3. Walk-forward benchmark', '',
      w.measured ? 'MEASURED on an exported history panel.' : '**SIMULATED.** These runs use invented fixture panels. They show that the harness works. They are not evidence about Helium.',
      w.clock ? w.clock.note : '', '');
    for (const run of w.runs) {
      const s = run.summary.development, c = s.counts;
      out.push('### ' + (run.kind === 'fixture' ? 'Fixture seed ' + run.provenance.seed : 'History panel') + ' (' + run.days.join(' to ') + ', ' + run.sites + ' sites)', '',
        'Development windows: ' + c.decisions + ' decided, ' + c.scored + ' scored, ' + c.skipped.length + ' skipped, ' + c.unscoreable.length + ' not scoreable. ' +
        c.boards + ' boards. ' + c.missingSiteDays + ' site-days had no report and were scored as no recorded traffic. ' +
        c.lateReportsHidden + ' late reports were hidden from decisions. ' + c.failedPolicyRuns + ' failed policy runs. ' +
        'Leak check: ' + run.leakCheck.leaks.length + ' of ' + run.leakCheck.decisions + ' decisions moved when the future was rewritten. ' +
        'Final block (' + run.final.length + ' windows): ' + (run.finalOpened ? 'opened.' : 'not scored.'), '');
      const rows = (sum) => Object.entries(sum.policies).map(([name, v]) => [w.labels[name] || name, f(v.share) + '%', f(v.live, 1), f(v.scheduled, 1), f(v.paid, 1),
        signed(v.vsEqualPoints.mean) + ' pts', v.interval95 ? signed(v.interval95[0]) + ' to ' + signed(v.interval95[1]) : '–',
        v.periodsAhead + ' / ' + v.periodsBehind + ' of ' + v.periods.length, v.boardsAhead + ' / ' + v.boardsBehind,
        v.worstPeriod ? signed(v.worstPeriod.vsEqualPoints) + ' pts' : '–', f(v.regretPoints), f(v.gbPerPaidHnt)]);
      const head = ['Policy', 'Served', 'Online', 'Scheduled', 'Paid', 'Vs equal', 'Rough 95% range', 'Periods ahead / behind', 'Boards ahead / behind', 'Worst period', 'Gap to hindsight (pts)', 'Extra GB per paid HNT'];
      out.push(table(head, rows(s)), '');
      if (run.summary.final) out.push('Final block, opened:', '', table(head, rows(run.summary.final)), '');
    }
  }
  return out.join('\n') + '\n';
}

function main(argv) {
  const opt = args(argv), report = build(opt);
  if (opt.write) {
    fs.mkdirSync(opt.out, {recursive: true});
    const base = path.join(opt.out, opt.date + '-validation' + (opt.parts.length === 3 ? '' : '-' + opt.parts.join('-')));
    const files = {[base + '.json']: JSON.stringify(report) + '\n', [base + '.md']: markdown(report)};      // compact JSON: the .md is the copy for reading
    // A report on disk is a record. It is never replaced by different numbers
    // unless you ask for that by name.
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
module.exports = {FIXTURE_SEEDS, args, build, markdown, main, publicWalk};
