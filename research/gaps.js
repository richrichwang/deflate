/* Reporting gaps: sites that stop sending usage reports, and whether they
   come back.

   A reporting gap is a fact about the data. It is NOT a shutdown. A site can
   be silent because it is off, because it moved, because its backhaul failed,
   because it carried nothing that Helium records, or because a report was
   lost. Nothing here says which, and nothing here measures the effect of any
   payment.

   The definition below was approved by Richard on 2026-12-29, before any
   real history was looked at. Approving the definition is not approving a
   run: the study still refuses real history until that is decided too. */
'use strict';
const L = require('./lib.js'), W = require('./walkforward.js');

const DEFINITION = Object.freeze({
  threshold: 14,            // calendar days in a row with no usage report, every one of them covered
  compare: Object.freeze([7, 28]),     // sensitivity checks, never swapped in afterwards
  returnWithin: 28,         // days after the gap qualifies in which any report counts as a return
  followUp: 'calendar',     // 'calendar': the next 28 calendar days. 'covered': the next 28 covered days (sensitivity only)
  pre: 28,                  // days before the silence used to describe the site
  // Average daily traffic over the pre-period. 12.5 GB a day is where fee
  // income alone covers the game's $1.25 cost.
  groups: Object.freeze([{name: 'no traffic', below: 1e-12}, {name: 'under 1 GB a day', below: 1}, {name: '1 to 12.5 GB a day', below: 12.5}, {name: '12.5 GB a day or more', below: Infinity}]),
  approved: true, approvedOn: '2026-12-29',
});
// The rules, in words, exactly as the code applies them.
const RULES = Object.freeze([
  'A usage report of zero bytes is a report. It ends the silence.',
  'A gap needs 14 calendar days in a row with no report, and the usage source must be verified on every one of them. A day that could not be verified breaks the run: the count starts again the next day.',
  'A gap qualifies on the 14th day of the first such run. One silence is counted once, however long it lasts.',
  'Only a site that had reported at least once before the silence can have a gap. A site never seen is not counted.',
  'A return is any usage report in the 28 calendar days after the gap qualifies.',
  'If no return is seen and any of those 28 days is past the end of the data or could not be verified, the outcome is unknown (censored). It is never counted as "not returned".',
  'The return rate is taken only over gaps whose whole 28-day follow-up could be watched. A gap near the end of the data that happened to return early is not in it either: counting early returns and leaving out the slow ones would push the rate up.',
  'Sensitivity check: the same gaps, followed for the next 28 covered days instead. An unverified day is skipped and the window runs longer.',
  'A site can have more than one gap. Each is counted once, on the day it qualifies. Sites affected and repeat gaps are counted apart.',
  'Monthly risk uses one cohort per month, fixed before the month starts: sites with a report in the 28 days before it, all 28 of them verified. A site already 14 days into a silence is not at risk of starting one.',
  'A share of earlier traffic is the 28-day baseline traffic of the sites that went silent, over the baseline traffic of every site at risk, on the same 28 days. Each site counts once. If the baseline carried no traffic there is no share.',
  // Added 2026-12-30 after the second review.
  'A month has a risk, a share and group rates only when three stretches of days are all in the data and all verified: the 28 days before the month, every day of the month, and the days after it that a silence starting on its last day needs to reach the threshold (13 days at 14). Only then has every silence that began in the month had time to become a gap. Otherwise the month is marked incomplete and has no rate. It is never shown as zero. A month cut off by the start or the end of the data is incomplete.',
  'Counts from an incomplete month are kept apart, labelled "so far". They are not an estimate and no rate is made from them.',
  'A month has its own return rate, for the gaps whose silence began in that month. It is reported only when every day of the month and every day through 28 days after its last possible gap (the last day of the month, plus 13, plus 28 at 14) is in the data and verified. Otherwise it is marked incomplete. The rate over all fully followed gaps is kept beside it, unchanged.',
  'An alert on the morning is not the same as a gap. Alerts are counted from the reports that had arrived by that morning. They are then split in two: those that are still a gap in the final data, and those that a late report filled.',
  'Silence is only silence. A gap says that no report was received. It does not say the site was switched off, removed or out of business, and nothing here says why it was silent.',
]);
// The label on every count from a month that could not be watched to the end.
const SO_FAR = 'Counted so far. Not an estimate: the month could not be watched to the end.';

