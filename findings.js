/* Deflate Findings: the Network and the Results-and-evidence screen.

   One file, two halves.
   1. Pure logic (no DOM): reading the aggregate, formats, the matched sets, URL
      parameters, table rows, CSV text, the case summary and the trace of each
      chart. tests/findings.test.js loads this half in Node.
   2. mount(document): draws the page from the aggregate that
      tools/build_findings.py placed in the page.

   Every figure comes from dist/evidence.json. Nothing here is typed in by hand,
   and nothing reads or writes browser storage. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SignalFindings = api;
  if (typeof document !== 'undefined') api.mount(document);
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCHEMA = 'deflate-evidence-1';
  var COLUMNS = ['day', 'reportedTb', 'sitesWithTraffic', 'sitesReporting', 'priceUsd', 'hntPaid', 'sitesPaid'];
  var USAGE = ['reportedTb', 'sitesWithTraffic', 'sitesReporting'];
  var PAYMENTS = ['priceUsd', 'hntPaid', 'sitesPaid'];
  var PRICE_VIEWS = ['fixed', 'recorded'];
  var PARAMS = ['price', 'date', 'from', 'to', 'day'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAY_MS = 864e5;
  var MINUS = '\u2212';

  /* ---------- days ---------- */

  function parseDay(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text));
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : null;
  }
  function iso(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(day, n) { return iso(parseDay(day) + n * DAY_MS); }
  function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / DAY_MS); }

  /* ---------- formats: the same names and results as tools/build_findings.py ---------- */

  function grouped(value, places) {
    var parts = Math.abs(value).toFixed(places).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
  function signed(value, places) {
    var body = grouped(value, places);
    if (!/[1-9]/.test(body)) return body;
    return (value < 0 ? MINUS : '+') + body;
  }
  function plain(value, places) { return (value < 0 && /[1-9]/.test(grouped(value, places)) ? MINUS : '') + grouped(value, places); }
  function longDate(day) { var t = new Date(parseDay(day)); return MONTHS[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + t.getUTCFullYear(); }
  function monthDay(day) { var t = new Date(parseDay(day)); return MONTHS[t.getUTCMonth()] + ' ' + t.getUTCDate(); }
  function shortDay(day) { var t = new Date(parseDay(day)); return MONTHS[t.getUTCMonth()].slice(0, 3) + ' ' + t.getUTCDate(); }
  function shortDate(day) { return shortDay(day) + ', ' + day.slice(0, 4); }
  function monthYear(month) { return MONTHS[+month.slice(5, 7) - 1] + ' ' + month.slice(0, 4); }

  var FORMATS = {
    int: function (v) { return plain(v, 0); },
    n1: function (v) { return plain(v, 1); },
    n2: function (v) { return plain(v, 2); },
    n3: function (v) { return plain(v, 3); },
    s1: function (v) { return signed(v, 1); },
    s2: function (v) { return signed(v, 2); },
    usd: function (v) { return '$' + (Math.round(v) === v ? grouped(v, 0) : grouped(v, 2)); },
    usd2: function (v) { return '$' + grouped(v, 2); },
    usd4: function (v) { return '$' + grouped(v, 4); },
    pct1: function (v) { return plain(v, 1) + '%'; },
    pct2: function (v) { return plain(v, 2) + '%'; },
    date: longDate, md: monthDay, smd: shortDay, smdy: shortDate, month: monthYear,
    monthname: function (v) { return MONTHS[+v.slice(5, 7) - 1]; },
    count: function (v) { return plain(v.length, 0); },
    smdlist: function (v) { return v.map(shortDay).join(', '); },
    hash12: function (v) { return String(v).slice(0, 12); },
    text: function (v) { return String(v); }
  };
  function format(value, name) {
    if (!FORMATS[name]) throw new Error('Unknown format: ' + name);
    return FORMATS[name](value);
  }

  /* ---------- reading the aggregate ---------- */

  // "a.b.0.c" walks objects and lists. "a.b[].c" gives the list of c over every item of b.
  function get(data, path) {
    var parts = String(path).split('.'), at = [data], many = false;
    for (var i = 0; i < parts.length; i++) {
      var key = parts[i], each = /\[\]$/.test(key), next = [];
      if (each) key = key.slice(0, -2);
      for (var j = 0; j < at.length; j++) {
        var v = at[j] === null || at[j] === undefined ? undefined : at[j][key];
        if (each) { if (!Array.isArray(v)) return undefined; next = next.concat(v); } else next.push(v);
      }
      if (each) many = true;
      at = next;
    }
    for (var k = 0; k < at.length; k++) if (at[k] === undefined) return undefined;
    return many ? at : at[0];
  }

  function fileName(path) { return String(path).split(/[\\/]/).pop(); }
  // A command with every folder taken off, so the page names a script and never a place in the repository.
  function commandName(text) { return String(text).split(' ').map(fileName).join(' '); }
  // The copy of the aggregate the page carries: sources by file name and script name. tools/build_findings.py makes the same copy.
  function publicCopy(data) {
    var out = JSON.parse(JSON.stringify(data));
    out.sources.forEach(function (s) { s.file = fileName(s.file); s.madeBy = commandName(s.madeBy); });
    return out;
  }

  // Is this the aggregate this page was written for? A wrong or missing file gives the unavailable state.
  function validate(data) {
    function no(why) { return {ok: false, why: why}; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return no('The evidence file is missing or is not a JSON object.');
    if (data.schema !== SCHEMA) return no('The evidence file has schema "' + String(data.schema).slice(0, 40) + '". This page reads "' + SCHEMA + '".');
    var c = data.comparison, n = data.network, g = data.gaps, p = data.prices;
    if (!c || !Array.isArray(c.dates) || !c.dates.length || !c.totals || !c.design) return no('The comparison is missing from the evidence file.');
    if (!n || !Array.isArray(n.rows) || !n.rows.length || JSON.stringify(n.columns) !== JSON.stringify(COLUMNS)) return no('The network timeline is missing from the evidence file, or its columns changed.');
    if (!g || !Array.isArray(g.groups) || !g.groups.length || !g.episodes) return no('The reporting-gap tables are missing from the evidence file.');
    if (!p || !Array.isArray(data.sources) || !data.sources.length || !Array.isArray(data.range)) return no('The prices or the source list are missing from the evidence file.');
    for (var i = 0; i < n.rows.length; i++) {
      var r = n.rows[i];
      if (!Array.isArray(r) || r.length !== COLUMNS.length || parseDay(r[0]) === null) return no('Row ' + (i + 1) + ' of the network timeline is not a day with seven columns.');
      if (i && daysBetween(n.rows[i - 1][0], r[0]) !== 1) return no('The network timeline skips or repeats a day near ' + r[0] + '.');
    }
    for (var j = 0; j < c.dates.length; j++) {
      var d = c.dates[j];
      if (!d || parseDay(d.date) === null || !d.fixed || !d.recorded) return no('A decision date in the comparison is incomplete.');
    }
    return {ok: true};
  }

  function median(values) {
    var s = values.slice().sort(function (a, b) { return a - b; }), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function round(value, places) { return Number(value.toFixed(places)); }

  // The last two calendar months that the timeline covers from first day to last.
  function fullMonths(rows) {
    var by = {}, order = [];
    rows.forEach(function (r) { var m = r[0].slice(0, 7); if (!by[m]) { by[m] = []; order.push(m); } by[m].push(r); });
    return order.filter(function (m) {
      var days = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
      return by[m].length === days;
    }).slice(-2).map(function (m) {
      return {month: m, medianTb: median(by[m].map(function (r) { return r[1]; })), medianSites: median(by[m].map(function (r) { return r[2]; }))};
    });
  }

  // Figures worked out from fields, the same way tools/build_findings.py works them out. The test compares the two.
  function derive(data) {
    var c = data.comparison, d = c.design, t = c.totals, groups = data.gaps.groups, top = groups[groups.length - 1];
    function sum(key) { return groups.reduce(function (a, g) { return a + g[key]; }, 0); }
    var atRisk = sum('atRisk'), incidents = sum('incidentSites'), incidentGb = sum('incidentBaselineGb'), baselineGb = sum('baselineGb');
    var leftOut = c.dates.filter(function (x) { return x.recorded.state !== 'replayed'; }).map(function (x) { return x.date; });
    var months = fullMonths(data.network.rows), was = months[0], now = months[1];
    return {
      windowDays: d.fundedDays + d.followUpDays,
      firstFollowUpDay: d.fundedDays + 1,
      equalShareHnt: d.budgetHnt / d.sitesPerBoard,
      fundedCostUsd: d.dailyCostUsd * d.fundedDays,
      leftOut: leftOut[0],
      leftOutCount: leftOut.length,
      reportDate: fileName(data.sources[0].file).slice(0, 10),
      firstDecision: c.dates[0].date,
      lastDecision: c.dates[c.dates.length - 1].date,
      payments: {
        candidateUnpaidHnt: round(t.payments.scheduledHnt - t.payments.candidatePaidHnt, 2),
        baselineUnpaidHnt: round(t.payments.scheduledHnt - t.payments.baselinePaidHnt, 2),
        candidatePaidPct: round(100 * t.payments.candidatePaidHnt / t.payments.scheduledHnt, 2),
        baselinePaidPct: round(100 * t.payments.baselinePaidHnt / t.payments.scheduledHnt, 2)
      },
      missing: {
        noReportPct: round(100 * t.missingReports.noReport / t.missingReports.siteDays, 2),
        recordedZeroPct: round(100 * t.missingReports.recordedZero / t.missingReports.siteDays, 2)
      },
      gaps: {
        atRisk: atRisk, incidentSites: incidents, incidentBaselineGb: round(incidentGb, 1), baselineGb: round(baselineGb, 1),
        riskPct: round(100 * incidents / atRisk, 2),
        topSharePct: round(100 * top.incidentSites / incidents, 2),
        topGbSharePct: round(100 * top.incidentBaselineGb / incidentGb, 2),
        topBaselineSharePct: round(100 * top.baselineGb / baselineGb, 2),
        topRiskPct: round(100 * top.incidentSites / top.atRisk, 2),
        allGbSharePct: round(100 * incidentGb / baselineGb, 2),
        months: data.gaps.months.length,
        firstMonth: data.gaps.months[0], lastMonth: data.gaps.months[data.gaps.months.length - 1],
        notReturned: data.gaps.episodes.fullyFollowed - data.gaps.episodes.returned
      },
      months: {
        was: was.month, now: now.month,
        wasTb: round(was.medianTb, 2), nowTb: round(now.medianTb, 2), wasSites: was.medianSites, nowSites: now.medianSites,
        tbFallPct: round(100 * (1 - now.medianTb / was.medianTb), 1), sitesFallPct: round(100 * (1 - now.medianSites / was.medianSites), 1)
      }
    };
  }

  // A path that starts with "derived." reads the worked-out figures, any other path reads the aggregate.
  function lookup(data, path) {
    return path.indexOf('derived.') === 0 ? get(derive(data), path.slice(8)) : get(data, path);
  }

  /* ---------- the comparison and its matched sets ---------- */

  function isComparable(d) { return d.recorded.state === 'replayed'; }

  // One row per decision date for the chart. A date without a recorded-price result is out of BOTH views.
  function comparisonRows(data, price) {
    var other = price === 'fixed' ? 'recorded' : 'fixed';
    return data.comparison.dates.map(function (d) {
      var ok = isComparable(d);
      return {date: d.date, comparable: ok, value: ok ? d[price].diffGb : null, other: ok ? d[other].diffGb : null,
        status: ok ? 'comparable' : 'left out of both matched columns'};
    });
  }
  function niceMax(value) {
    if (!(value > 0)) return 1;
    var power = Math.pow(10, Math.floor(Math.log10(value))), unit = value / power;
    var step = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
    return step * power;
  }
  // One signed scale for both price views, so switching the view never changes the axis.
  function comparisonScale(data) {
    var most = 0;
    data.comparison.dates.forEach(function (d) {
      if (isComparable(d)) most = Math.max(most, Math.abs(d.fixed.diffGb), Math.abs(d.recorded.diffGb));
    });
    return niceMax(most);
  }
  function pooled(data, price) {
    return round(comparisonRows(data, price).reduce(function (a, r) { return a + (r.comparable ? r.value : 0); }, 0), 2);
  }
  function dateView(data, date) {
    var c = data.comparison, d = null;
    c.dates.forEach(function (x) { if (x.date === date) d = x; });
    if (!d) return null;
    var boards = d.boards, ok = isComparable(d);
    var view = {date: d.date, scored: d.scored.slice(), boards: boards, sites: boards * c.design.sitesPerBoard, comparable: ok, cleanFollowUp: !!d.cleanFollowUp,
      fixed: {diffGb: d.fixed.diffGb, candidateGb: d.fixed.candidateGb, equalGb: d.fixed.equalGb, boardsAhead: d.fixed.boardsAhead, boardsBehind: d.fixed.boardsBehind,
        boardsLevel: boards - d.fixed.boardsAhead - d.fixed.boardsBehind, countedIn: ok ? 'the matched set and the all-dates total' : 'the all-dates total only'}};
    view.recorded = ok
      ? {state: 'replayed', diffGb: d.recorded.diffGb, candidateGb: d.recorded.candidateGb, equalGb: d.recorded.equalGb, boardsAhead: d.recorded.boardsAhead, boardsBehind: d.recorded.boardsBehind,
        boardsLevel: boards - d.recorded.boardsAhead - d.recorded.boardsBehind, minPrice: d.recorded.minPrice, meanPrice: d.recorded.meanPrice, maxPrice: d.recorded.maxPrice}
      : {state: 'unavailable', why: d.recorded.why};
    return view;
  }

  /* ---------- the network timeline ---------- */

  function rowObject(row) {
    var o = {};
    COLUMNS.forEach(function (name, i) { o[name] = row[i] === undefined ? null : row[i]; });
    return o;
  }
  // "recorded" means every column has a record. A blank is named, never shown as zero.
  function rowStatus(o) {
    function none(keys) { return keys.filter(function (k) { return o[k] === null; }).length; }
    var u = none(USAGE), p = none(PAYMENTS);
    if (u === USAGE.length && p === PAYMENTS.length) return 'no records';
    if (u && p) return 'usage and payment records incomplete';
    if (u) return u === USAGE.length ? 'no usage records' : 'usage records incomplete';
    if (p) return p === PAYMENTS.length ? 'no payment records' : 'payment records incomplete';
    return 'recorded';
  }
  function dayIndex(data, day) {
    var first = data.network.rows[0][0], i = parseDay(day) === null ? -1 : daysBetween(first, day);
    return i >= 0 && i < data.network.rows.length && data.network.rows[i][0] === day ? i : -1;
  }
  function networkRange(data, from, to) {
    var a = dayIndex(data, from), b = dayIndex(data, to);
    if (a < 0 || b < 0 || a > b) return [];
    return data.network.rows.slice(a, b + 1).map(function (row) { var o = rowObject(row); o.status = rowStatus(o); return o; });
  }
  // Runs of days that have a value. A blank day ends a run: the line is never drawn across it.
  function runs(rows, key) {
    var out = [], run = null;
    rows.forEach(function (o, i) {
      if (o[key] === null) { run = null; return; }
      if (!run) { run = []; out.push(run); }
      run.push({i: i, v: o[key]});
    });
    return out;
  }
  function linePath(run, x, y) {
    return run.map(function (p, k) { return (k ? 'L' : 'M') + x(p.i).toFixed(1) + ' ' + y(p.v).toFixed(1); }).join('');
  }
  function areaPath(run, x, y, base) {
    return linePath(run, x, y) + 'L' + x(run[run.length - 1].i).toFixed(1) + ' ' + base.toFixed(1) + 'L' + x(run[0].i).toFixed(1) + ' ' + base.toFixed(1) + 'Z';
  }
  function missingWord(key) { return USAGE.indexOf(key) >= 0 ? 'no usage records' : 'no payment records'; }
  function blankDays(rows) { return rows.filter(function (o) { return o.status !== 'recorded'; }); }
  // Axis labels: the first day of each month, or every week or every day when the range is short.
  function dayTicks(from, to) {
    var n = daysBetween(from, to) + 1, out = [], i, day;
    if (n <= 10) { for (i = 0; i < n; i++) out.push({i: i, label: shortDay(addDays(from, i))}); return out; }
    for (i = 0; i < n; i++) {
      day = addDays(from, i);
      if (day.slice(8) === '01') out.push({i: i, label: MONTHS[+day.slice(5, 7) - 1].slice(0, 3) + (day.slice(5, 7) === '01' || !out.length ? ' ' + day.slice(0, 4) : '')});
    }
    if (out.length >= 2) return out;
    out = [];
    for (i = 0; i < n; i += 7) out.push({i: i, label: shortDay(addDays(from, i))});
    return out;
  }

  /* ---------- downloads ---------- */

  function csvCell(value) {
    if (value === null || value === undefined) return '';
    var s = String(value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvLine(cells) { return cells.map(csvCell).join(','); }
  function note(text) { return '"' + ('# ' + text).replace(/"/g, '""') + '"'; }
  function sourceFor(data, pattern) {
    for (var i = 0; i < data.sources.length; i++) if (pattern.test(data.sources[i].file)) return data.sources[i];
    return null;
  }
  var SOURCE = {development: /-development\.json$/, prices: /-development-prices\.json$/, gaps: /-gap-study\.json$/, history: /history\.json$/};
  function sourceLine(data, key) {
    var s = sourceFor(data, SOURCE[key]);
    return s ? fileName(s.file) + ' (sha256 ' + s.sha256 + ', written by ' + commandName(s.madeBy) + ')' : 'not listed';
  }

  var NETWORK_CSV = [
    ['date_utc', 'day'], ['reported_tb', 'reportedTb'], ['sites_with_traffic', 'sitesWithTraffic'], ['sites_reporting', 'sitesReporting'],
    ['price_usd_per_hnt', 'priceUsd'], ['hnt_paid', 'hntPaid'], ['sites_paid', 'sitesPaid']
  ];
  // The selected days as CSV. An empty cell is "no record" and the status column says so. A recorded zero is written 0.
  function csvNetwork(data, from, to) {
    var rows = networkRange(data, from, to), n = data.network, all = n.rows;
    var lines = [
      note('Deflate network timeline. One row per UTC day for the whole reporting network. Observed public records, nothing simulated.'),
      note('Source tables: ' + n.tables.usage + ' (reported_tb, sites_with_traffic, sites_reporting) and ' + n.tables.payments + ' (price_usd_per_hnt, hnt_paid, sites_paid).'),
      note('Source file: ' + sourceLine(data, 'history') + '. Aggregate: evidence.json, schema ' + data.schema + ', built by ' + data.recipe + '.'),
      note('Dates: UTC days. This file holds ' + from + ' to ' + to + ', ' + rows.length + ' of the ' + all.length + ' days from ' + all[0][0] + ' to ' + all[all.length - 1][0] + '.')
    ];
    NETWORK_CSV.slice(1).forEach(function (c) { lines.push(note('Unit of ' + c[0] + ': ' + n.units[c[1]] + '.')); });
    lines.push(note('Denominator: sites_with_traffic is a count out of sites_reporting on the same day. sites_paid is counted from the payment records, not from the usage reports.'));
    lines.push(note('Missing values: an empty cell means no record. It is not zero and nothing is filled in. The status column names what is missing. A recorded zero is written as 0.'));
    (n.blank || []).forEach(function (b) { if (rows.some(function (o) { return o.day === b.day; })) lines.push(note('No record on ' + b.day + ' for ' + b.columns.map(function (k) { return csvName(k); }).join(', ') + ': ' + b.why + '.')); });
    lines.push(csvLine(NETWORK_CSV.map(function (c) { return c[0]; }).concat('status')));
    rows.forEach(function (o) { lines.push(csvLine(NETWORK_CSV.map(function (c) { return o[c[1]]; }).concat(o.status))); });
    return lines.join('\r\n') + '\r\n';
  }
  function csvName(key) {
    for (var i = 0; i < NETWORK_CSV.length; i++) if (NETWORK_CSV[i][1] === key) return NETWORK_CSV[i][0];
    return key;
  }

  // All decision dates, both price views. A date with no recorded-price result keeps empty cells and a status.
  function csvComparison(data) {
    var c = data.comparison, t = c.totals, d = c.design;
    var lines = [
      note('Deflate comparison by decision date. Retrospective simulation: measured demand, assumed behaviour. ' + c.candidate.label + ' minus ' + c.baseline.label + '.'),
      note('Source files: ' + sourceLine(data, 'development') + ' and ' + sourceLine(data, 'prices') + '. Aggregate: evidence.json, schema ' + data.schema + ', built by ' + data.recipe + '.'),
      note('Dates: UTC days. Each decision date opens a window of ' + d.fundedDays + ' funded days, scored_from_utc to scored_to_utc.'),
      note('Units: GB of traffic served in the simulation, 1 GB = 1,000,000,000 bytes. diff_gb is candidate minus equal shares. Prices are US dollars per HNT.'),
      note('Denominators: ' + d.boardsPerDate + ' boards on each date, ' + d.sitesPerBoard + ' sites on each board, ' + d.budgetHnt + ' HNT on each board. All dates: ' + t.allFixed.dates + ' dates, ' + t.allFixed.boards + ' boards. Matched set: ' + t.matchedFixed.dates + ' dates, ' + t.matchedFixed.boards + ' boards.'),
      note('fixed_ columns value every payment at the planning price of ' + d.planningPrice + ' US dollars per HNT. recorded_ columns value each payment at that day\'s recorded price. The grants are sized at the planning price in both.'),
      note('Missing values: an empty cell means no result. It is not zero. The status column says why. A date with in_matched_set = no is out of both matched totals.'),
      csvLine(['decision_date_utc', 'scored_from_utc', 'scored_to_utc', 'boards', 'demand_gb', 'fixed_equal_gb', 'fixed_candidate_gb', 'fixed_diff_gb', 'fixed_boards_ahead', 'fixed_boards_behind',
        'recorded_equal_gb', 'recorded_candidate_gb', 'recorded_diff_gb', 'recorded_boards_ahead', 'recorded_boards_behind', 'price_min_usd_per_hnt', 'price_mean_usd_per_hnt', 'price_max_usd_per_hnt',
        'in_matched_set', 'in_clean_follow_up_set', 'status'])
    ];
    c.dates.forEach(function (x) {
      var ok = isComparable(x), r = ok ? x.recorded : {};
      lines.push(csvLine([x.date, x.scored[0], x.scored[1], x.boards, x.demandGb, x.fixed.equalGb, x.fixed.candidateGb, x.fixed.diffGb, x.fixed.boardsAhead, x.fixed.boardsBehind,
        r.equalGb, r.candidateGb, r.diffGb, r.boardsAhead, r.boardsBehind, r.minPrice, r.meanPrice, r.maxPrice,
        ok ? 'yes' : 'no', x.cleanFollowUp ? 'yes' : 'no', ok ? 'both price views' : 'no recorded-price result: ' + x.recorded.why]));
    });
    return lines.join('\r\n') + '\r\n';
  }

  /* ---------- the view: URL parameters, the link and the case summary ---------- */

  function defaults(data) {
    var rows = data.network.rows, last = rows[rows.length - 1][0];
    return {price: 'fixed', date: data.comparison.dates[0].date, from: rows[0][0], to: last, day: last};
  }
  function shown(text) { return String(text).replace(/[^\x20-\x7e]/g, '?').slice(0, 24); }
  function decode(text) {
    try { return decodeURIComponent(String(text).replace(/\+/g, ' ')); } catch (e) { return null; }
  }
  // Only these public parameters are read: price, date, from, to, day. Anything else, or a bad value, falls back and is named in a note.
  function parseParams(search, data) {
    var state = defaults(data), notes = [], raw = {};
    String(search || '').replace(/^[?#]/, '').split('&').forEach(function (pair) {
      if (!pair) return;
      var cut = pair.indexOf('='), key = decode(cut < 0 ? pair : pair.slice(0, cut)), value = decode(cut < 0 ? '' : pair.slice(cut + 1));
      if (key === null || value === null) { notes.push('A part of the link could not be read. It was ignored.'); return; }
      if (PARAMS.indexOf(key) < 0) { notes.push('"' + shown(key) + '" is not a setting of this page. It was ignored.'); return; }
      if (Object.prototype.hasOwnProperty.call(raw, key)) { notes.push('"' + key + '" appears twice in the link. The first one is used.'); return; }
      raw[key] = value;
    });
    function has(key) { return Object.prototype.hasOwnProperty.call(raw, key); }
    if (has('price')) {
      if (PRICE_VIEWS.indexOf(raw.price) >= 0) state.price = raw.price;
      else notes.push('"' + shown(raw.price) + '" is not a price view. Showing the fixed planning price.');
    }
    if (has('date')) {
      if (dateView(data, raw.date)) state.date = raw.date;
      else notes.push('"' + shown(raw.date) + '" is not one of the ' + data.comparison.dates.length + ' decision dates. Showing ' + longDate(state.date) + '.');
    }
    var from = state.from, to = state.to, bad = false;
    ['from', 'to'].forEach(function (key) {
      if (!has(key)) return;
      if (dayIndex(data, raw[key]) >= 0) { if (key === 'from') from = raw[key]; else to = raw[key]; } else {
        bad = true;
        notes.push('"' + shown(raw[key]) + '" is not a day between ' + state.from + ' and ' + state.to + '. Showing the whole period.');
      }
    });
    if (!bad && parseDay(from) > parseDay(to)) { bad = true; notes.push('The range in the link ends before it starts. Showing the whole period.'); }
    if (!bad) { state.from = from; state.to = to; }
    state.day = state.to;
    if (has('day')) {
      var i = dayIndex(data, raw.day);
      if (i >= 0 && i >= dayIndex(data, state.from) && i <= dayIndex(data, state.to)) state.day = raw.day;
      else notes.push('"' + shown(raw.day) + '" is not a day inside the range. Showing ' + longDate(state.to) + '.');
    }
    return {state: state, notes: notes};
  }
  function toQuery(state) {
    return '?' + PARAMS.map(function (key) { return key + '=' + encodeURIComponent(state[key]); }).join('&');
  }

  // What the case summary may contain. The test walks an export and fails on any key that is not listed here.
  var CASE_ALLOW = {
    schema: true, about: true, clock: true, link: true,
    view: {price: true, priceLabel: true, date: true, from: true, to: true, day: true},
    evidence: {name: true, what: true},
    matchedSet: {name: true, dates: true, boards: true, leftOut: true, why: true},
    totals: {fixed: {diffGb: true, datesAhead: true, datesBehind: true, dates: true, boards: true}, recorded: {diffGb: true, datesAhead: true, datesBehind: true, dates: true, boards: true},
      allDatesFixed: {diffGb: true, dates: true, boards: true}},
    selectedDate: {date: true, scored: true, boards: true, sites: true, comparable: true, cleanFollowUp: true,
      fixed: {diffGb: true, candidateGb: true, equalGb: true, boardsAhead: true, boardsBehind: true, boardsLevel: true, countedIn: true},
      recorded: {state: true, why: true, diffGb: true, candidateGb: true, equalGb: true, boardsAhead: true, boardsBehind: true, boardsLevel: true, minPrice: true, meanPrice: true, maxPrice: true}},
    network: {from: true, to: true, days: true, units: true, blankDays: {day: true, status: true}, selectedDay: {day: true, reportedTb: true, sitesWithTraffic: true, sitesReporting: true, priceUsd: true, hntPaid: true, sitesPaid: true, status: true}},
    sources: {file: true, sha256: true},
    limits: true
  };
  // A small public record of the selected view: aggregate fields, file names and hashes. No paths, no site or panel identifiers.
  function caseSummary(data, state) {
    var c = data.comparison, t = c.totals, rows = networkRange(data, state.from, state.to), d = derive(data);
    var day = rows.filter(function (o) { return o.day === state.day; })[0] || rows[rows.length - 1];
    return {
      schema: 'deflate-case-summary-1',
      about: 'A selected view of the Deflate Findings page. ' + data.kind,
      clock: data.clock,
      link: 'findings.html' + toQuery(state) + '#results',
      view: {price: state.price, priceLabel: state.price === 'fixed' ? 'every payment valued at the planning price of ' + FORMATS.usd(c.design.planningPrice) + ' per HNT' : 'each payment valued at that day\'s recorded price', date: state.date, from: state.from, to: state.to, day: state.day},
      evidence: {name: 'Retrospective simulation', what: data.network.rows.length + ' development days, ' + t.allFixed.dates + ' decisions, ' + t.allFixed.boards + ' boards. Measured demand, assumed behaviour.'},
      matchedSet: {name: 'comparable dates', dates: t.matchedFixed.dates, boards: t.matchedFixed.boards, leftOut: c.dates.filter(function (x) { return !isComparable(x); }).map(function (x) { return x.date; }),
        why: 'A date is left out of both price views when its window has a day with no payment records. ' + (d.leftOut ? get(dateView(data, d.leftOut), 'recorded.why') : '')},
      totals: {
        fixed: {diffGb: t.matchedFixed.diffGb, datesAhead: t.matchedFixed.datesAhead, datesBehind: t.matchedFixed.datesBehind, dates: t.matchedFixed.dates, boards: t.matchedFixed.boards},
        recorded: {diffGb: t.matchedRecorded.diffGb, datesAhead: t.matchedRecorded.datesAhead, datesBehind: t.matchedRecorded.datesBehind, dates: t.matchedRecorded.dates, boards: t.matchedRecorded.boards},
        allDatesFixed: {diffGb: t.allFixed.diffGb, dates: t.allFixed.dates, boards: t.allFixed.boards}
      },
      selectedDate: dateView(data, state.date),
      network: {from: state.from, to: state.to, days: rows.length, units: data.network.units,
        blankDays: blankDays(rows).map(function (o) { return {day: o.day, status: o.status}; }), selectedDay: day},
      sources: data.sources.map(function (s) { return {file: fileName(s.file), sha256: s.sha256}; }),
      limits: data.limits.slice()
    };
  }
  function caseText(data, state) { return JSON.stringify(caseSummary(data, state), null, 2) + '\n'; }

  /* ---------- trace: where each chart comes from ---------- */

  var TRACES = {
    compare: {title: 'Traffic served against equal shares, by decision date',
      fields: ['comparison.dates[].date', 'comparison.dates[].fixed.diffGb', 'comparison.dates[].recorded.state', 'comparison.totals.matchedFixed.diffGb', 'comparison.totals.matchedRecorded.diffGb', 'comparison.totals.allFixed.diffGb'],
      optional: ['comparison.dates[].recorded.diffGb', 'comparison.dates[].recorded.minPrice', 'comparison.dates[].recorded.meanPrice', 'comparison.dates[].recorded.maxPrice'], sources: ['development', 'prices']},
    day21: {title: 'The funded days and the week after', fields: ['comparison.totals.cleanDay21.dates', 'comparison.totals.cleanDay21.fundedDiffGb', 'comparison.totals.cleanDay21.weekThreeDiffGb', 'comparison.totals.cleanDay21.netDiffGb'], optional: [], sources: ['development']},
    payments: {title: 'HNT scheduled and paid', fields: ['comparison.totals.payments.scheduledHnt', 'comparison.totals.payments.candidatePaidHnt', 'comparison.totals.payments.baselinePaidHnt', 'comparison.totals.payments.candidateGbOverNoGrantsPerPaidHnt', 'comparison.totals.payments.baselineGbOverNoGrantsPerPaidHnt', 'comparison.totals.missingReports'], optional: [], sources: ['development']},
    cash: {title: 'What an equal share buys', fields: ['comparison.design.budgetHnt', 'comparison.design.sitesPerBoard', 'comparison.design.fundedDays', 'comparison.design.dailyCostUsd', 'comparison.design.feePerGbUsd', 'comparison.design.reserveUsd', 'comparison.design.planningPrice', 'prices.median'], optional: [], sources: ['development', 'prices']},
    network: {title: 'Daily network timeline', fields: ['network.columns', 'network.rows', 'network.units', 'network.tables', 'network.blank', 'prices.days', 'prices.below1', 'prices.below2'], optional: [], sources: ['history', 'prices']},
    gaps: {title: 'New reporting gaps by earlier traffic', fields: ['gaps.groups[].atRisk', 'gaps.groups[].incidentSites', 'gaps.groups[].baselineGb', 'gaps.groups[].incidentBaselineGb', 'gaps.monthly', 'gaps.episodes'], optional: [], sources: ['gaps']}
  };
  function trace(data, id) {
    var t = TRACES[id];
    if (!t) return null;
    return {id: id, title: t.title, aggregate: 'evidence.json', schema: data.schema, builtBy: data.recipe,
      fields: t.fields.concat(t.optional).map(function (path) { return {path: path, found: t.optional.indexOf(path) >= 0 ? hasSome(data, path) : get(data, path) !== undefined}; }),
      sources: t.sources.map(function (key) { var s = sourceFor(data, SOURCE[key]); return s ? {file: fileName(s.file), sha256: s.sha256.slice(0, 12), madeBy: commandName(s.madeBy)} : {file: 'not listed', sha256: '', madeBy: ''}; })};
  }
  // A field that only comparable dates carry: present on at least one item of the list.
  function hasSome(data, path) {
    var cut = path.indexOf('[]'), list = get(data, path.slice(0, cut)), rest = path.slice(cut + 3);
    return Array.isArray(list) && list.some(function (item) { return get(item, rest) !== undefined; });
  }

  /* ---------- one site's arithmetic ---------- */

  // The least traffic one site needs to pay every funded morning. Arithmetic on the stated assumptions, not a measurement.
  function equalShareNeed(data, price) {
    var d = data.comparison.design, grantHnt = d.budgetHnt / d.sitesPerBoard, cost = d.dailyCostUsd * d.fundedDays;
    var grantUsd = grantHnt * price, short = Math.max(0, cost - d.reserveUsd - grantUsd);
    return {grantHnt: grantHnt, grantUsd: grantUsd, costUsd: cost, reserveUsd: d.reserveUsd, shortUsd: short, needGb: short / d.feePerGbUsd};
  }

  var api = {
    SCHEMA: SCHEMA, COLUMNS: COLUMNS, PARAMS: PARAMS, PRICE_VIEWS: PRICE_VIEWS, CASE_ALLOW: CASE_ALLOW, TRACES: TRACES, MINUS: MINUS,
    parseDay: parseDay, addDays: addDays, daysBetween: daysBetween, format: format, get: get, lookup: lookup, fileName: fileName, commandName: commandName, publicCopy: publicCopy, validate: validate, derive: derive, median: median,
    comparisonRows: comparisonRows, comparisonScale: comparisonScale, niceMax: niceMax, pooled: pooled, dateView: dateView, isComparable: isComparable,
    rowObject: rowObject, rowStatus: rowStatus, dayIndex: dayIndex, networkRange: networkRange, runs: runs, missingWord: missingWord, linePath: linePath, areaPath: areaPath, blankDays: blankDays, dayTicks: dayTicks,
    csvCell: csvCell, csvNetwork: csvNetwork, csvComparison: csvComparison,
    defaults: defaults, parseParams: parseParams, toQuery: toQuery, caseSummary: caseSummary, caseText: caseText, trace: trace, equalShareNeed: equalShareNeed,
    lastExport: null, current: function () { return null; },
    mount: function () {}
  };

  /* =====================================================================
     The page. Everything below needs a document.
     ===================================================================== */

  api.mount = function (doc) {
    var $ = function (id) { return doc.getElementById(id); };
    var win = doc.defaultView;

    function unavailable(why) {
      var box = $('unavailable');
      if ($('unavailableWhy')) $('unavailableWhy').textContent = why;
      if (box) box.hidden = false;
      doc.body.classList.remove('ready');
      doc.body.classList.add('no-evidence');
    }

    var data = null, holder = $('evidence-data');
    if (!holder) return unavailable('This copy of the page carries no evidence block.');
    try { data = JSON.parse(holder.textContent); } catch (e) { return unavailable('The evidence block in this page is not valid JSON.'); }
    var verdict = validate(data);
    if (!verdict.ok) return unavailable(verdict.why);

    var c = data.comparison, design = c.design, derived = derive(data), all = data.network.rows;
    var parsed = parseParams(win.location.search, data), state = parsed.state;
    var F = FORMATS, usd = F.usd(design.planningPrice);
    api.current = function () { return {price: state.price, date: state.date, from: state.from, to: state.to, day: state.day}; };

    function el(tag, attrs, kids) {
      var node = doc.createElement(tag), k;
      for (k in attrs || {}) {
        if (k === 'text') node.textContent = attrs[k];
        else if (k === 'class') node.className = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
      (kids || []).forEach(function (kid) { node.appendChild(typeof kid === 'string' ? doc.createTextNode(kid) : kid); });
      return node;
    }
    function svg(tag, attrs) {
      var node = doc.createElementNS('http://www.w3.org/2000/svg', tag), k;
      for (k in attrs || {}) { if (k === 'text') node.textContent = attrs[k]; else node.setAttribute(k, attrs[k]); }
      return node;
    }
    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
    function words(value) { return (value < 0 ? 'minus ' : value > 0 ? 'plus ' : '') + grouped(value, 1); }

    /* ----- link, note and exports ----- */

    var touched = false;
    function sync() {
      var query = toQuery(state);
      if (touched) win.history.replaceState(null, '', query + win.location.hash);
      $('linkOut').value = 'findings.html' + query + '#results';
      $('viewSay').textContent = (state.price === 'fixed' ? 'Fixed ' + usd + ' per HNT' : 'Recorded daily prices') + ' \u00b7 decision date ' + F.smdy(state.date) + ' \u00b7 network ' + F.smdy(state.from) + ' to ' + F.smdy(state.to);
      var pre = $('casePreview');
      if (pre && $('caseBox').open) pre.textContent = caseText(data, state);
    }
    function change() { touched = true; sync(); }
    if (parsed.notes.length) {
      var box = $('linkNote');
      box.appendChild(el('strong', {text: 'This link was adjusted. '}));
      box.appendChild(doc.createTextNode(parsed.notes.join(' ')));
      box.hidden = false;
    }
    function download(name, text, type) {
      api.lastExport = {name: name, text: text, type: type};
      var blob = new win.Blob([text], {type: type}), url = win.URL.createObjectURL(blob), a = el('a', {href: url, download: name});
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
      win.setTimeout(function () { win.URL.revokeObjectURL(url); }, 2000);
    }
    function say(id, text) { $(id).textContent = text; }

    /* ----- comparison chart ----- */

    var scale = comparisonScale(data);
    function setPrice(price) {
      state.price = price;
      Array.prototype.forEach.call($('mode').querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-price') === price)); });
      drawComparison();
    }
    function viewName(price) { return price === 'fixed' ? 'fixed ' + usd : 'recorded prices'; }
    function drawComparison() {
      var other = state.price === 'fixed' ? 'recorded' : 'fixed', rows = comparisonRows(data, state.price), host = clear($('rows'));
      clear($('cmpLegend'));
      $('cmpLegend').appendChild(el('span', {class: 'key'}, [el('i', {class: 'sw pos'}), 'ahead of equal shares']));
      $('cmpLegend').appendChild(el('span', {class: 'key'}, [el('i', {class: 'sw neg'}), 'behind']));
      $('cmpLegend').appendChild(el('span', {class: 'key'}, [el('i', {class: 'sw mark'}), 'same date at ' + viewName(other)]));
      clear($('cmpAxis'));
      [MINUS + grouped(scale, 0), '0', '+' + grouped(scale, 0) + ' GB'].forEach(function (t) { $('cmpAxis').appendChild(el('span', {text: t})); });
      rows.forEach(function (r) {
        var b = el('button', {type: 'button', class: 'drow' + (r.comparable ? (r.value < 0 ? ' neg' : ' pos') : ' out'), 'data-date': r.date, 'aria-pressed': String(r.date === state.date)});
        var rail = el('span', {class: 'rail'});
        b.appendChild(el('span', {class: 'when', text: F.smd(r.date)}));
        if (r.comparable) {
          var w = Math.min(50, 50 * Math.abs(r.value) / scale), bar = el('i', {class: 'amt'}), tick = el('i', {class: 'tick'});
          bar.style.width = w + '%';
          bar.style[r.value < 0 ? 'right' : 'left'] = '50%';
          tick.style.left = (50 + Math.max(-50, Math.min(50, 50 * r.other / scale))) + '%';
          rail.appendChild(bar); rail.appendChild(tick);
          b.appendChild(rail);
          b.appendChild(el('span', {class: 'val', text: F.s1(r.value) + ' GB'}));
          b.setAttribute('aria-label', F.date(r.date) + ': ' + words(r.value) + ' GB at ' + viewName(state.price) + ', ' + words(r.other) + ' GB at ' + viewName(other) + '.');
        } else {
          rail.appendChild(el('span', {class: 'outnote', text: 'left out of both views'}));
          b.appendChild(rail);
          b.appendChild(el('span', {class: 'val', text: 'no result'}));
          b.setAttribute('aria-label', F.date(r.date) + ': left out of both price views. No payment records for one day of its window.');
        }
        b.addEventListener('click', function () { setDate(r.date); change(); });
        host.appendChild(b);
      });
      $('chart').setAttribute('data-price', state.price);
      $('cmpTitle').textContent = 'Candidate plan minus equal shares, at ' + (state.price === 'fixed' ? 'a fixed ' + usd + ' per HNT' : 'recorded daily prices');
    }
    function setDate(date) {
      state.date = date;
      Array.prototype.forEach.call($('rows').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-date') === date)); });
      drawDetail();
    }
    function line(label, value, unit, more) {
      var dd = el('dd', {}, [el('b', {text: value}), unit ? ' ' + unit : '']);
      if (more) dd.appendChild(el('span', {class: 'more', text: more}));
      return [el('dt', {text: label}), dd];
    }
    function boardsText(v) { return v.boardsAhead + ' boards ahead, ' + v.boardsBehind + ' behind, ' + v.boardsLevel + ' level'; }
    function drawDetail() {
      var v = dateView(data, state.date), host = clear($('detail')), dl = el('dl', {class: 'facts'});
      host.appendChild(el('p', {class: 'kicker', text: 'Selected decision date'}));
      host.appendChild(el('h3', {text: F.date(v.date)}));
      host.appendChild(el('p', {class: 'small', text: 'Scored ' + F.smd(v.scored[0]) + ' to ' + F.smdy(v.scored[1]) + ' (UTC) \u00b7 ' + v.boards + ' boards \u00b7 ' + v.sites + ' site places'}));
      line('Fixed ' + usd + ' per HNT', F.s2(v.fixed.diffGb), 'GB', boardsText(v.fixed)).forEach(function (n) { dl.appendChild(n); });
      if (v.comparable) {
        line('Recorded daily prices', F.s2(v.recorded.diffGb), 'GB', boardsText(v.recorded)).forEach(function (n) { dl.appendChild(n); });
        dl.children[1].className = v.fixed.diffGb < 0 ? 'neg' : 'pos';
        dl.children[3].className = v.recorded.diffGb < 0 ? 'neg' : 'pos';
        host.appendChild(dl);
        // The price range in this window, drawn from zero to the planning price.
        var top = Math.max(design.planningPrice, v.recorded.maxPrice), strip = el('div', {class: 'strip', role: 'img', 'aria-label': 'Recorded price in this window: lowest ' + F.usd4(v.recorded.minPrice) + ', mean ' + F.usd4(v.recorded.meanPrice) + ', highest ' + F.usd4(v.recorded.maxPrice) + ' per HNT. The planning price is ' + usd + '.'});
        var span = el('i', {class: 'span'}), mean = el('i', {class: 'mean'});
        span.style.left = 100 * v.recorded.minPrice / top + '%';
        span.style.width = 100 * (v.recorded.maxPrice - v.recorded.minPrice) / top + '%';
        mean.style.left = 100 * v.recorded.meanPrice / top + '%';
        strip.appendChild(span); strip.appendChild(mean);
        host.appendChild(el('p', {class: 'striphead'}, [el('b', {text: 'Recorded price in this window'}), ' \u00b7 US dollars per HNT']));
        host.appendChild(strip);
        host.appendChild(el('div', {class: 'stripaxis'}, [el('span', {text: '$0'}), el('span', {text: 'planning price ' + F.usd2(design.planningPrice)})]));
        host.appendChild(el('p', {class: 'small', text: 'Lowest ' + F.usd4(v.recorded.minPrice) + ' \u00b7 mean ' + F.usd4(v.recorded.meanPrice) + ' \u00b7 highest ' + F.usd4(v.recorded.maxPrice) + '. The band is lowest to highest and the mark is the mean.'}));
      } else {
        dl.children[1].className = v.fixed.diffGb < 0 ? 'neg' : 'pos';
        host.appendChild(dl);
        host.appendChild(el('p', {class: 'callout', text: 'No recorded-price result. ' + v.recorded.why + ' This date is left out of both matched columns. Its fixed-price figure counts only in the total over all ' + c.totals.allFixed.dates + ' dates.'}));
      }
      host.appendChild(el('p', {class: 'small', text: (v.cleanFollowUp ? 'One of the ' + c.totals.cleanDay21.dates.length + ' dates with a clean ' + derived.windowDays + '-day window.' : 'Not one of the ' + c.totals.cleanDay21.dates.length + ' dates with a clean ' + derived.windowDays + '-day window.') + ' Simulated GB: demand is measured, closures are modeled.'}));
    }
    function drawComparisonTable() {
      var host = clear($('cmpTableWrap')), table = el('table', {class: 'exact'}), head = el('tr'), body = el('tbody');
      table.appendChild(el('caption', {}, [el('span', {text: 'Candidate plan minus equal shares, GB served over the ' + design.fundedDays + ' funded days. ' + design.boardsPerDate + ' boards per date.'})]));
      ['Decision date (UTC)', 'Fixed ' + usd + ' (GB)', 'Recorded prices (GB)', 'Boards ahead / behind at recorded prices', 'Price lowest to highest (US dollars per HNT)', 'Status'].forEach(function (h) { head.appendChild(el('th', {scope: 'col', text: h})); });
      table.appendChild(el('thead', {}, [head]));
      c.dates.forEach(function (d) {
        var ok = isComparable(d), tr = el('tr');
        tr.appendChild(el('th', {scope: 'row', text: F.smdy(d.date)}));
        tr.appendChild(el('td', {class: 'num', text: F.s2(d.fixed.diffGb)}));
        if (ok) {
          tr.appendChild(el('td', {class: 'num', text: F.s2(d.recorded.diffGb)}));
          tr.appendChild(el('td', {class: 'num', text: d.recorded.boardsAhead + ' / ' + d.recorded.boardsBehind}));
          tr.appendChild(el('td', {class: 'num', text: F.usd4(d.recorded.minPrice) + ' to ' + F.usd4(d.recorded.maxPrice)}));
          tr.appendChild(el('td', {text: 'in the matched set'}));
        } else {
          for (var i = 0; i < 3; i++) tr.appendChild(el('td', {class: 'na', text: 'no result'}));
          tr.appendChild(el('td', {text: 'left out of both matched columns: ' + d.recorded.why}));
        }
        body.appendChild(tr);
      });
      table.appendChild(body);
      host.appendChild(table);
    }

    /* ----- signed bars for the three follow-up figures ----- */

    function drawDay21() {
      var t = c.totals.cleanDay21, host = clear($('d21')), most = niceMax(Math.max(Math.abs(t.fundedDiffGb), Math.abs(t.weekThreeDiffGb), Math.abs(t.netDiffGb)));
      var axis = el('div', {class: 'drow static axis'}, [el('span'), el('span', {class: 'ax'}, [el('span', {text: MINUS + grouped(most, 0)}), el('span', {text: '0'}), el('span', {text: '+' + grouped(most, 0) + ' GB'})]), el('span')]);
      host.appendChild(axis);
      [['Days 1 to ' + design.fundedDays, 'while grants are paid', t.fundedDiffGb], ['Days ' + derived.firstFollowUpDay + ' to ' + derived.windowDays, 'the week after', t.weekThreeDiffGb], ['Net, days 1 to ' + derived.windowDays, 'both together', t.netDiffGb]].forEach(function (r, i) {
        var row = el('div', {class: 'drow static' + (r[2] < 0 ? ' neg' : ' pos') + (i === 2 ? ' net' : '')}), rail = el('span', {class: 'rail'}), bar = el('i', {class: 'amt'});
        bar.style.width = 50 * Math.abs(r[2]) / most + '%';
        bar.style[r[2] < 0 ? 'right' : 'left'] = '50%';
        rail.appendChild(bar);
        row.appendChild(el('span', {class: 'when'}, [el('b', {text: r[0]}), el('small', {text: r[1]})]));
        row.appendChild(rail);
        row.appendChild(el('span', {class: 'val', text: F.s2(r[2]) + ' GB'}));
        host.appendChild(row);
      });
    }

    /* ----- one site's arithmetic ----- */

    function drawCash() {
      var input = $('price'), p = Number(input.value), need = equalShareNeed(data, p);
      $('usd').textContent = F.usd2(p) + ' per HNT';
      $('gb').textContent = F.n1(need.needGb) + ' GB';
      $('bill').textContent = 'A grant of ' + need.grantHnt + ' HNT is worth ' + F.usd2(need.grantUsd) + '. With ' + F.usd2(need.reserveUsd) + ' of starting cash, traffic fees must cover at least ' + F.usd2(need.shortUsd) + ' of the ' + F.usd2(need.costUsd) + ' cost.';
      input.setAttribute('aria-valuetext', F.usd2(p) + ' per HNT. At least ' + F.n1(need.needGb) + ' GB of traffic needed.');
    }
    function setupCash() {
      var input = $('price'), low = Math.floor(data.prices.min * 20) / 20;
      input.min = low; input.max = design.planningPrice; input.step = 0.01; input.value = design.planningPrice;
      $('priceLow').textContent = F.usd2(low);
      $('priceHigh').textContent = F.usd2(design.planningPrice);
      var presets = [['Planning price ' + F.usd2(design.planningPrice), design.planningPrice], ['Median recorded price ' + F.usd2(data.prices.median), round(data.prices.median, 2)]];
      presets.forEach(function (p) {
        var b = el('button', {type: 'button', class: 'quiet', 'data-v': String(p[1]), text: p[0]});
        b.addEventListener('click', function () { input.value = p[1]; drawCash(); });
        $('pricePresets').appendChild(b);
      });
      input.addEventListener('input', drawCash);
      drawCash();
    }

    /* ----- network timeline ----- */

    var PANELS = [
      {key: 'reportedTb', title: 'Reported traffic', unit: 'TB per UTC day', value: function (o) { return F.n2(o.reportedTb) + ' TB'; }, tick: function (v) { return grouped(v, 0); }},
      {key: 'sitesWithTraffic', title: 'Sites with traffic', unit: 'sites per UTC day with more than zero bytes', value: function (o) { return F.int(o.sitesWithTraffic) + ' of ' + F.int(o.sitesReporting) + ' reporting'; }, tick: function (v) { return grouped(v, 0); }},
      {key: 'hntPaid', title: 'HNT paid', unit: 'HNT per UTC day on payment records', value: function (o) { return F.n1(o.hntPaid) + ' HNT to ' + F.int(o.sitesPaid) + ' sites'; }, tick: function (v) { return grouped(v, 0); }},
      {key: 'priceUsd', title: 'Daily reward price', unit: 'US dollars per HNT, daily median', value: function (o) { return F.usd4(o.priceUsd) + ' per HNT'; }, tick: function (v) { return '$' + grouped(v, 2); }, line: design.planningPrice,
        lineNote: 'dashed line: planning price ' + F.usd2(design.planningPrice) + (data.prices.max < design.planningPrice ? ', above every recorded price' : '')}
    ];
    var maxima = {};
    PANELS.forEach(function (p) {
      var i = COLUMNS.indexOf(p.key), most = p.line || 0;
      all.forEach(function (r) { if (r[i] !== null && r[i] > most) most = r[i]; });
      maxima[p.key] = niceMax(most);
    });
    var net = {rows: [], width: 0};
    function plotBox() {
      var w = $('trend').clientWidth || 600, narrow = w < 520;
      return {w: w, h: narrow ? 70 : 88, left: narrow ? 44 : 52, right: 8, top: 6, bottom: 4};
    }
    function drawNetwork() {
      var rows = net.rows = networkRange(data, state.from, state.to), box = plotBox(), host = clear($('trend'));
      net.width = box.w;
      var n = rows.length, inner = box.w - box.left - box.right;
      var x = function (i) { return box.left + (n > 1 ? inner * i / (n - 1) : inner / 2); };
      var picked = Math.max(0, Math.min(n - 1, dayIndex(data, state.day) - dayIndex(data, state.from))), now = rows[picked];
      PANELS.forEach(function (p) {
        var most = maxima[p.key], y = function (v) { return box.top + (box.h - box.top - box.bottom) * (1 - v / most); }, base = y(0);
        var blank = now[p.key] === null;
        var head = el('div', {class: 'phead'}, [
          el('span', {class: 'ptitle'}, [el('b', {text: p.title}), el('span', {class: 'unit', text: p.unit})].concat(p.lineNote ? [el('span', {class: 'unit refnote', text: p.lineNote})] : [])),
          el('span', {class: 'pval' + (blank ? ' na' : ''), 'data-key': p.key, text: blank ? missingWord(p.key) + ' on ' + F.smd(now.day) : p.value(now)})]);
        var g = svg('svg', {class: 'plot', width: box.w, height: box.h, viewBox: '0 0 ' + box.w + ' ' + box.h, role: 'img',
          'aria-label': p.title + ', ' + p.unit + ', ' + F.smdy(state.from) + ' to ' + F.smdy(state.to) + '. Scale from zero to ' + p.tick(most) + '. The exact values are in the table below.'});
        [0, most / 2, most].forEach(function (v) {
          g.appendChild(svg('line', {x1: box.left, x2: box.w - box.right, y1: y(v), y2: y(v), class: v ? 'gridline' : 'baseline'}));
          g.appendChild(svg('text', {x: box.left - 6, y: y(v) + (v === most ? 8 : v ? 4 : 0), class: 'ytick', 'text-anchor': 'end', text: p.tick(v)}));
        });
        if (p.line) {
          g.appendChild(svg('line', {x1: box.left, x2: box.w - box.right, y1: y(p.line), y2: y(p.line), class: 'refline'}));
        }
        runs(rows, p.key).forEach(function (run) {
          if (run.length === 1) { g.appendChild(svg('circle', {cx: x(run[0].i), cy: y(run[0].v), r: 2, class: 'dot'})); return; }
          g.appendChild(svg('path', {d: areaPath(run, x, y, base), class: 'area'}));
          g.appendChild(svg('path', {d: linePath(run, x, y), class: 'series'}));
        });
        // A blank day is a hatched band with a text label. The line stops on both sides of it.
        rows.forEach(function (o, i) {
          if (o[p.key] !== null) return;
          var half = Math.max(3, n > 1 ? inner / (n - 1) / 2 : 6), cx = x(i);
          g.appendChild(svg('rect', {x: cx - half, y: box.top, width: half * 2, height: base - box.top, class: 'blank'}));
          g.appendChild(svg('line', {x1: cx - half, x2: cx - half, y1: box.top, y2: base, class: 'blankedge'}));
          g.appendChild(svg('line', {x1: cx + half, x2: cx + half, y1: box.top, y2: base, class: 'blankedge'}));
          var right = cx < box.left + inner / 2;
          g.appendChild(svg('text', {x: right ? cx + half + 5 : cx - half - 5, y: box.top + 12, class: 'blanklabel', 'text-anchor': right ? 'start' : 'end', text: F.smd(o.day) + ': ' + missingWord(p.key)}));
        });
        g.appendChild(svg('line', {x1: x(picked), x2: x(picked), y1: 0, y2: box.h, class: 'marker'}));
        if (now[p.key] !== null) g.appendChild(svg('circle', {cx: x(picked), cy: y(now[p.key]), r: 3.5, class: 'markdot'}));
        g.addEventListener('click', function (e) { pick(e, g, x, n); });
        g.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' && e.buttons === 1) pick(e, g, x, n); });
        host.appendChild(el('div', {class: 'panelrow', 'data-key': p.key}, [head, g]));
      });
      var axis = svg('svg', {class: 'xaxis', width: box.w, height: 22, viewBox: '0 0 ' + box.w + ' 22', 'aria-hidden': 'true'}), lastEnd = -1e9;
      dayTicks(state.from, state.to).forEach(function (t) {
        var tx = x(t.i), wide = t.label.length * 6.2;
        axis.appendChild(svg('line', {x1: tx, x2: tx, y1: 0, y2: 5, class: 'baseline'}));
        if (tx - wide / 2 < lastEnd + 6 || tx + wide / 2 > box.w) return;
        axis.appendChild(svg('text', {x: Math.max(tx, box.left + wide / 2 - 4), y: 17, class: 'xtick', 'text-anchor': 'middle', text: t.label}));
        lastEnd = Math.max(tx, box.left + wide / 2 - 4) + wide / 2;
      });
      host.appendChild(axis);
      var day = $('day');
      day.min = 0; day.max = n - 1; day.value = picked;
      day.style.marginLeft = (box.left - 8) + 'px';      // the handle is 16 px wide, so its centre sits on the day it reads
      day.style.width = (inner + 16) + 'px';
      var parts = PANELS.map(function (p) { return p.title + ': ' + (now[p.key] === null ? missingWord(p.key) : p.value(now)); });
      $('observed').textContent = F.date(now.day) + ' (UTC). ' + parts.join('. ') + '.';
      day.setAttribute('aria-valuetext', $('observed').textContent);
      var blanks = blankDays(rows);
      $('netNote').textContent = blanks.length
        ? blanks.map(function (o) { return F.date(o.day) + ': ' + o.status + '. Price, HNT paid and sites paid are blank for that day. They are not zero and nothing is filled in.'; }).join(' ')
        : 'Every day in this range has both usage and payment records.';
      $('rangeSay').textContent = F.date(state.from) + ' to ' + F.date(state.to) + ' \u00b7 ' + n + (n === 1 ? ' day' : ' days') + ' of ' + all.length;
      $('netTableSummary').textContent = 'Exact values for these ' + n + (n === 1 ? ' day' : ' days');
      if ($('netTable').open) drawNetworkTable();
    }
    function pick(e, g, x, n) {
      var rect = g.getBoundingClientRect(), px = e.clientX - rect.left, best = 0, gap = Infinity;
      for (var i = 0; i < n; i++) { var d = Math.abs(x(i) - px); if (d < gap) { gap = d; best = i; } }
      state.day = net.rows[best].day;
      drawNetwork(); change();
    }
    function drawNetworkTable() {
      var host = clear($('netTableWrap')), table = el('table', {class: 'exact'}), head = el('tr'), body = el('tbody');
      table.appendChild(el('caption', {}, [el('span', {text: 'Daily network totals, ' + F.smdy(state.from) + ' to ' + F.smdy(state.to) + ' (UTC days). "no record" is a missing value. A recorded zero is written 0.'})]));
      ['Date (UTC)', 'Reported traffic (TB)', 'Sites with traffic', 'Sites reporting', 'Price (US dollars per HNT)', 'HNT paid', 'Sites paid', 'Status'].forEach(function (h) { head.appendChild(el('th', {scope: 'col', text: h})); });
      table.appendChild(el('thead', {}, [head]));
      net.rows.forEach(function (o) {
        var tr = el('tr', o.status === 'recorded' ? {} : {class: 'gap'});
        tr.appendChild(el('th', {scope: 'row', text: o.day}));
        [['reportedTb', F.n3], ['sitesWithTraffic', F.int], ['sitesReporting', F.int], ['priceUsd', F.usd4], ['hntPaid', F.n1], ['sitesPaid', F.int]].forEach(function (col) {
          tr.appendChild(o[col[0]] === null ? el('td', {class: 'na', text: 'no record'}) : el('td', {class: 'num', text: col[1](o[col[0]])}));
        });
        tr.appendChild(el('td', {text: o.status}));
        body.appendChild(tr);
      });
      table.appendChild(body);
      host.appendChild(table);
    }
    function setRange(from, to, moved) {
      var a = dayIndex(data, from), b = dayIndex(data, to);
      if (a < 0 || b < 0) return false;
      if (a > b) { if (moved === 'from') b = a; else a = b; }
      state.from = all[a][0]; state.to = all[b][0];
      var d = dayIndex(data, state.day);
      if (d < a || d > b) state.day = state.to;
      $('fromRange').value = a; $('toRange').value = b;
      $('from').value = state.from; $('to').value = state.to;
      $('fromRange').setAttribute('aria-valuetext', 'From ' + F.date(state.from));
      $('toRange').setAttribute('aria-valuetext', 'To ' + F.date(state.to));
      // Keep the handle that can still move on top when the two meet.
      $('fromRange').style.zIndex = a > all.length / 2 ? 3 : 2;
      $('toRange').style.zIndex = a > all.length / 2 ? 2 : 3;
      var fill = $('fill');
      fill.style.left = 100 * a / (all.length - 1) + '%';
      fill.style.width = 100 * (b - a) / (all.length - 1) + '%';
      drawNetwork();
      return true;
    }
    function setupNetwork() {
      var first = all[0][0], last = all[all.length - 1][0];
      ['fromRange', 'toRange'].forEach(function (id) { $(id).min = 0; $(id).max = all.length - 1; $(id).step = 1; });
      ['from', 'to'].forEach(function (id) { $(id).min = first; $(id).max = last; });
      $('rangeLow').textContent = F.smdy(first);
      $('rangeHigh').textContent = F.smdy(last);
      $('fromRange').addEventListener('input', function () { setRange(all[+this.value][0], state.to, 'from'); change(); });
      $('toRange').addEventListener('input', function () { setRange(state.from, all[+this.value][0], 'to'); change(); });
      function typed(which) {
        return function () {
          var value = this.value, ok = dayIndex(data, value) >= 0;
          if (!ok) { say('rangeProblem', value ? 'That day is outside ' + F.smdy(first) + ' to ' + F.smdy(last) + '. The range was not changed.' : 'Enter a full date. The range was not changed.'); this.value = state[which]; return; }
          say('rangeProblem', '');
          setRange(which === 'from' ? value : state.from, which === 'to' ? value : state.to, which); change();
        };
      }
      $('from').addEventListener('change', typed('from'));
      $('to').addEventListener('change', typed('to'));
      $('reset').addEventListener('click', function () { say('rangeProblem', ''); setRange(first, last); change(); });
      $('day').addEventListener('input', function () { state.day = net.rows[+this.value].day; drawNetwork(); change(); });
      $('netTable').addEventListener('toggle', function () { if (this.open) drawNetworkTable(); });
      $('netCsv').addEventListener('click', function () {
        download('deflate-network-' + state.from + '_' + state.to + '.csv', csvNetwork(data, state.from, state.to), 'text/csv');
        say('netSay', 'CSV made for ' + net.rows.length + ' days. Blank cells are missing values.');
      });
      setRange(state.from, state.to);
      var timer = null;
      win.addEventListener('resize', function () {
        win.clearTimeout(timer);
        timer = win.setTimeout(function () { if (($('trend').clientWidth || 0) !== net.width) drawNetwork(); }, 60);
      });
    }

    /* ----- reporting gaps ----- */

    function drawGaps() {
      var g = data.gaps.groups, d = derived.gaps, host = clear($('groups'));
      var charts = [
        {title: 'Share of new gaps', of: 'of ' + F.int(d.incidentSites) + ' hotspot-months with a new gap', value: function (x) { return 100 * x.incidentSites / d.incidentSites; }, top: 100},
        {title: 'Share of their earlier traffic', of: 'of ' + F.int(Math.round(d.incidentBaselineGb)) + ' GB carried in the ' + data.gaps.baselineDays + ' days before', value: function (x) { return 100 * x.incidentBaselineGb / d.incidentBaselineGb; }, top: 100},
        {title: 'Gap risk inside the group', of: 'new gaps per 100 at-risk hotspot-months in that group', value: function (x) { return 100 * x.incidentSites / x.atRisk; }, top: niceMax(Math.max.apply(null, g.map(function (x) { return 100 * x.incidentSites / x.atRisk; })))}
      ];
      charts.forEach(function (chart) {
        var block = el('div', {class: 'gchart'}, [el('h4', {text: chart.title}), el('p', {class: 'small', text: chart.of})]);
        g.forEach(function (x, i) {
          var v = chart.value(x), bar = el('i');
          bar.style.width = Math.max(0, Math.min(100, 100 * v / chart.top)) + '%';
          block.appendChild(el('div', {class: 'grow' + (i === g.length - 1 ? ' top' : '')}, [el('span', {class: 'gname', text: x.name}), el('span', {class: 'gtrack'}, [bar]), el('b', {class: 'gval', text: F.pct2(v)})]));
        });
        block.appendChild(el('div', {class: 'gaxis'}, [el('span'), el('span', {class: 'ax'}, [el('span', {text: '0%'}), el('span', {text: grouped(chart.top, 0) + '%'})]), el('span')]));
        host.appendChild(block);
      });
      var wrap = clear($('gapTableWrap')), table = el('table', {class: 'exact'}), head = el('tr'), body = el('tbody');
      table.appendChild(el('caption', {}, [el('span', {text: 'Hotspot-months, ' + F.month(d.firstMonth) + ' to ' + F.month(d.lastMonth) + '. Groups use traffic in the ' + data.gaps.baselineDays + ' days before each month.'})]));
      ['Earlier traffic', 'At-risk hotspot-months', 'With a new ' + data.gaps.thresholdDays + '-day gap', 'Earlier GB, all at risk', 'Earlier GB, those with a gap'].forEach(function (h) { head.appendChild(el('th', {scope: 'col', text: h})); });
      table.appendChild(el('thead', {}, [head]));
      g.forEach(function (x) {
        body.appendChild(el('tr', {}, [el('th', {scope: 'row', text: x.name}), el('td', {class: 'num', text: F.int(x.atRisk)}), el('td', {class: 'num', text: F.int(x.incidentSites)}), el('td', {class: 'num', text: F.n1(x.baselineGb)}), el('td', {class: 'num', text: F.n1(x.incidentBaselineGb)})]));
      });
      body.appendChild(el('tr', {class: 'sum'}, [el('th', {scope: 'row', text: 'All groups'}), el('td', {class: 'num', text: F.int(d.atRisk)}), el('td', {class: 'num', text: F.int(d.incidentSites)}), el('td', {class: 'num', text: F.n1(d.baselineGb)}), el('td', {class: 'num', text: F.n1(d.incidentBaselineGb)})]));
      table.appendChild(body);
      wrap.appendChild(table);
      var mwrap = clear($('gapMonthsWrap')), mt = el('table', {class: 'exact'}), mh = el('tr'), mb = el('tbody');
      mt.appendChild(el('caption', {}, [el('span', {text: 'One cohort per month, fixed before the month starts.'})]));
      ['Month', 'At-risk hotspots', 'With a new gap', 'Risk'].forEach(function (h) { mh.appendChild(el('th', {scope: 'col', text: h})); });
      mt.appendChild(el('thead', {}, [mh]));
      data.gaps.monthly.forEach(function (m) { mb.appendChild(el('tr', {}, [el('th', {scope: 'row', text: F.month(m.month)}), el('td', {class: 'num', text: F.int(m.atRisk)}), el('td', {class: 'num', text: F.int(m.incidentSites)}), el('td', {class: 'num', text: F.pct2(m.risk)})])); });
      mt.appendChild(mb);
      mwrap.appendChild(mt);
    }

    /* ----- trace controls and the source list ----- */

    function drawTraces() {
      Array.prototype.forEach.call(doc.querySelectorAll('[data-trace]'), function (box) {
        var t = trace(data, box.getAttribute('data-trace')), body = box.querySelector('.tracebody');
        if (!t || !body) return;
        clear(body);
        body.appendChild(el('p', {}, [el('b', {text: 'Aggregate file: '}), el('a', {href: 'evidence.json', text: t.aggregate}), ' \u00b7 schema ' + t.schema + ' \u00b7 built by ', el('code', {text: t.builtBy})]));
        var fields = el('ul', {class: 'paths'});
        t.fields.forEach(function (f) { fields.appendChild(el('li', {}, [el('code', {text: f.path}), f.found ? '' : ' (not in this file)'])); });
        body.appendChild(el('p', {}, [el('b', {text: 'Fields read'})]));
        body.appendChild(fields);
        body.appendChild(el('p', {}, [el('b', {text: 'Source reports'})]));
        var list = el('ul', {class: 'paths'});
        t.sources.forEach(function (s) { list.appendChild(el('li', {}, [el('code', {text: s.file}), ' \u00b7 sha256 ', el('code', {text: s.sha256 + '\u2026'}), ' \u00b7 written by ', el('code', {text: s.madeBy})])); });
        body.appendChild(list);
        body.appendChild(el('p', {class: 'small', text: 'Reports and scripts are named without their folders. They are in the repository of this project, with the full hash of each report in the aggregate file.'}));
      });
      var src = clear($('sources'));
      data.sources.forEach(function (s) { src.appendChild(el('li', {}, [el('code', {text: fileName(s.file)}), ' \u00b7 sha256 ', el('code', {text: s.sha256.slice(0, 12) + '\u2026'}), ' \u00b7 ', el('code', {text: commandName(s.madeBy)})])); });
      var limits = clear($('limitsList'));
      data.limits.forEach(function (text) { limits.appendChild(el('li', {text: text})); });
    }

    /* ----- wire up ----- */

    Array.prototype.forEach.call($('mode').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { setPrice(b.getAttribute('data-price')); change(); });
    });
    $('cmpTable').addEventListener('toggle', function () { if (this.open) drawComparisonTable(); });
    $('cmpCsv').addEventListener('click', function () {
      download('deflate-comparison-by-date.csv', csvComparison(data), 'text/csv');
      say('cmpSay', 'CSV made for all ' + c.dates.length + ' decision dates. Blank cells are missing results.');
    });
    $('caseBtn').addEventListener('click', function () {
      download('deflate-case-' + state.price + '-' + state.date + '.json', caseText(data, state), 'application/json');
      say('exportSay', 'Case summary made. It holds public aggregate figures, file names and hashes only.');
    });
    $('caseBox').addEventListener('toggle', function () { if (this.open) $('casePreview').textContent = caseText(data, state); });
    $('copyLink').addEventListener('click', function () {
      touched = true; sync();
      var link = win.location.href.split('#')[0].split('?')[0] + toQuery(state) + '#results', field = $('linkOut');
      function done(ok) { say('exportSay', ok ? 'Link copied. It carries the price view, the decision date, the date range and the inspected day. Nothing else.' : 'Copy the link from the box.'); }
      field.focus(); field.select();
      if (win.navigator.clipboard && win.navigator.clipboard.writeText) win.navigator.clipboard.writeText(link).then(function () { done(true); }, function () { done(false); });
      else done(false);
    });

    // The contents bar stays at the top of the window and marks the section being read.
    // It reads the position of the page and nothing else: no figure, no saved state.
    function setupContents() {
      var bar = $('toc');
      if (!bar) return;
      var links = [].slice.call(bar.querySelectorAll('a')), now = null, waiting = false;
      var parts = links.map(function (a) { return $(a.getAttribute('href').slice(1)); });
      function mark() {
        waiting = false;
        // The section being read is the last one whose top has passed under the bar. At the very end of the page it is the last section.
        // Before the bar has reached the top of the window it is part of the page, and the line sits where it will be.
        var line = Math.min(Math.max(bar.getBoundingClientRect().bottom, 0), 48) + 16, at = 0;
        parts.forEach(function (part, i) { if (part && part.getBoundingClientRect().top <= line) at = i; });
        if (win.innerHeight + win.scrollY >= doc.documentElement.scrollHeight - 2) at = parts.length - 1;
        if (links[at] === now) return;
        if (now) now.removeAttribute('aria-current');
        now = links[at];
        now.setAttribute('aria-current', 'location');
        // On a narrow screen the bar is one line that scrolls sideways. The marked link is kept in sight. Only the bar moves, never the page.
        var left = now.offsetLeft, right = left + now.offsetWidth;
        if (left < bar.scrollLeft + 12) bar.scrollLeft = Math.max(0, left - 12);
        else if (right > bar.scrollLeft + bar.clientWidth - 12) bar.scrollLeft = right - bar.clientWidth + 12;
      }
      function soon() { if (!waiting) { waiting = true; win.requestAnimationFrame(mark); } }
      win.addEventListener('scroll', soon, {passive: true});
      win.addEventListener('resize', soon);
      mark();
    }

    // The page must be laid out before the charts are drawn: they measure their own width.
    doc.body.classList.add('ready');
    try {
      setPrice(state.price);
      setDate(state.date);
      drawDay21();
      setupCash();
      setupNetwork();
      drawGaps();
      drawTraces();
      sync();
      setupContents();
    } catch (problem) {
      unavailable('The page could not draw its charts from the evidence file.');
      throw problem;
    }
  };

  return api;
});
