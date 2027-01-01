/* Geography: the example region.

   Everything this screen shows comes from geo.json, and geo.json holds an
   INVENTED region on an abstract grid. The label "Example region · invented
   data" is on the map, the table, every tooltip and every export.

   The file has two parts. The first is pure: it checks the file, works out
   the five metrics from the published counts, ranks cells and reads the link.
   Node loads that part for the tests and for the experimental planner. The
   second part draws the page and exports exactly {render(main), title}.

   It stores nothing in the browser. The only state is the link. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------ pure part

  const SCHEMA = 'deflate-geo-1', KIND = 'invented example', LABEL = 'Example region · invented data';
  const METRICS = Object.freeze(['count', 'rate', 'gapGb', 'share', 'agreement']);
  const SORTS = Object.freeze(['rank', 'cell', 'sites', ...METRICS]);
  const STATES = ['shown', 'suppressed', 'none'];
  const WITHHELD = 'Withheld', EMPTY = 'No sites';
  const whole = v => Number.isSafeInteger(v) && v >= 0;
  const text = v => typeof v === 'string' && v.length > 0;

  // Cell ids are a row letter and a column number: A2 comes before A10.
  const byId = (a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : Number(a.slice(1)) - Number(b.slice(1));

  // Is this file one the screen may draw? Returns null, or the reason it is not.
  // A withheld cell that carries any figure fails the whole file.
  function check(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return 'it is not a JSON object';
    if (d.schema !== SCHEMA) return 'its schema is not ' + SCHEMA;
    if (d.kind !== KIND || d.label !== LABEL) return 'it is not marked as the invented example';
    const t = d.thresholds, g = d.grid;
    if (!t || !whole(t.minSites) || !whole(t.minSide) || !whole(t.maxTopSharePct) || !whole(t.freshnessDays)) return 'the display thresholds are missing';
    if (!g || !Array.isArray(g.cells) || !g.cells.length || !Array.isArray(g.blocks) || !whole(g.rows) || !whole(g.cols)) return 'the grid is missing';
    const blocks = new Set(g.blocks.map(b => b && b.id)), ids = g.cells.map(c => c && c.id);
    if (new Set(ids).size !== ids.length) return 'a grid cell is listed twice';
    for (const c of g.cells)
      if (!text(c.id) || !/^[A-Z]\d{1,2}$/.test(c.id) || !whole(c.col) || !whole(c.row) || c.col >= g.cols || c.row >= g.rows || !blocks.has(c.block))
        return 'a grid cell is malformed';
    if (!Array.isArray(d.metrics) || d.metrics.map(m => m && m.id).join() !== METRICS.join() || d.metrics.some(m => !text(m.label) || !text(m.short) || !text(m.unit) || !text(m.denominator)))
      return 'the metric list is not the expected five';
    if (![d.notice, d.clock, d.population, d.recipe].every(text) || !Array.isArray(d.limits) || !Array.isArray(d.sources)) return 'its description is incomplete';
    if (!Array.isArray(d.periods) || !d.periods.length) return 'there is no period';
    const seen = new Set();
    for (const p of d.periods) {
      if (!p || !/^p\d{1,2}$/.test(p.id) || seen.has(p.id) || !text(p.label) || !whole(p.firstDay) || !whole(p.lastDay) || !p.region ||
          !['shown', 'withheld'].includes(p.region.state) || !Array.isArray(p.sensitivity) || !p.validation) return 'a period is malformed';
      seen.add(p.id);
      for (const [list, want] of [[p.cells, ids], [p.blocks, g.blocks.map(b => b.id)]]) {
        if (!Array.isArray(list) || list.map(u => u && u.id).join() !== want.join()) return 'a period does not list exactly the grid';
        for (const u of list) {
          if (!STATES.includes(u.state)) return 'an unknown cell state';
          if (u.state !== 'shown') {
            if (Object.keys(u).sort().join() !== 'id,state') return 'a withheld or empty cell carries a figure';
            continue;
          }
          if (![u.sites, u.incidentSites, u.baselineBytes, u.incidentBytes].every(whole) || u.sites < t.minSites ||
              u.incidentSites < t.minSide || u.sites - u.incidentSites < t.minSide || u.incidentBytes > u.baselineBytes)
            return 'a shown cell breaks the display thresholds';
          const h = u.heartbeat;
          if (!h || (h.state !== 'shown' && h.state !== 'suppressed')) return 'a heartbeat split is malformed';
          if (h.state === 'shown' && (!whole(h.determinate) || !whole(h.silent) || h.silent < t.minSide || h.determinate - h.silent < t.minSide || h.determinate > u.incidentSites))
            return 'a heartbeat split breaks the display thresholds';
          if (h.state !== 'shown' && Object.keys(h).join() !== 'state') return 'a withheld heartbeat split carries a figure';
        }
      }
    }
    return null;
  }

  // One metric for one shown cell, from its published counts. null when the
  // metric has no value (no baseline traffic, or a withheld heartbeat split).
  function value(u, metric) {
    if (!u || u.state !== 'shown') return null;
    switch (metric) {
      case 'count': return u.incidentSites;
      case 'rate': return u.incidentSites / u.sites;
      case 'gapGb': return u.incidentBytes / 1e9;
      case 'share': return u.baselineBytes ? u.incidentBytes / u.baselineBytes : null;
      case 'agreement': return u.heartbeat.state === 'shown' && u.heartbeat.determinate ? u.heartbeat.silent / u.heartbeat.determinate : null;
      default: throw RangeError('Unknown metric');
    }
  }

  // Cells with a value for this metric, highest first. Equal values are put in
  // cell order, so the same file always gives the same ranking. `tied` marks them.
  function rank(cells, metric) {
    const rows = cells.map(c => ({id: c.id, value: value(c, metric)})).filter(r => r.value !== null)
      .sort((a, b) => b.value - a.value || byId(a.id, b.id));
    return rows.map((r, i) => ({...r, rank: i + 1, of: rows.length,
      tied: (i > 0 && rows[i - 1].value === r.value) || (i + 1 < rows.length && rows[i + 1].value === r.value)}));
  }
  const ranks = (cells, metric) => new Map(rank(cells, metric).map(r => [r.id, r]));

  const grouped = (v, digits = 0) => v.toLocaleString('en-US', {minimumFractionDigits: digits, maximumFractionDigits: digits});
  function fmt(metric, v) {
    if (v === null || v === undefined) return WITHHELD;
    if (metric === 'count' || metric === 'sites') return grouped(v);
    if (metric === 'gapGb') return grouped(v, v < 100 ? 1 : 0);
    return grouped(100 * v, 1) + '%';
  }
  const gb = bytes => { const v = bytes / 1e9; return grouped(v, v < 100 ? 1 : 0); };
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  // Five equal steps between the lowest and highest shown value.
  function scale(values, steps = 5) {
    const list = values.filter(v => v !== null);
    if (!list.length) return {min: null, max: null, steps, step: () => null, edges: []};
    const min = Math.min(...list), max = Math.max(...list), width = (max - min) / steps;
    return {min, max, steps, edges: Array.from({length: steps + 1}, (_, i) => i === steps ? max : min + i * width),
      step: v => v === null ? null : max === min ? Math.floor(steps / 2) : Math.min(steps - 1, Math.floor((v - min) / width))};
  }

  // Read the public link: #geo?metric=rate&period=p2&cell=B4&sort=sites&dir=desc.
  // Anything not understood falls back to the default and leaves a note.
  function parse(hash, d) {
    const notes = [], state = {metric: METRICS[0], period: d.periods[0].id, cell: null, sort: 'rank', dir: 'asc'};
    const query = String(hash || '').replace(/^#/, '').replace(/^geo/, '').replace(/^\?/, '');
    const show = v => '"' + String(v).slice(0, 16).replace(/[^\w .-]/g, '?') + '"';
    for (const part of query ? query.split('&') : []) {
      const cut = part.indexOf('='), key = cut < 0 ? part : part.slice(0, cut);
      let v = cut < 0 ? '' : part.slice(cut + 1);
      try { v = decodeURIComponent(v); } catch { v = ''; }
      if (key === 'metric') { if (METRICS.includes(v)) state.metric = v; else notes.push('There is no metric ' + show(v) + '. Showing ' + d.metrics[0].label.toLowerCase() + '.'); }
      else if (key === 'period') {
        const id = /^\d+$/.test(v) ? 'p' + v : v;
        if (d.periods.some(p => p.id === id)) state.period = id; else notes.push('There is no period ' + show(v) + '. Showing ' + d.periods[0].label + '.');
      }
      else if (key === 'cell') { if (d.grid.cells.some(c => c.id === v)) state.cell = v; else notes.push('There is no cell ' + show(v) + '. No cell is selected.'); }
      else if (key === 'sort') { if (SORTS.includes(v)) state.sort = v; else notes.push('The table cannot be sorted by ' + show(v) + '. Sorted by rank.'); }
      else if (key === 'dir') { if (v === 'asc' || v === 'desc') state.dir = v; else notes.push('The sort direction ' + show(v) + ' is not known. Using the default.'); }
      else if (key) notes.push('The link option ' + show(key) + ' is not known and was ignored.');
    }
    return {state, notes};
  }
  const link = s => '#geo?metric=' + s.metric + '&period=' + s.period + (s.cell ? '&cell=' + s.cell : '') +
    (s.sort !== 'rank' || s.dir !== 'asc' ? '&sort=' + s.sort + '&dir=' + s.dir : '');

  // Table order. Withheld and empty cells have nothing to sort by: they go
  // last, in cell order, whichever way the column is sorted.
  function order(period, state) {
    const r = ranks(period.cells, state.metric), flip = state.dir === 'desc' ? -1 : 1;
    const key = c => state.sort === 'rank' ? (r.has(c.id) ? r.get(c.id).rank : null) :
      state.sort === 'sites' ? (c.state === 'shown' ? c.sites : null) : value(c, state.sort);
    return [...period.cells].sort((a, b) => {
      if (state.sort === 'cell') return flip * byId(a.id, b.id);
      const x = key(a), y = key(b);
      if (x === null || y === null) return x === null && y === null ? (a.state === b.state ? byId(a.id, b.id) : STATES.indexOf(a.state) - STATES.indexOf(b.state)) : x === null ? 1 : -1;
      return flip * (x - y) || byId(a.id, b.id);
    });
  }

  // Why a cell with few gaps can still matter: its gaps sit on a larger share
  // of its traffic than its place by count suggests. Returns the cell where
  // that difference is widest, or null if no cell stands out.
  function standout(period) {
    const count = ranks(period.cells, 'count'), share = ranks(period.cells, 'share');
    let best = null;
    for (const [id, c] of count) {
      const s = share.get(id);
      if (!s) continue;
      const lift = c.rank - s.rank;
      if (lift > 0 && (!best || lift > best.lift || (lift === best.lift && byId(id, best.id) < 0))) best = {id, lift, count: c, share: s};
    }
    return best && best.lift >= Math.ceil(count.size / 4) ? best : null;
  }
  function lowCountNote(period, id) {
    const count = ranks(period.cells, 'count').get(id), share = ranks(period.cells, 'share').get(id), amount = ranks(period.cells, 'gapGb').get(id);
    if (!count || !share || count.rank <= count.of / 2) return null;
    if (share.rank <= share.of / 4 || amount.rank <= amount.of / 4)
      return 'Few gaps, but they sit on a lot of this cell’s traffic: ' + ordinal(count.rank) + ' of ' + count.of + ' by sites with a gap, ' +
        ordinal(share.rank) + ' by share of baseline GB and ' + ordinal(amount.rank) + ' by prior GB. A ranking by count alone would pass over it.';
    return null;
  }

  // One sentence for a screen reader when a cell is selected.
  function summary(d, period, id, metric) {
    const cell = period.cells.find(c => c.id === id), m = d.metrics.find(x => x.id === metric);
    if (!cell) return '';
    if (cell.state === 'suppressed') return 'Cell ' + id + ', ' + period.label + '. Withheld by the privacy rule. No figure is shown. ' + LABEL + '.';
    if (cell.state === 'none') return 'Cell ' + id + ', ' + period.label + '. No eligible sites were placed here. ' + LABEL + '.';
    const r = ranks(period.cells, metric).get(id), v = value(cell, metric);
    return 'Cell ' + id + ', ' + period.label + '. ' + m.label + ': ' + (v === null ? 'withheld' : fmt(metric, v) + (metric === 'count' ? ' sites' : metric === 'gapGb' ? ' GB' : '') +
      ', rank ' + r.rank + ' of ' + r.of) + '. ' + grouped(cell.incidentSites) + ' of ' + grouped(cell.sites) + ' eligible sites had a gap. ' + LABEL + '.';
  }

  // The table as a file. The label is the first line and is repeated in every row.
  function csv(d, period, state) {
    const m = d.metrics.find(x => x.id === state.metric), r = ranks(period.cells, state.metric);
    const cell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const lines = ['# ' + LABEL, '# ' + d.notice, '# ' + period.label + ', days ' + period.firstDay + ' to ' + period.lastDay + ' of an invented calendar. ' + period.cutoff + '.',
      '# Ranked by: ' + m.label + ' (' + m.unit + '). ' + m.denominator,
      '# A cell is withheld below ' + d.thresholds.minSites + ' eligible sites, below ' + d.thresholds.minSide + ' sites on either side of a split, when one site carries more than ' +
        d.thresholds.maxTopSharePct + '% of its traffic, or to protect another withheld cell.',
      ['label', 'period', 'cell', 'block', 'state', 'eligible_sites', 'sites_with_a_gap', 'gap_rate', 'prior_gb_at_gap_sites', 'share_of_baseline_gb', 'heartbeat_agreement', 'rank_by_' + state.metric].join(',')];
    const blockOf = new Map(d.grid.cells.map(c => [c.id, c.block]));
    for (const c of order(period, state)) {
      const shown = c.state === 'shown', num = (metric, digits) => { const v = value(c, metric); return v === null ? '' : v.toFixed(digits); };
      lines.push([LABEL, period.id, c.id, blockOf.get(c.id), shown ? 'shown' : c.state === 'none' ? 'no eligible sites' : 'withheld',
        shown ? c.sites : '', shown ? c.incidentSites : '', num('rate', 4), num('gapGb', 3), num('share', 4), num('agreement', 4), r.has(c.id) ? r.get(c.id).rank : ''].map(cell).join(','));
    }
    return lines.join('\n') + '\n';
  }

  const core = {SCHEMA, KIND, LABEL, METRICS, SORTS, WITHHELD, EMPTY, byId, check, value, rank, ranks, fmt, gb, ordinal, scale, parse, link, order, standout, lowCountNote, summary, csv};
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  // ------------------------------------------------------------ the page

  const esc = v => String(v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
  const tag = '<span class="geoTag">' + esc(LABEL) + '</span>';
  const wide = root.matchMedia ? root.matchMedia('(min-width: 900px)') : {matches: true};
  const FILLS = 5;
  // A small square of the same pattern the map uses for a withheld or empty cell.
  const swatch = kind => '<svg class="geoSw" viewBox="0 0 14 14" aria-hidden="true"><rect width="14" height="14" fill="url(#' + (kind === 'none' ? 'geoDots' : 'geoHatch') + ')"/></svg>';
  let loaded = null, turn = 0, live = null;     // live: the screen that is on the page now

  function load() {
    if (loaded) return Promise.resolve(loaded);
    return fetch('geo.json', {cache: 'no-cache'}).then(r => {
      if (!r.ok) throw Error('geo.json could not be loaded (the server answered ' + r.status + ').');
      return r.json().catch(() => { throw Error('geo.json is not valid JSON.'); });
    }).then(d => {
      const why = check(d);
      if (why) throw Error('geo.json failed its check: ' + why + '.');
      return loaded = d;
    });
  }

  function unavailable(mount, why) {
    mount.innerHTML = '<section class="geo geoOff" data-geo-root data-geo-state="unavailable" aria-labelledby="geoOffTitle">' +
      '<p class="kicker">Geography</p><h1 id="geoOffTitle">The example region is not available</h1>' +
      '<p class="geoLede">' + esc(why) + ' Nothing is drawn, so no figure can be mistaken for a real one.</p>' +
      '<p class="geoLede">The rest of Deflate does not need this file. <a class="link" href="#draft">Open the Challenge</a> or <a class="link" href="findings.html">read the Findings</a>.</p>' +
      '<p class="muted">No location data has been read for Deflate. When it is, this screen needs a new, reviewed file before it shows anything.</p></section>';
  }

  // Corners of one hexagon, pointy side up.
  const R = 40, W = Math.sqrt(3) * R, PAD = 6, FOOT = 26;
  function centre(c) { return {x: PAD + W / 2 + c.col * W + (c.row % 2 ? W / 2 : 0), y: PAD + R + c.row * 1.5 * R}; }
  function corners(p, r) {
    const w = Math.sqrt(3) * r / 2;
    return [[p.x, p.y - r], [p.x + w, p.y - r / 2], [p.x + w, p.y + r / 2], [p.x, p.y + r], [p.x - w, p.y + r / 2], [p.x - w, p.y - r / 2]]
      .map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
  }

  function screen(mount, d, first) {
    const s = first.state;
    let notes = first.notes, opener = null;
    const period = () => d.periods.find(p => p.id === s.period);
    const metric = () => d.metrics.find(m => m.id === s.metric);
    const unitOf = id => id === 'count' ? ' sites' : id === 'gapGb' ? ' GB' : '';
    const stateWord = c => c.state === 'suppressed' ? WITHHELD : EMPTY;
    const body = mount.querySelector('.geoBody'), liveBox = mount.querySelector('.geoLive'), sheet = mount.querySelector('.geoSheet');

    function head(p) {
      const hit = standout(p);
      return '<div class="geoHead"><p class="kicker">Geography <span>·</span> ' + tag + '</p>' +
        '<h1>Few gaps can still mean a lot of traffic</h1>' +
        '<p class="geoLede">' + (hit ? 'In this invented region, cell <b>' + hit.id + '</b> is ' + ordinal(hit.count.rank) + ' of ' + hit.count.of + ' by sites with a reporting gap and ' +
          ordinal(hit.share.rank) + ' by the share of its traffic those sites carried. ' : 'Count the reporting gaps in each cell, then ask how much traffic sat behind them. ') +
        '<span class="geoMore">Switch the metric and the ranking moves. No real location data has been read for Deflate, so this is a made-up region on an abstract grid.</span></p></div>';
    }

    function controls() {
      const p = period();
      return '<div class="geoBar">' +
        '<div class="geoField"><span class="geoFieldName" id="geoMetricName">Metric</span>' +
        '<div class="seg geoSeg" role="group" aria-labelledby="geoMetricName">' + d.metrics.map(m =>
          '<button type="button" data-metric="' + m.id + '" data-k="metric:' + m.id + '" aria-pressed="' + (m.id === s.metric) + '">' + esc(m.short) + '</button>').join('') + '</div>' +
        '<select class="geoSelect" data-k="metricselect" aria-labelledby="geoMetricName">' + d.metrics.map(m =>
          '<option value="' + m.id + '"' + (m.id === s.metric ? ' selected' : '') + '>' + esc(m.label) + '</option>').join('') + '</select></div>' +
        '<div class="geoField"><span class="geoFieldName" id="geoPeriodName">Period</span>' +
        '<div class="seg geoPeriods" role="group" aria-labelledby="geoPeriodName">' + d.periods.map((x, i) =>
          '<button type="button" data-period="' + x.id + '" data-k="period:' + x.id + '" aria-pressed="' + (x.id === s.period) + '" aria-label="' + esc(x.label) + ', days ' + x.firstDay + ' to ' + x.lastDay + '">' + (i + 1) + '</button>').join('') + '</div>' +
        '<span class="geoDays">days ' + p.firstDay + '–' + p.lastDay + ' of an invented calendar</span></div></div>' +
        (notes.length ? '<p class="geoNote" role="status"><b>The link was adjusted.</b> ' + notes.map(esc).join(' ') + '</p>' : '');
    }

    function map(p) {
      const m = metric(), rk = ranks(p.cells, s.metric), sc = scale(p.cells.map(c => value(c, s.metric)));
      const width = 2 * PAD + (d.grid.cols + 0.5) * W, height = 2 * PAD + 2 * R + (d.grid.rows - 1) * 1.5 * R + FOOT, grid = new Map(d.grid.cells.map(c => [c.id, c]));
      const stop = s.cell || d.grid.cells[0].id;
      const hexes = p.cells.map(c => {
        const g = grid.get(c.id), at = centre(g), v = value(c, s.metric), shown = c.state === 'shown', step = sc.step(v), r = rk.get(c.id);
        const cls = 'geoHex' + (c.id === s.cell ? ' on' : '') + (shown ? v === null ? ' na' : ' f' + step : c.state === 'none' ? ' none' : ' hid');
        const say = c.id + ': ' + (shown ? v === null ? m.label + ' withheld' : m.label + ' ' + fmt(s.metric, v) + unitOf(s.metric) + ', rank ' + r.rank + ' of ' + r.of :
          c.state === 'none' ? 'no eligible sites' : 'withheld') + '. ' + LABEL + '.';
        return '<g class="' + cls + '" role="button" tabindex="' + (c.id === stop ? 0 : -1) + '" data-cell="' + c.id + '" data-k="hex:' + c.id + '" aria-pressed="' + (c.id === s.cell) + '" aria-label="' + esc(say) + '">' +
          '<polygon points="' + corners(at, R - 2) + '"/>' +
          '<text class="id" x="' + at.x.toFixed(1) + '" y="' + (at.y - 9).toFixed(1) + '">' + c.id + '</text>' +
          '<text class="v" x="' + at.x.toFixed(1) + '" y="' + (at.y + 12).toFixed(1) + '">' + (shown ? v === null ? WITHHELD : esc(fmt(s.metric, v)) : stateWord(c)) + '</text></g>';
      });
      // The selected cell is drawn last so its outline sits on top.
      hexes.sort((a, b) => a.includes('geoHex on') - b.includes('geoHex on'));
      const tick = v => esc(fmt(s.metric, s.metric === 'count' ? Math.round(v) : v));
      const ramp = sc.min === null ? '<p class="geoScaleName">No cell has a value for this metric in ' + esc(p.label) + '.</p>' :
        '<p class="geoScaleName">' + esc(m.label) + (m.unit === 'sites' ? '' : ', ' + esc(m.unit)) + ': five equal steps from ' + tick(sc.min) + ' to ' + tick(sc.max) + '</p>' +
        '<div class="geoScale" aria-hidden="true"><div class="geoRamp">' + Array.from({length: FILLS}, (_, i) => '<i class="f' + i + '"></i>').join('') + '</div>' +
        '<div class="geoTicks">' + sc.edges.map(v => '<span>' + tick(v) + '</span>').join('') + '</div></div>';
      return '<figure class="geoMap panel" aria-labelledby="geoMapTitle">' +
        '<figcaption><h2 id="geoMapTitle">' + esc(m.label) + ' <small>' + esc(m.unit) + '</small></h2>' + tag + '</figcaption>' +
        '<div class="geoMapBox"><svg viewBox="0 0 ' + width.toFixed(0) + ' ' + height.toFixed(0) + '" role="group" aria-label="Abstract hexagon map, ' + d.grid.rows + ' rows by ' + d.grid.cols +
        ' columns. The table holds the same figures. Arrow keys move between cells; Enter selects one.">' +
        '<defs><pattern id="geoHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" class="bg"/><line x1="0" y1="0" x2="0" y2="7"/></pattern>' +
        '<pattern id="geoDots" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" class="bg"/><circle cx="4" cy="4" r="1.1"/></pattern></defs>' +
        hexes.join('') + '<text class="geoStamp" x="' + PAD + '" y="' + (height - 8).toFixed(0) + '">' + esc(LABEL) + ' · abstract grid, no scale</text></svg>' +
        '<div class="geoTip" hidden></div></div>' +
        '<div class="geoLegend">' + ramp +
        '<ul class="geoKeys"><li>' + swatch('hid') + WITHHELD + ': too few sites, or one dominant site</li><li>' + swatch('none') + EMPTY + ': no eligible site placed here</li>' +
        (p.cells.some(c => c.state === 'shown' && value(c, s.metric) === null) ? '<li><i class="geoSw na"></i>Dashed outline: the cell is shown, but this metric is withheld</li>' : '') + '</ul>' +
        '<p class="geoDenominator">' + esc(m.denominator) + '</p></div></figure>';
    }

    function words(p, c) {
      return c.state === 'none' ? '<p>No eligible site was placed in this cell for ' + esc(p.label) + ', so there is nothing to show.</p>' :
        '<p>No figure is shown for this cell in ' + esc(p.label) + '. Its sites still count in the totals for its block and for the region.</p>' +
        '<p class="geoRule">A cell is withheld when it has fewer than ' + d.thresholds.minSites + ' eligible sites, fewer than ' + d.thresholds.minSide +
        ' sites on either side of a split, one site carrying more than ' + d.thresholds.maxTopSharePct + '% of its traffic, or when showing it would let another withheld cell be worked out by subtraction. The file does not say which.</p>';
    }
    const big = (v, r, tail) => '<p class="geoBig">' + (v === null ? WITHHELD : esc(fmt(s.metric, v)) + '<span>' + esc(unitOf(s.metric)) + '</span>') +
      ' <small>' + esc(metric().label.toLowerCase()) + (r ? ' · rank ' + r.rank + ' of ' + r.of + (r.tied ? ', tied' : '') : tail || '') + '</small></p>';
    const gapLine = (p, c) => grouped(c.incidentSites) + ' of ' + grouped(c.sites) + ' eligible sites stopped reporting for 14 days in a row, starting in ' + esc(p.label) + '. A gap is not a closure.';
    function afterword(p, c) {
      const block = d.grid.cells.find(g => g.id === c.id).block, b = p.blocks.find(x => x.id === block), why = lowCountNote(p, c.id);
      return (c.heartbeat.state === 'shown' ? '' : '<p class="muted">The heartbeat split is withheld here: too few gaps could be checked on one side of it.</p>') +
        (why ? '<p class="geoWhy">' + esc(why) + '</p>' : '') +
        (b.state === 'shown' ? '<p class="geoBlock">Block ' + esc(block) + ' as a whole: ' + grouped(b.sites) + ' eligible sites, ' + grouped(b.incidentSites) + ' with a gap (' + fmt('rate', value(b, 'rate')) + ').</p>' : '');
    }

    // The phone sheet: one cell, top to bottom.
    function facts(p, c) {
      if (c.state !== 'shown') return '<p class="geoBig">' + stateWord(c) + '</p>' + words(p, c);
      return big(value(c, s.metric), ranks(p.cells, s.metric).get(c.id)) + '<p>' + gapLine(p, c) + '</p>' +
        '<table class="geoFacts"><caption class="sr">All five metrics for cell ' + c.id + '. ' + esc(LABEL) + '</caption><thead><tr><th scope="col">Metric</th><th scope="col">Value</th><th scope="col">Rank</th></tr></thead><tbody>' +
        d.metrics.map(x => {
          const xv = value(c, x.id), xr = ranks(p.cells, x.id).get(c.id);
          return '<tr' + (x.id === s.metric ? ' class="on"' : '') + '><th scope="row">' + esc(x.label) + ' <small>' + esc(x.unit) + '</small></th><td>' +
            (xv === null ? WITHHELD : esc(fmt(x.id, xv))) + '</td><td>' + (xr ? xr.rank + ' of ' + xr.of : '—') + '</td></tr>';
        }).join('') + '</tbody></table>' + afterword(p, c);
    }

    // The desktop panel: the five metrics side by side, for one cell or for the whole region.
    function stats(p, unit, cellId) {
      return '<table class="geoStats"><caption class="sr">All five metrics for ' + (cellId ? 'cell ' + cellId : 'the whole region') + ', ' + esc(p.label) + '. ' + esc(LABEL) + '</caption><thead><tr><td></td>' +
        d.metrics.map(x => '<th scope="col"' + (x.id === s.metric ? ' class="on"' : '') + '>' + esc(x.short) + '<small>' + esc(x.unit) + '</small></th>').join('') + '</tr></thead><tbody><tr><th scope="row">Value</th>' +
        d.metrics.map(x => { const v = value(unit, x.id); return '<td' + (x.id === s.metric ? ' class="on"' : '') + '>' + (v === null ? '<span class="geoNa">' + WITHHELD + '</span>' : esc(fmt(x.id, v))) + '</td>'; }).join('') + '</tr>' +
        (cellId ? '<tr class="geoRanks"><th scope="row">Rank</th>' + d.metrics.map(x => { const r = ranks(p.cells, x.id).get(cellId); return '<td' + (x.id === s.metric ? ' class="on"' : '') + '>' + (r ? r.rank + ' of ' + r.of : '—') + '</td>'; }).join('') + '</tr>' : '') +
        '</tbody></table>';
    }
    function detail(p) {
      const c = s.cell && p.cells.find(x => x.id === s.cell), reg = p.region;
      let title, inner;
      if (c && c.state === 'shown') {
        title = 'Cell ' + c.id;
        inner = '<div class="geoLead">' + big(value(c, s.metric), ranks(p.cells, s.metric).get(c.id)) + '<p>' + gapLine(p, c) + '</p></div>' + stats(p, c, c.id) + afterword(p, c);
      } else if (c) {
        title = 'Cell ' + c.id;
        inner = '<div class="geoLead"><p class="geoBig">' + stateWord(c) + '</p><div>' + words(p, c) + '</div></div>';
      } else if (reg.state === 'shown' && reg.located) {
        const all = {...reg.located, state: 'shown'};
        title = 'Whole region';
        inner = '<div class="geoLead">' + big(value(all, s.metric), null, ' · all placed sites') + '<p>' + grouped(all.incidentSites) + ' of ' + grouped(all.sites) +
          ' placed sites stopped reporting for 14 days in a row, starting in ' + esc(p.label) + '. A gap is not a closure.</p></div>' + stats(p, all, null) +
          '<p class="geoBlock">No cell is selected. Choose a cell in the table or on the map to read its figures and ranks here.</p>';
      } else {
        title = 'No cell selected';
        inner = '<p class="muted">The region total is withheld for ' + esc(p.label) + '. Choose a cell in the table or on the map to read its figures here.</p>';
      }
      return '<section class="geoDetail panel" aria-labelledby="geoDetailTitle"><div class="geoDetailHead"><h2 id="geoDetailTitle">' + title + ' <small>' + esc(p.label) + '</small></h2>' + tag + '</div>' + inner + '</section>';
    }

    function picked(p) {
      const c = s.cell && p.cells.find(x => x.id === s.cell);
      if (!c) return '<p class="geoPicked muted">Tap a cell or a row to read its figures.</p>';
      const v = value(c, s.metric), r = ranks(p.cells, s.metric).get(c.id);
      return '<p class="geoPicked"><b>' + c.id + '</b><span>' + (c.state !== 'shown' ? stateWord(c) : v === null ? metric().short + ' withheld' :
        esc(fmt(s.metric, v) + unitOf(s.metric)) + ' · rank ' + r.rank + ' of ' + r.of) + '</span>' +
        '<button type="button" class="quiet" data-open="' + c.id + '" data-k="open">Details</button></p>';
    }

    function table(p) {
      const m = metric(), rk = ranks(p.cells, s.metric);
      const col = (id, label, unit) => '<th scope="col" class="c-' + id + (id === s.metric ? ' on' : '') + '" aria-sort="' + (s.sort === id ? s.dir + 'ending' : 'none') + '">' +
        '<button type="button" data-sort="' + id + '" data-k="sort:' + id + '"><span>' + esc(label) + '</span>' + (unit ? '<small>' + esc(unit) + '</small>' : '') +
        '<i class="geoArrow" aria-hidden="true">' + (s.sort === id ? s.dir === 'asc' ? '▲' : '▼' : '') + '</i></button></th>';
      // Cells with no figure have nothing to rank or compare, so they do not take a row each. They close the
      // table as two rows, one for each reason, and every cell in them can still be chosen. Always in cell order.
      const rest = (state, cls, label) => {
        const cells = p.cells.filter(c => c.state === state).sort((a, b) => byId(a.id, b.id));
        if (!cells.length) return '';
        return '<tr class="geoRest ' + cls + (cells.some(c => c.id === s.cell) ? ' selected' : '') + '"><td class="c-rank"></td><td class="geoState" colspan="' + (2 + METRICS.length) + '">' +
          '<span class="geoRestWhy">' + swatch(cls) + '<b>' + label + '</b> · ' + cells.length + (cells.length === 1 ? ' cell' : ' cells') + ', no figure shown</span><span class="geoIds">' +
          cells.map(c => '<button type="button" class="geoPick" data-cell="' + c.id + '" data-k="row:' + c.id + '" aria-pressed="' + (c.id === s.cell) + '" aria-label="' + c.id + ', ' + label.toLowerCase() + '">' + c.id + '</button>').join('') +
          '</span></td></tr>';
      };
      const rows = order(p, s).filter(c => c.state === 'shown').map(c => {
        const pick = '<th scope="row" class="c-cell"><button type="button" class="geoPick" data-cell="' + c.id + '" data-k="row:' + c.id + '" aria-pressed="' + (c.id === s.cell) + '">' + c.id + '</button></th>';
        const r = rk.get(c.id);
        return '<tr data-cell="' + c.id + '"' + (c.id === s.cell ? ' class="selected"' : '') + '><td class="c-rank">' + (r ? r.rank : '<span class="geoNa">—</span>') + '</td>' + pick +
          '<td class="c-sites">' + grouped(c.sites) + '</td>' + METRICS.map(id => {
            const v = value(c, id);
            return '<td class="c-' + id + (id === s.metric ? ' on' : '') + '">' + (v === null ? '<span class="geoNa">' + WITHHELD + '</span>' : esc(fmt(id, v))) + '</td>';
          }).join('') + '</tr>';
      }).join('');
      return '<section class="geoTableBox panel" aria-labelledby="geoTableTitle"><div class="geoTableHead"><h2 id="geoTableTitle">Every cell <small>' + esc(p.label) + '</small></h2>' + tag + '</div>' +
        '<table class="geoTable"><caption>' + esc(LABEL) + '. ' + d.grid.cells.length + ' cells, ' + esc(p.label) + ', ranked by ' + esc(m.label.toLowerCase()) +
        '. Choose a column heading to sort. Choose a cell to read its figures.</caption><thead><tr>' +
        col('rank', 'Rank', '') + col('cell', 'Cell', '') + col('sites', 'Sites', 'eligible') + d.metrics.map(x => col(x.id, x.short, x.unit)).join('') + '</tr></thead><tbody>' + rows +
        rest('suppressed', 'hid', WITHHELD) + rest('none', 'none', 'No eligible sites') + '</tbody></table>' +
        '<div class="geoExport"><button type="button" class="quiet" data-export="csv" data-k="csv">Download this table (CSV)</button>' +
        '<button type="button" class="quiet" data-export="link" data-k="copy">Copy a link to this view</button><output class="geoCopied" aria-live="polite"></output></div></section>';
    }

    function plan() {
      const x = d.experiment;
      if (!x || !Array.isArray(x.plans) || x.plans.length !== 2) return '';
      const [a, b] = x.plans, most = Math.max(a.demandBytes, 1);
      const dots = n => '<span class="geoDotRow" aria-hidden="true">' + Array.from({length: x.regions}, (_, i) => '<i class="' + (i < n ? 'in' : 'out') + '"></i>').join('') + '</span>';
      const row = (q, cls, paid) => '<tr role="row"' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row" role="rowheader">' + esc(q.label) + '<small>' + esc(q.rule) + '</small></th>' +
        '<td role="cell" class="geoServed" data-label="Traffic served, of ' + gb(a.demandBytes) + ' GB asked for"><span class="geoTrack" aria-hidden="true"><i style="width:' + (100 * q.servedBytes / most).toFixed(1) + '%"></i></span><b>' + gb(q.servedBytes) + ' GB</b></td>' +
        '<td role="cell" class="geoDots" data-label="Regions with a site open on day 14">' + dots(q.regionsOpen) + '<b>' + q.regionsOpen + ' of ' + x.regions + '</b></td>' +
        '<td role="cell" class="geoPaid" data-label="HNT paid, of scheduled">' + paid + '</td></tr>';
      const gap = a.servedBytes - b.servedBytes, more = b.regionsOpen - a.regionsOpen;
      return '<section class="geoPlan panel" aria-labelledby="geoPlanTitle"><div class="geoPlanHead"><div><p class="kicker">Experimental planner</p>' +
        '<h2 id="geoPlanTitle">Traffic versus presence: the same ' + x.budgetHnt + ' HNT, two aims</h2></div>' +
        '<span class="geoTag">Experimental · invented data · presence is a proxy</span></div>' +
        '<p class="geoLede">' + (more > 0 ? 'Keeping a site open in ' + more + ' more region' + (more === 1 ? '' : 's') + ' costs ' + gb(gap) + ' GB of served traffic in this made-up case.' :
          'On this made-up board the two aims keep the same number of regions open.') +
        ' ' + x.sites + ' invented sites in ' + x.regions + ' cells over 14 days, replayed on the same cash ledger as the rest of Deflate.</p>' +
        '<table class="geoPlanTable" role="table"><caption class="sr">Two plans for the same budget. ' + esc(x.label) + '</caption><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Plan</th><th scope="col" role="columnheader">Traffic served <small>of ' + gb(a.demandBytes) + ' GB asked for</small></th>' +
        '<th scope="col" role="columnheader">Regions with a site open on day 14</th><th scope="col" role="columnheader">HNT paid <small>of scheduled</small></th></tr></thead><tbody role="rowgroup">' +
        row(a, '', grouped(a.paidHnt, 1) + ' of ' + a.scheduledHnt) + row(b, '', grouped(b.paidHnt, 1) + ' of ' + b.scheduledHnt) +
        (x.noGrants ? row(x.noGrants, 'geoRef', 'none') : '') + '</tbody></table>' +
        '<p class="muted">' + esc(x.note) + '</p></section>';
    }

    function notesBox(p) {
      const reg = p.region, t = d.thresholds, pct = (a, b) => b ? grouped(100 * a / b, 1) + '%' : '—';
      const names = {located: 'Placed in a cell', missing: 'No trusted position before the cutoff', stale: 'Latest position older than ' + t.freshnessDays + ' days', conflicting: 'Competing cells', unmatched: 'Position not on the grid', other: 'Other reasons, pooled'};
      const match = reg.state === 'shown' && reg.match ? '<table class="geoMini"><caption>Where the ' + grouped(reg.eligibleSites) + ' eligible sites of ' + esc(p.label) + ' ended up. ' + esc(LABEL) + '</caption><thead><tr><th scope="col">Outcome</th><th scope="col">Sites</th><th scope="col">Share of sites</th><th scope="col">Share of baseline GB</th></tr></thead><tbody>' +
        Object.keys(names).filter(k => reg.match[k]).map(k => '<tr><th scope="row">' + names[k] + '</th><td>' + grouped(reg.match[k].sites) + '</td><td>' + pct(reg.match[k].sites, reg.eligibleSites) + '</td><td>' + pct(reg.match[k].bytes, reg.eligibleBaselineBytes) + '</td></tr>').join('') + '</tbody></table>' : '<p>The split of placed and unplaced sites is withheld for this period.</p>';
      const sens = '<table class="geoMini"><caption>The same sites at four freshness windows. ' + esc(LABEL) + '</caption><thead><tr><th scope="col">Position no older than</th><th scope="col">Placed</th><th scope="col">Too old</th><th scope="col">Placed after a move</th></tr></thead><tbody>' +
        p.sensitivity.map(r => '<tr' + (r.freshnessDays === t.freshnessDays ? ' class="on"' : '') + '><th scope="row">' + r.freshnessDays + ' days' + (r.freshnessDays === t.freshnessDays ? ' (used here)' : '') + '</th><td>' +
          (r.match ? grouped(r.match.located.sites) : WITHHELD) + '</td><td>' + (!r.match ? WITHHELD : r.match.stale ? grouped(r.match.stale.sites) : r.match.other ? 'pooled' : '0') + '</td><td>' +
          (r.moved === null ? 'fewer than ' + t.minSide : grouped(r.moved)) + '</td></tr>').join('') + '</tbody></table>';
      const v = p.validation;
      const checkTable = v.state === 'shown' ? '<table class="geoMini"><caption>Did a 14-day usage gap coincide with heartbeats that carried on? By earlier traffic. ' + esc(LABEL) + '</caption><thead><tr><th scope="col">Traffic before the gap</th><th scope="col">Gaps</th><th scope="col">Heartbeat carried on</th><th scope="col">Silent on both feeds</th><th scope="col">Could not be checked</th><th scope="col">Reporting sites with a heartbeat, same days</th></tr></thead><tbody>' +
        v.byClass.map(r => r.state === 'shown' ? '<tr><th scope="row">' + esc(r.class) + '</th><td>' + grouped(r.gaps) + '</td><td>' + grouped(r.continued) + '</td><td>' + grouped(r.silent) + '</td><td>' + grouped(r.insufficient) + '</td><td>' + pct(r.reportingWithHeartbeat, r.reportingSiteWindows) + '</td></tr>' :
          '<tr><th scope="row">' + esc(r.class) + '</th><td colspan="5">' + (r.state === 'none' ? 'No gaps' : WITHHELD) + '</td></tr>').join('') +
        '<tr class="on"><th scope="row">All gaps</th><td>' + grouped(v.gaps) + '</td><td>' + grouped(v.continued) + '</td><td>' + grouped(v.silent) + '</td><td>' + grouped(v.insufficient) + '</td><td>' + pct(v.reportingWithHeartbeat, v.reportingSiteWindows) + '</td></tr></tbody></table>' : '<p>The heartbeat check is withheld for this period.</p>';
      return '<section class="geoNotes panel" aria-labelledby="geoNotesTitle"><h2 id="geoNotesTitle">How to read this, and what it cannot say</h2>' +
        '<ul class="geoLimits">' + d.limits.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' +
        '<details><summary>How sites were placed in cells</summary><p>' + esc(d.population) + '</p><div class="geoScroll" role="region" tabindex="0" aria-label="Placement tables. Scrolls sideways on a narrow screen.">' + match + sens + '</div></details>' +
        '<details><summary>The heartbeat check</summary><p>For each gap, the heartbeat feed is read over the same 14 silent days. If a heartbeat partition in those days is partial or missing, or the site was never seen in that feed, the gap cannot be checked. This check looks at the outcome window, so it never feeds a plan for that window.</p><div class="geoScroll" role="region" tabindex="0" aria-label="Heartbeat check table. Scrolls sideways on a narrow screen.">' + checkTable + '</div></details>' +
        '<details><summary>What is withheld, and why</summary><p>A cell is shown only with at least ' + t.minSites + ' eligible sites in the period and at least ' + t.minSide + ' sites on each side of the gap / no gap split. It is also withheld when one site carries more than ' + t.maxTopSharePct +
        '% of its traffic. More cells are then withheld so that a hidden cell cannot be worked out by subtracting the shown ones from a block total or the region total.' +
        (reg.state === 'shown' && reg.suppressed ? ' In ' + esc(p.label) + ', ' + reg.suppressed.cells + ' cells are withheld. Together they hold ' + grouped(reg.suppressed.sites) + ' sites (' + pct(reg.suppressed.sites, reg.located.sites) + ' of placed sites) and ' + pct(reg.suppressed.baselineBytes, reg.located.baselineBytes) + ' of placed baseline GB.' : '') + '</p></details>' +
        '<details><summary>Where the file comes from</summary><p>' + esc(d.notice) + '</p><p>' + esc(d.clock) + '</p><p>' + esc(d.grid.extent) + ' ' + esc(d.grid.attribution) + '</p><p>Rebuild: <code>' + esc(d.recipe) + '</code>. ' + d.sources.map(x => esc(x.name) + ': ' + esc(x.detail)).join(' ') + '</p></details></section>';
    }

    function draw(focusKey) {
      const p = period();
      body.innerHTML = head(p) + controls() + '<div class="geoCols"><div class="geoLeft">' + map(p) + picked(p) + '</div><div class="geoRight">' + detail(p) + table(p) + '</div></div>' + plan() + notesBox(p);
      if (/^#geo/.test(location.hash) && location.hash !== link(s)) history.replaceState(null, '', link(s));
      if (focusKey) { const el = body.querySelector('[data-k="' + focusKey + '"]'); if (el) el.focus({preventScroll: true}); }
    }

    function set(change, focusKey, announce) {
      Object.assign(s, change);
      notes = [];
      draw(focusKey);
      if (announce) liveBox.textContent = announce;
    }

    function select(id, from) {
      set({cell: id}, from, summary(d, period(), id, s.metric));
      if (!wide.matches) openSheet(from);
    }

    function openSheet(from) {
      const p = period(), c = p.cells.find(x => x.id === s.cell);
      if (!c) return;
      opener = from;
      sheet.innerHTML = '<div class="geoSheetHead"><h2 id="geoSheetTitle" tabindex="-1">Cell ' + c.id + ' <small>' + esc(p.label) + '</small></h2><button type="button" class="iconBtn" data-close aria-label="Close">×</button></div>' +
        '<p class="geoSheetTag">' + tag + '</p>' + facts(p, c) + '<button type="button" class="quiet wide" data-close>Back to the list</button>';
      if (!sheet.open) sheet.showModal();
      sheet.querySelector('h2').focus();
    }
    sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) sheet.close(); });
    sheet.addEventListener('close', () => { const el = opener && body.querySelector('[data-k="' + opener + '"]'); if (el) el.focus(); });
    // Keep Tab inside the sheet while it is open.
    sheet.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const stops = [...sheet.querySelectorAll('button')], first = stops[0], last = stops[stops.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || !stops.includes(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !stops.includes(at))) { e.preventDefault(); (at === last ? first : stops[0]).focus(); }
    });

    body.addEventListener('click', e => {
      const el = e.target.closest('[data-metric],[data-period],[data-sort],[data-cell],[data-open],[data-export]');
      if (!el || !body.contains(el)) return;
      const k = el.dataset.k || (el.dataset.cell ? 'row:' + el.dataset.cell : undefined);
      if (el.dataset.metric) set({metric: el.dataset.metric}, k, 'Showing ' + d.metrics.find(m => m.id === el.dataset.metric).label + '.');
      else if (el.dataset.period) set({period: el.dataset.period}, k, 'Showing ' + d.periods.find(x => x.id === el.dataset.period).label + '.');
      else if (el.dataset.sort) {
        const id = el.dataset.sort, dir = s.sort === id ? (s.dir === 'asc' ? 'desc' : 'asc') : (id === 'rank' || id === 'cell' ? 'asc' : 'desc');
        set({sort: id, dir}, k, 'Table sorted by ' + el.querySelector('span').textContent + ', ' + dir + 'ending.');
      }
      else if (el.dataset.cell) select(el.dataset.cell, k);
      else if (el.dataset.open) openSheet(k);
      else if (el.dataset.export === 'csv') download();
      else if (el.dataset.export === 'link') copy();
    });
    body.addEventListener('change', e => {
      if (e.target.matches('.geoSelect')) set({metric: e.target.value}, 'metricselect', 'Showing ' + d.metrics.find(m => m.id === e.target.value).label + '.');
    });
    // The map is one Tab stop. Arrow keys walk the grid, Enter or Space selects.
    body.addEventListener('keydown', e => {
      const hex = e.target.closest && e.target.closest('.geoHex');
      if (!hex) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(hex.dataset.cell, hex.dataset.k); return; }
      if (e.key === 'Escape') { tip(null); return; }
      const move = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key];
      if (!move) return;
      e.preventDefault();
      const here = d.grid.cells.find(c => c.id === hex.dataset.cell), next = d.grid.cells.find(c => c.col === here.col + move[0] && c.row === here.row + move[1]);
      if (!next) return;
      hex.setAttribute('tabindex', '-1');
      const to = body.querySelector('.geoHex[data-cell="' + next.id + '"]');
      to.setAttribute('tabindex', '0');
      to.focus();
    });

    // One small tooltip for the map. It repeats what the cell's label says.
    function tip(hex) {
      const box = body.querySelector('.geoTip');
      if (!box) return;
      if (!hex) { box.hidden = true; return; }
      const p = period(), c = p.cells.find(x => x.id === hex.dataset.cell), v = value(c, s.metric), r = ranks(p.cells, s.metric).get(c.id), frame = box.parentNode.getBoundingClientRect(), at = hex.getBoundingClientRect();
      box.innerHTML = '<span class="geoTipLabel">' + esc(LABEL) + '</span><b>Cell ' + c.id + '</b>' +
        (c.state === 'shown' ? '<span>' + esc(metric().label) + ': ' + (v === null ? 'withheld' : esc(fmt(s.metric, v) + unitOf(s.metric)) + ' · rank ' + r.rank + ' of ' + r.of) + '</span><span>' + grouped(c.sites) + ' eligible sites</span>' :
          '<span>' + (c.state === 'none' ? 'No eligible sites' : 'Withheld by the privacy rule') + '</span>');
      box.hidden = false;
      const left = Math.max(4, Math.min(frame.width - box.offsetWidth - 4, at.left - frame.left + at.width / 2 - box.offsetWidth / 2));
      const above = at.top - frame.top - box.offsetHeight - 6;
      box.style.left = left + 'px';
      box.style.top = (above < 0 ? at.bottom - frame.top + 6 : above) + 'px';
    }
    body.addEventListener('pointerover', e => { const hex = e.target.closest && e.target.closest('.geoHex'); if (hex && e.pointerType !== 'touch') tip(hex); });
    body.addEventListener('pointerout', e => { if (e.target.closest && e.target.closest('.geoHex')) tip(null); });
    body.addEventListener('focusin', e => { const hex = e.target.closest && e.target.closest('.geoHex'); if (hex && hex.matches(':focus-visible')) tip(hex); });
    body.addEventListener('focusout', e => { if (e.target.closest && e.target.closest('.geoHex')) tip(null); });

    function download() {
      const p = period(), blob = new Blob([csv(d, p, s)], {type: 'text/csv;charset=utf-8'}), a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'deflate-example-region-invented-data-' + s.metric + '-' + p.id + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      body.querySelector('.geoCopied').textContent = 'Saved. The first line of the file says it is invented data.';
    }
    function copy() {
      const url = location.href.split('#')[0] + link(s), out = body.querySelector('.geoCopied');
      const shown = () => { out.innerHTML = 'Copy this link: <input class="geoLink" readonly aria-label="Link to this view" value="' + esc(url) + '">'; out.querySelector('input').select(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => { out.textContent = 'Link copied. It opens this metric, period and cell.'; }, shown);
      else shown();
    }

    draw();
    if (s.cell) liveBox.textContent = summary(d, period(), s.cell, s.metric);
    return {alive: () => body.isConnected, widened: () => { if (sheet.open) sheet.close(); }};
  }

  if (wide.addEventListener) wide.addEventListener('change', () => { if (live && live.alive() && wide.matches) live.widened(); });

  // Draw the screen into `main`. Safe to call again and again: each call
  // starts from the link in the address bar, and a slow load that finishes
  // after the visitor has moved on draws nothing.
  function render(main) {
    if (!main) return;
    const mine = ++turn;
    main.innerHTML = '<div class="geoMount" data-geo-turn="' + mine + '"><p class="muted" role="status">Loading the example region…</p></div>';
    const mount = main.firstElementChild, still = () => mine === turn && mount.isConnected;
    load().then(d => {
      if (!still()) return;
      mount.innerHTML = '<div class="geo" data-geo-root data-geo-state="ready"><div class="geoBody"></div><p class="sr geoLive" aria-live="polite"></p>' +
        '<dialog class="geoSheet" aria-labelledby="geoSheetTitle"></dialog></div>';
      live = screen(mount, d, parse(/^#geo/.test(location.hash) ? location.hash : '', d));
    }, error => { if (still()) unavailable(mount, error && error.message ? error.message : 'geo.json could not be loaded.'); });
  }

  root.SignalGeo = {render, title: 'Example region'};
})(globalThis);