const RESERVED_FROM = require('./protocol.json').evaluation.decisions[0], RESERVED_TO = require('./protocol.json').evaluation.persistenceThrough;
const reserved = panel => panel.days.some(d => d >= RESERVED_FROM && d <= RESERVED_TO);
const month = day => day.slice(0, 7);

// ------------------------------------------------------------ which months can be reported

const DAY_MS = 86400000;
// Can every day from `from` to `to` be used? Days are numbered from the first
// day of the panel, so a day before the data has a negative number.
// Returns null if every day is in the data and verified. If not, returns the
// reason in plain words.
function cannotUse(panel, from, to, what) {
  const n = panel.days.length, zero = Date.parse(panel.days[0] + 'T00:00:00Z'), date = i => new Date(zero + i * DAY_MS).toISOString().slice(0, 10);
  if (from < 0) return what + ' starts before the data (needs ' + date(from) + ', data starts ' + panel.days[0] + ')';
  if (to >= n) return what + ' runs past the end of the data (needs ' + date(to) + ', data ends ' + panel.days[n - 1] + ')';
  for (let d = from; d <= to; d++) if (!panel.source[d]) return 'a day in ' + what + ' could not be verified (' + panel.days[d] + ')';
  return null;
}
// The four checks for one calendar month ('2026-09'). Each is null when it
// passes, or the reason it fails.
//   whole     every day of the month
//   follow    the threshold - 1 days after the month. A silence that starts on
//             the last day of the month reaches the threshold on the last of them
//   baseline  the `pre` days before the month, used to form the cohort
//   returns   the days after the month through the end of the last possible
//             return window: threshold - 1 days, then `returnWithin` more
function checks(panel, key, threshold, def) {
  const zero = Date.parse(panel.days[0] + 'T00:00:00Z'), [y, m] = key.split('-').map(Number);
  const first = (Date.UTC(y, m - 1, 1) - zero) / DAY_MS, last = (Date.UTC(y, m, 0) - zero) / DAY_MS;      // day 0 of the next month is the last day of this one
  const whole = cannotUse(panel, first, last, 'the month');
  return {whole, follow: cannotUse(panel, last + 1, last + threshold - 1, 'the follow-up'),
    // A month that starts before the data has no baseline either. The month's own reason is the one shown.
    baseline: whole ? null : cannotUse(panel, first - def.pre, first - 1, 'the ' + def.pre + '-day baseline'),
    returns: cannotUse(panel, last + 1, last + threshold - 1 + def.returnWithin, 'the return follow-up')};
}
// For each calendar month the panel touches: can its risk be reported, and
// can its return rate? Decided by the calendar and the source flags alone.
// No report and no outcome is read here.
//   risk     the month, its follow-up and its baseline can all be used
//   returns  the month and its longer return follow-up can be used. This needs
//            no baseline, because it is a rate over gaps, not over a cohort
//   why      the reason for each "no", in plain words. null where the answer is yes
function availability(panel, threshold = DEFINITION.threshold, def = DEFINITION) {
  return [...new Set(panel.days.map(month))].map(key => {
    const c = checks(panel, key, threshold, def), risk = c.whole || c.follow || c.baseline, returns = c.whole || c.returns;
    return {month: key, risk: risk === null, returns: returns === null, why: {risk, returns}};
  });
}

// What happened after a gap qualified on day d. `calendar` looks at the next
// `returnWithin` calendar days and is unknown if any of them could not be
// checked. `covered` skips unverified days and looks further instead.
function follow(panel, s, d, def) {
  const n = panel.days.length;
  let back = null, covered = 0, last = d, unknown = false;
  if (def.followUp === 'covered') {
    for (let x = d + 1; x < n && covered < def.returnWithin; x++) {
      if (!panel.source[x]) continue;
      covered++; last = x;
      if (s.bytes[x] !== null) { back = x; break; }
    }
    unknown = covered < def.returnWithin;
  } else if (def.followUp === 'calendar') {
    for (let x = d + 1; x <= d + def.returnWithin; x++) {
      last = Math.min(x, n - 1);
      if (x >= n || !panel.source[x]) { unknown = true; continue; }
      if (s.bytes[x] !== null) { back = x; break; }
    }
  } else throw RangeError('Follow-up is "calendar" or "covered"');
  // Could the whole follow-up be watched, whatever happened in it? This is
  // decided by the calendar and the source alone, never by the outcome.
  const observable = def.followUp === 'covered' ? panel.source.slice(d + 1).filter(Boolean).length >= def.returnWithin
    : d + def.returnWithin < n && panel.source.slice(d + 1, d + def.returnWithin + 1).every(Boolean);
  return {back, observable, outcome: back !== null ? 'returned' : unknown ? 'incomplete' : 'not returned', windowEnds: back !== null ? back : last};
}

// Every gap in one panel at one threshold.
function find(panel, threshold, def = DEFINITION) {
  const n = panel.days.length, events = [];
  for (const s of panel.sites) {
    // run: covered silent days in a row. since: the first silent day after the
    // last report. counted: this silence already has its gap.
    let run = 0, since = null, seen = false, counted = false;
    for (let d = 0; d < n; d++) {
      if (!panel.source[d]) { run = 0; continue; }                    // unknown: the run of verified days is broken
      if (s.bytes[d] !== null) { run = 0; since = null; seen = true; counted = false; continue; }
      if (!seen) continue;
      if (since === null) since = d;
      if (++run < threshold || counted) continue;
      counted = true;
      const after = follow(panel, s, d, def);
      // Pre-period: the `pre` calendar days before the first silent day.
      const lo = since - def.pre;
      let bytes = 0, days = 0;
      for (let x = Math.max(0, lo); x < since; x++) if (panel.source[x] && s.bytes[x] !== null) { bytes += s.bytes[x]; days++; }
      events.push({id: s.id, start: since, runFrom: d - threshold + 1, declared: d, back: after.back, observable: after.observable, outcome: after.outcome, windowEnds: after.windowEnds,
        daysToReturn: after.back === null ? null : after.back - d, preBytes: bytes, preDays: days, preKnown: lo >= 0});
    }
  }
  return events;
}
// Alerts as they would have looked on the morning after, counting only reports
// that had arrived by then. Late reports make some of these vanish later.
// "Had arrived" is the harness's own as-of rule: any version of the report
// counts, so a zero that was later corrected upward was still a report.
//
// An alert is not a gap. So the answer has three numbers, never one:
//   alertsAtTheTime  alerts that really were raised on some morning
//   laterConfirmed   of those, the ones find() also has in the final data, for the same site on the same day
//   vanishedLater    the rest. A report for one of the silent days arrived after the alert
const SEEN_MEANING = Object.freeze({
  alertsAtTheTime: 'Alerts on the morning: sites that looked silent for the whole threshold, judged only from reports that had arrived by then.',
  laterConfirmed: 'Of those alerts, the ones that are still a gap in the final data.',
  vanishedLater: 'Of those alerts, the ones that a late report filled afterwards. They are not gaps in the final data.',
});
function seenAtTheTime(panel, threshold) {
  const n = panel.days.length, final = new Map();
  for (const e of find(panel, threshold)) final.set(e.id, (final.get(e.id) || new Set()).add(e.declared));
  let alerts = 0, confirmed = 0;
  for (const s of panel.sites) {
    const first = W.firstVisible(s);
    for (let q = threshold - 1; q < n; q++) {
      const known = d => first[d] !== null && first[d] <= q + 1;
      // The last report visible that morning, then the first day after it that
      // completes a run of `threshold` verified silent days. Counted if that day is q.
      let r = q;
      while (r >= 0 && !known(r)) r--;
      if (r < 0) continue;
      let run = 0, hit = null;
      for (let d = r + 1; d <= q && hit === null; d++) { run = panel.source[d] ? run + 1 : 0; if (run === threshold) hit = d; }
      if (hit !== q) continue;
      alerts++;
      // Still a gap in the final data? Only if no report for those days ever came.
      if (final.has(s.id) && final.get(s.id).has(q)) confirmed++;
    }
  }
  return {alertsAtTheTime: alerts, laterConfirmed: confirmed, vanishedLater: alerts - confirmed, meaning: SEEN_MEANING};
}

// Follow-up, counted so that the rate cannot be flattered. `fullyFollowed`
// gaps are the ones whose whole window could be watched. Only they have a
// rate. The rest are listed with what has been seen so far, and no rate.
function tally(list) {
  const full = list.filter(e => e.observable), part = list.filter(e => !e.observable), back = full.filter(e => e.outcome === 'returned');
  return {gaps: list.length, sitesAffected: new Set(list.map(e => e.id)).size, repeatGaps: list.length - new Set(list.map(e => e.id)).size,
    fullyFollowed: full.length, returned: back.length, notReturned: full.length - back.length,
    returnRate: full.length ? back.length / full.length : null,
    medianDaysToReturn: back.length ? back.map(e => e.daysToReturn).sort((a, b) => a - b)[Math.floor(back.length / 2)] : null,
    partlyFollowed: {gaps: part.length, returnedSoFar: part.filter(e => e.outcome === 'returned').length}};
}

// The return rate for one month: the gaps whose silence began in it. `why` is
// null when every one of them could be followed for the whole return window,
// or the reason they could not. With a reason there is no rate at all: an
// early return would be counted and a slow one could not be seen yet.
function returnCohort(mine, why) {
  const back = mine.filter(e => e.outcome === 'returned').length;
  if (why) return {observable: false, incomplete: why, gaps: null, returned: null, notReturned: null, returnRate: null, soFar: {note: SO_FAR, gaps: mine.length, returned: back}};
  return {observable: true, incomplete: null, gaps: mine.length, returned: back, notReturned: mine.filter(e => e.outcome === 'not returned').length, returnRate: mine.length ? back / mine.length : null};
}

// Month by month: who could have started a gap, and who did.
//   cohort     sites with a report in the 28 days before the month. Fixed
//              before the month begins; needs all 28 days verified
//   atRisk     the cohort without sites already `threshold` days into a silence
//   incidentSites   at-risk sites whose silence began this month and became a gap. A site counts once
//   repeatGaps      their second and later gaps that began this month
//   gapsOutsideAtRisk  gaps that began this month at sites not at risk (new sites, sites back from a gap, months with no cohort)
// So gapsStarting = incidentSites + repeatGaps + gapsOutsideAtRisk, in every
// month that could be watched (`observable`, below).
// Traffic uses the same 28 baseline days for the numerator and the
// denominator, so shareOfBaselineTraffic is between 0 and 1, or null when the
// at-risk sites carried nothing.
//
// Added 2026-12-30 after the second review. A month is `observable` only when
// its baseline, every one of its days and its follow-up could all be used
// (see `checks`). If not:
//   observable  false
//   incomplete  the reason, in plain words
//   incidentRisk, shareOfBaselineTraffic and every group rate are null. Never 0
//   incidentSites and repeatGaps are null too: they are not finished counts
//   soFar       what has been counted up to now, if the month or its follow-up
//               was cut short. A diagnostic, not an estimate. gapsStarting and
//               gapsOutsideAtRisk move here as well
// A month that was fully watched but has no usable baseline keeps
// gapsStarting: those gaps are all known. It just has no cohort to divide by.
//   returns     the month's own return rate (see `returnCohort`)
function monthly(panel, threshold = DEFINITION.threshold, def = DEFINITION) {
  const events = find(panel, threshold, def), n = panel.days.length, firsts = [];
  panel.days.forEach((d, i) => { if (!i || month(d) !== month(panel.days[i - 1])) firsts.push(i); });
  const size = bytes => def.groups.findIndex(g => bytes / 1e9 / def.pre < g.below);
  const months = firsts.map((f, k) => {
    const end = k + 1 < firsts.length ? firsts[k + 1] : n, mine = events.filter(e => e.start >= f && e.start < end), lo = f - def.pre;
    const c = checks(panel, month(panel.days[f]), threshold, def), incomplete = c.whole || c.follow || c.baseline;
    // watched: every silence that began this month has had time to become a gap, so the gap counts are final.
    const watched = !c.whole && !c.follow;
    // Take the results out of a month that cannot be reported, so that none of them can be read as a zero.
    const finish = out => {
      if (incomplete === null) return out;
      const soFar = watched ? {} : {soFar: {note: SO_FAR, gapsStarting: out.gapsStarting, incidentSites: out.incidentSites, repeatGaps: out.repeatGaps, gapsOutsideAtRisk: out.gapsOutsideAtRisk}};
      return {...out, incidentSites: null, incidentRisk: null, repeatGaps: null, gapsStarting: watched ? out.gapsStarting : null, gapsOutsideAtRisk: watched ? out.gapsOutsideAtRisk : null,
        incidentBaselineGb: null, shareOfBaselineTraffic: null, groups: out.groups.map(g => ({...g, incidentSites: null, incidentRisk: null, incidentBaselineGb: null})), ...soFar};
    };
    const groups = def.groups.map(g => ({name: g.name, cohort: 0, atRisk: 0, incidentSites: 0, incidentRisk: null, baselineGb: 0, incidentBaselineGb: 0}));
    const out = {month: month(panel.days[f]), baseline: lo < 0 ? 'before the data' : panel.source.slice(lo, f).every(Boolean) ? 'verified' : 'not verified',
      observable: incomplete === null, incomplete,
      cohort: 0, ongoing: 0, atRisk: 0, incidentSites: 0, incidentRisk: null, repeatGaps: 0, gapsStarting: mine.length, gapsOutsideAtRisk: 0,
      baselineGb: null, incidentBaselineGb: null, shareOfBaselineTraffic: null, groups, notInCohort: {}, returns: returnCohort(mine, c.whole || c.returns)};
    const reported = s => s.bytes.slice(Math.max(0, lo), f).some(v => v !== null);
    if (out.baseline !== 'verified') {
      // No cohort can be formed. The sites are counted so they are not lost, and every gap is outside the at-risk group.
      const sites = panel.sites.filter(reported).length;
      if (sites) out.notInCohort[lo < 0 ? 'baselineBeforeTheData' : 'baselineNotVerified'] = sites;
      out.gapsOutsideAtRisk = mine.length;
      // With no cohort there are no at-risk sites to count, so those two counts are unknown, not zero.
      return finish({...out, incidentSites: null, repeatGaps: null});
    }
    const count = new Map();
    for (const e of mine) count.set(e.id, (count.get(e.id) || 0) + 1);
    let base = 0, hit = 0, silent = 0, unseen = 0, inside = 0;
    for (const s of panel.sites) {
      if (!reported(s)) { if (s.bytes.slice(0, lo).some(v => v !== null)) silent++; else if (s.bytes.slice(f).some(v => v !== null)) unseen++; continue; }
      const past = s.bytes.slice(lo, f), bytes = L.sum(past.map(v => v || 0)), g = groups[size(bytes)];
      out.cohort++; g.cohort++;
      // Already in a gap: the last report is at least `threshold` verified days back.
      if (f - 1 - (lo + past.map(v => v !== null).lastIndexOf(true)) >= threshold) { out.ongoing++; continue; }
      out.atRisk++; g.atRisk++; g.baselineGb += bytes / 1e9; base += bytes;
      const gaps = count.get(s.id) || 0;
      if (!gaps) continue;
      out.incidentSites++; g.incidentSites++; g.incidentBaselineGb += bytes / 1e9; hit += bytes; out.repeatGaps += gaps - 1; inside += gaps;
    }
    for (const g of groups) g.incidentRisk = g.atRisk ? g.incidentSites / g.atRisk : null;
    if (silent) out.notInCohort.noReportInBaseline = silent;
    if (unseen) out.notInCohort.firstSeenLater = unseen;
    return finish({...out, incidentRisk: out.atRisk ? out.incidentSites / out.atRisk : null, gapsOutsideAtRisk: mine.length - inside,
      baselineGb: base / 1e9, incidentBaselineGb: hit / 1e9, shareOfBaselineTraffic: base > 0 ? hit / base : null});
  });
  return {threshold, months};
}

function summarize(panel, threshold, def = DEFINITION) {
  const events = find(panel, threshold, def);
  const group = e => !e.preKnown || !e.preDays ? 'pre-period not known' : def.groups.find(g => e.preBytes / 1e9 / def.pre < g.below).name;
  const names = [...def.groups.map(g => g.name), 'pre-period not known'];
  return {threshold, ...tally(events),
    // Gaps by the site's own traffic in the 28 days before its silence. These are counts of gaps, not shares of anything.
    groups: names.map(name => ({name, ...tally(events.filter(e => group(e) === name))})),
    months: monthly(panel, threshold, def).months,
    // Three labelled numbers, not one: alerts on the morning, those still a gap in the final data, those a late report filled.
    seenAtTheTime: seenAtTheTime(panel, threshold)};
}

// How the sensitivity follow-up (covered days) differs from the approved one
// (calendar days) for the same gaps: which windows run longer, and which
// outcomes change.
function compareFollowUps(panel, threshold, def = DEFINITION) {
  const a = find(panel, threshold, {...def, followUp: 'calendar'}), b = find(panel, threshold, {...def, followUp: 'covered'});
  const changed = {};
  let longer = 0, most = 0;
  a.forEach((e, i) => {
    const o = b[i];
    if (e.outcome !== o.outcome) { const k = e.outcome + ' -> ' + o.outcome; changed[k] = (changed[k] || 0) + 1; }
    // Only compare lengths where both watched to the end.
    if (e.back === null && o.back === null && o.windowEnds > e.windowEnds) { longer++; most = Math.max(most, o.windowEnds - e.windowEnds); }
  });
  return {threshold, gaps: a.length, windowsRunLonger: longer, mostExtraDays: most, outcomesChanged: changed};
}

function study(panel, def = DEFINITION, opt = {}) {
  const same = def.approved === true && ['threshold', 'returnWithin', 'followUp', 'pre'].every(k => def[k] === DEFINITION[k]) && String(def.compare) === String(DEFINITION.compare);
  if (panel.kind === 'history' && !same)
    throw Error('This reporting-gap definition is not the approved one. Nothing was analysed.');
  if (panel.kind === 'history' && opt.runOnHistory !== true)
    throw Error('The definition is approved, but running it on real history has not been approved yet. That is a separate decision. Nothing was analysed.');
  if (panel.kind === 'history' && reserved(panel) && opt.includeReserved !== true)
    throw Error('This panel reaches into the reserved evaluation days (from ' + RESERVED_FROM + '). Export one that ends the day before. Nothing was analysed.');
  const coverage = {days: panel.days.length, withoutUsageSource: panel.source.filter(ok => !ok).length, sites: panel.sites.length,
    reports: L.sum(panel.sites.map(s => s.bytes.filter(v => v !== null).length)), recordedZeros: L.sum(panel.sites.map(s => s.bytes.filter(v => v === 0).length))};
  return {kind: 'reporting gaps', measured: panel.kind === 'history', definition: {...def, compare: [...def.compare], groups: def.groups.map(g => ({...g}))}, rules: RULES, coverage,
    range: [panel.days[0], panel.days[panel.days.length - 1]],
    // Which months can be reported at each threshold, and why the others cannot. Calendar and source flags only.
    availability: [def.threshold, ...def.compare].sort((a, b) => a - b).map(t => ({threshold: t, months: availability(panel, t, def)})),
    results: [def.threshold, ...def.compare].sort((a, b) => a - b).map(t => summarize(panel, t, def)),
    // Secondary: the same gaps followed over covered days instead of calendar days.
    sensitivity: {followUp: 'covered', results: [def.threshold, ...def.compare].sort((a, b) => a - b).map(t => {
      const r = summarize(panel, t, {...def, followUp: 'covered'});
      return {threshold: t, gaps: r.gaps, fullyFollowed: r.fullyFollowed, returned: r.returned, notReturned: r.notReturned, partlyFollowed: r.partlyFollowed, returnRate: r.returnRate, medianDaysToReturn: r.medianDaysToReturn, ...compareFollowUps(panel, t, def)};
    })}};
}

module.exports = {DEFINITION, RULES, find, follow, availability, seenAtTheTime, tally, monthly, summarize, compareFollowUps, study};
