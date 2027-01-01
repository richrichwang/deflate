// Geography: region metrics, rankings and the experimental traffic-versus-presence
// planner. Everything here runs on INVENTED data: dist/geo.json, the invented
// fixture in pipeline/fixtures/geo/ and seeded random cases made in this file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const S = require('../dist/engine.js');
const View = require('../dist/geoview.js');
const G = require('../research/geo.js');
const gaps = require('../research/gaps.js');

const ROOT = path.join(__dirname, '..');
const file = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'geo.json'), 'utf8'));
const LABEL = 'Example region · invented data';
const python = (...args) => {
  const run = spawnSync('python3', args, {cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26});
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
};

// A small fixed random source, so every run makes the same cases.
function random(seed) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), pick: list => list[Math.floor(next() * list.length)]};
}
// Invented sites: none, light, middling or heavy traffic, a little different each day.
function madeUp(r, sites, regions) {
  const out = [];
  for (let i = 0; i < sites; i++) {
    const [lo, hi] = r.pick([[0, 0], [20, 900], [1000, 6000], [6000, 12000], [12000, 18000]]);
    const mean = r.int(lo, hi) * 1e6;
    out.push({id: 'made-up-' + i, region: 'R' + (i < regions ? i : r.int(0, regions - 1)), bytes: Array.from({length: 14}, () => Math.round(mean * r.int(70, 130) / 100))});
  }
  return out;
}
const inputs = (sites, extra = {}) => ({kind: G.INPUT_KIND, cutoffDay: 42, usedThroughDay: 41, positionsBeforeCutoff: true, sites, ...extra});
const tuple = p => [p.servedBytes, p.regionsOpen, p.scheduledHnt];

test('the public example file is invented, labelled and passes the screen\'s own check', () => {
  assert.equal(View.check(file), null);
  assert.equal(file.kind, 'invented example');
  assert.equal(file.label, LABEL);
  assert.match(file.notice, /invented/);
  assert.deepEqual(file.metrics.map(m => m.id), ['count', 'rate', 'gapGb', 'share', 'agreement']);
  for (const m of file.metrics) assert.ok(m.unit && m.denominator.length > 20, 'every metric states its unit and its denominator');
  assert.deepEqual([file.thresholds.minSites, file.thresholds.minSide, file.thresholds.maxTopSharePct], [20, 5, 50]);
  assert.doesNotMatch(JSON.stringify(file), /inv-site-|\/Users\/|\.cache|\d{4}-\d{2}-\d{2}|-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/, 'no site id, path, real date or coordinate pair');
  const words = [];
  (function walk(v) { if (typeof v === 'string') words.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(file);
  assert.ok(words.length > 100 && words.every(w => !/[A-Za-z0-9]{24,}/.test(w)), 'no text value looks like a key');
  for (const p of file.periods) {
    const states = new Set(p.cells.map(c => c.state));
    assert.deepEqual([...states].sort(), ['none', 'shown', 'suppressed'], 'some cells pass, some are withheld, some are empty');
    for (const c of p.cells) if (c.state !== 'shown') assert.deepEqual(Object.keys(c).sort(), ['id', 'state'], 'a withheld or empty cell carries no number and no reason');
  }
});

test('the five metrics on the screen are the ones the pipeline computed', () => {
  let checked = 0;
  for (const p of file.periods) for (const u of [...p.cells, ...p.blocks]) {
    if (u.state !== 'shown') { for (const id of G.metricIds) assert.equal(G.metric(u, id), null); continue; }
    for (const id of G.metricIds) {
      const mine = G.metric(u, id), theirs = u.metrics[id];
      if (theirs === null) assert.equal(mine, null, id);
      else assert.ok(Math.abs(mine - theirs) <= (id === 'gapGb' ? 5.1e-4 : 5.1e-7), `${p.id} ${u.id} ${id}: ${mine} against ${theirs}`);
      checked++;
    }
    assert.equal(G.metric(u, 'count'), u.incidentSites);
    assert.equal(G.metric(u, 'rate'), u.incidentSites / u.sites);
    if (u.heartbeat.state !== 'shown') assert.equal(G.metric(u, 'agreement'), null, 'a withheld heartbeat split gives no agreement figure');
  }
  assert.ok(checked > 300);
  assert.throws(() => G.metric(file.periods[0].cells.find(c => c.state === 'shown'), 'profit'), /Unknown metric/);
});

test('rankings are complete, in order, and the same every time', () => {
  for (const p of file.periods) for (const id of G.metricIds) {
    const r = G.rank(p.cells, id);
    assert.equal(r.length, p.cells.filter(c => G.metric(c, id) !== null).length);
    r.forEach((row, i) => {
      assert.equal(row.rank, i + 1);
      assert.equal(row.of, r.length);
      if (i) assert.ok(r[i - 1].value > row.value || (r[i - 1].value === row.value && View.byId(r[i - 1].id, row.id) < 0));
    });
    const shuffled = [...p.cells].reverse();
    assert.deepEqual(G.rank(shuffled, id), r, 'the order of the input does not change the ranking');
  }
  assert.deepEqual(Object.keys(G.rankings(file.periods[0].cells)), G.metricIds);
});

test('ties are broken by cell id, in number order, and are marked', () => {
  const cell = (id, incidents, sites = 40) => ({id, state: 'shown', sites, incidentSites: incidents, baselineBytes: 4e10, incidentBytes: incidents * 1e9, heartbeat: {state: 'suppressed'}});
  const cells = [cell('B10', 8), cell('A10', 8), cell('B2', 8), cell('A2', 8), cell('C1', 9), cell('C2', 7), {id: 'D1', state: 'suppressed'}, {id: 'D2', state: 'none'}];
  const r = G.rank(cells, 'count');
  assert.deepEqual(r.map(x => x.id), ['C1', 'A2', 'A10', 'B2', 'B10', 'C2']);
  assert.deepEqual(r.map(x => x.tied), [false, true, true, true, true, false]);
  assert.deepEqual(r.map(x => x.rank), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(G.rank(cells, 'agreement'), [], 'no cell has a heartbeat split, so no cell is ranked');
  // The table puts cells with nothing to sort by last, whichever way it is sorted.
  const period = {cells};
  for (const dir of ['asc', 'desc']) assert.deepEqual(View.order(period, {metric: 'count', sort: 'count', dir}).slice(-2).map(c => c.id), ['D1', 'D2']);
  assert.deepEqual(View.order(period, {metric: 'count', sort: 'cell', dir: 'asc'}).map(c => c.id), ['A2', 'A10', 'B2', 'B10', 'C1', 'C2', 'D1', 'D2']);
});

test('a cell with few gaps but a large share of traffic is explained, not passed over', () => {
  const p = file.periods[0], hit = View.standout(p);
  assert.ok(hit, 'the example has such a cell');
  assert.ok(hit.count.rank > hit.share.rank);
  const note = G.lowCountNote(p, hit.id);
  assert.match(note, /Few gaps, but they sit on a lot of this cell’s traffic/);
  assert.ok(note.includes(View.ordinal(hit.count.rank) + ' of ' + hit.count.of) && note.includes(View.ordinal(hit.share.rank) + ' by share'));
  const top = G.rank(p.cells, 'count')[0].id;
  assert.equal(G.lowCountNote(p, top), null, 'the cell with the most gaps needs no such note');
  assert.equal(G.lowCountNote(p, p.cells.find(c => c.state === 'suppressed').id), null);
});

test('links: valid parameters restore a view, invalid ones fall back with a note', () => {
  const good = View.parse('#geo?metric=rate&period=p2&cell=B4&sort=sites&dir=desc', file);
  assert.deepEqual(good, {state: {metric: 'rate', period: 'p2', cell: 'B4', sort: 'sites', dir: 'desc'}, notes: []});
  assert.equal(View.link(good.state), '#geo?metric=rate&period=p2&cell=B4&sort=sites&dir=desc');
  assert.deepEqual(View.parse(View.link(good.state), file).state, good.state);
  assert.deepEqual(View.parse('#geo', file), {state: {metric: 'count', period: 'p1', cell: null, sort: 'rank', dir: 'asc'}, notes: []});
  assert.equal(View.parse('#geo?period=3', file).state.period, 'p3');
  const bad = View.parse('#geo?metric=profit&period=p9&cell=ZZ9&sort=x&dir=up&whatever=1&cell=%E0%A4%A', file);
  assert.deepEqual(bad.state, {metric: 'count', period: 'p1', cell: null, sort: 'rank', dir: 'asc'});
  assert.equal(bad.notes.length, 7);
  assert.ok(bad.notes.every(n => !/[<>&]/.test(n)));
  assert.doesNotMatch(View.parse('#geo?cell=<script>alert(1)</script>', file).notes.join(' '), /[<>]/);
});

test('exports and spoken summaries carry the invented-data label, and no figure for a withheld cell', () => {
  const p = file.periods[0], state = {metric: 'share', period: 'p1', cell: null, sort: 'rank', dir: 'asc'};
  const lines = View.csv(file, p, state).trim().split('\n');
  assert.equal(lines[0], '# ' + LABEL);
  const rows = lines.filter(l => !l.startsWith('#')).slice(1);
  assert.equal(rows.length, p.cells.length);
  for (const row of rows) {
    const parts = row.split(',');
    assert.equal(parts[0], LABEL);
    const cell = p.cells.find(c => c.id === parts[2]);
    if (cell.state === 'shown') assert.equal(Number(parts[5]), cell.sites);
    else assert.deepEqual(parts.slice(5), ['', '', '', '', '', '', ''], 'withheld and empty rows are blank');
  }
  for (const c of p.cells) {
    const said = View.summary(file, p, c.id, 'rate');
    assert.ok(said.includes(LABEL) && said.includes('Cell ' + c.id));
    if (c.state !== 'shown') assert.doesNotMatch(said.replace(c.id, '').replace(p.label, ''), /\d/);
  }
});

test('the screen refuses a file that is not the invented example or that leaks a withheld figure', () => {
  const change = f => { const copy = JSON.parse(JSON.stringify(file)); f(copy); return View.check(copy); };
  const hidden = c => c.periods[0].cells.find(x => x.state === 'suppressed'), shown = c => c.periods[0].cells.find(x => x.state === 'shown');
  assert.match(change(c => { c.schema = 'deflate-geo-0'; }), /schema/);
  assert.match(change(c => { c.label = 'Northern region'; }), /invented example/);
  assert.match(change(c => { c.kind = 'regional aggregate'; }), /invented example/);
  assert.match(change(c => { hidden(c).sites = 7; }), /carries a figure/);
  assert.match(change(c => { hidden(c).metrics = {count: 2}; }), /carries a figure/);
  assert.match(change(c => { shown(c).sites = 19; }), /thresholds/);
  assert.match(change(c => { shown(c).incidentSites = 4; }), /thresholds/);
  assert.match(change(c => { shown(c).heartbeat = {state: 'shown', determinate: 9, silent: 4}; }), /heartbeat split/);
  assert.match(change(c => { shown(c).heartbeat = {state: 'suppressed', silent: 9}; }), /withheld heartbeat split carries a figure/);
  assert.match(change(c => { c.periods[0].cells.pop(); }), /exactly the grid/);
  assert.match(change(c => { c.metrics.pop(); }), /expected five/);
  assert.match(View.check(null), /not a JSON object/);
});

test('in a browser the screen exports exactly render and title, and keeps nothing in storage', () => {
  const source = fs.readFileSync(path.join(ROOT, 'dist', 'geoview.js'), 'utf8');
  const context = {};
  vm.runInNewContext(source, context);
  assert.deepEqual(Object.keys(context.SignalGeo).sort(), ['render', 'title']);
  assert.equal(typeof context.SignalGeo.render, 'function');
  assert.equal(typeof context.SignalGeo.title, 'string');
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  const css = fs.readFileSync(path.join(ROOT, 'dist', 'geo.css'), 'utf8');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /gradient|url\(\s*['"]?(?!#)|@import/, 'no gradient and no outside image');
  assert.match(css, /--g0:#[0-9a-f]{6};--g1:#[0-9a-f]{6};--g2:#[0-9a-f]{6};--g3:#[0-9a-f]{6};--g4:#[0-9a-f]{6}/);
});

test('geographic experiments stay apart from the scored challenge and the studies', () => {
  const uses = /require\(['"][^'"]*geo(view)?(\.js)?['"]\)|SignalGeo|geoview/;
  for (const name of fs.readdirSync(path.join(ROOT, 'research')).filter(n => n.endsWith('.js') && n !== 'geo.js'))
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'research', name), 'utf8'), uses, 'research/' + name + ' must not load the geography experiments');
  for (const name of ['engine.js', 'funding.js', 'planner.js', 'policy.js', 'after.js', 'my-rule.js'])
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'dist', name), 'utf8'), uses, 'dist/' + name + ' must not load the geography screen');
  const mine = fs.readFileSync(path.join(ROOT, 'research', 'geo.js'), 'utf8');
  assert.deepEqual([...mine.matchAll(/require\('([^']+)'\)/g)].map(m => m[1]).sort(), ['../dist/engine.js', '../dist/geoview.js', '../dist/planner.js']);
  assert.doesNotMatch(mine, /writeFile|appendFile|https?:\/\//, 'it writes nothing and contacts nothing');
  // Loading it pulls in the ledger and the planner only.
  const loaded = Object.keys(require.cache).filter(k => k.startsWith(path.join(ROOT, 'research')) && require.cache[k].children.some(c => c.id.endsWith(path.join('research', 'geo.js'))));
  assert.deepEqual(loaded, []);
});

test('the planner takes decision-time inputs only', () => {
  const sites = madeUp(random(1), 6, 3), set = {cost: 1.25, price: 2, cut: false};
  assert.equal(G.checkInputs(inputs(sites)), sites);
  assert.throws(() => G.compare(inputs(sites, {validation: {continued: 3}}), set, 6), /unknown input field "validation"/);
  assert.throws(() => G.compare(inputs(sites, {outcome: []}), set, 6), /unknown input field/);
  assert.throws(() => G.compare({...inputs(sites), kind: 'validation (outcome window)'}, set, 6), /not decision-time planner inputs/);
  assert.throws(() => G.compare(inputs(sites, {usedThroughDay: 42}), set, 6), /observed before the cutoff/);
  assert.throws(() => G.compare(inputs(sites, {positionsBeforeCutoff: false}), set, 6), /observed before the cutoff/);
  assert.throws(() => G.compare(inputs(sites.map((s, i) => i ? s : {...s, heartbeat: 'continued'})), set, 6), /unknown site field "heartbeat"/);
  assert.throws(() => G.compare(inputs(sites.map((s, i) => i ? s : {...s, bytes: s.bytes.slice(0, 13)})), set, 6), /exactly 14 days/);
  assert.throws(() => G.compare(inputs([...sites, sites[0]]), set, 6), /distinct ids/);
  assert.throws(() => G.example(inputs(sites, {budgetHnt: 6, period: 'p1'})), /only runs on the invented region/);
  assert.throws(() => G.solve(G.table(sites, set, 6), 'profit'), /traffic.*presence/);
  assert.match(G.PROXY, /Presence is a proxy/);
});

test('every cash figure in a plan is the production ledger\'s', () => {
  const r = random(11);
  for (let n = 0; n < 40; n++) {
    const sites = madeUp(r, 6, 3), set = {cost: r.pick([1, 1.25, 2]), price: r.pick([1, 2, 4]), cut: r.pick([false, true])}, budget = r.int(4, 14);
    const t = G.table(sites, set, budget, 6);
    for (const plan of [G.solve(t, 'traffic'), G.solve(t, 'presence'), G.heuristic(t, 'presence')]) {
      const runs = sites.map((s, i) => S.runSite(s.bytes, plan.grants[i] * 1e8, set.cost, set.price, set.cut));
      assert.equal(plan.servedBytes, runs.reduce((a, x) => a + x.served, 0));
      assert.equal(plan.sitesOpenDay14, runs.filter(x => x.closed === null).length);
      assert.equal(plan.regionsOpen, new Set(sites.filter((s, i) => runs[i].closed === null).map(s => s.region)).size);
      assert.ok(Math.abs(plan.paidHnt - runs.reduce((a, x) => a + x.paidBones, 0) / 1e8) < 1e-9);
      assert.equal(plan.scheduledHnt, plan.grants.reduce((a, g) => a + g, 0));
      assert.ok(plan.scheduledHnt <= budget && plan.grants.every(g => Number.isInteger(g) && g >= 0 && g <= 6));
      const replay = S.replay(sites, plan.grants.map(g => g * 1e8), set.cost, set.price, set.cut);
      assert.equal(replay.servedBytes, plan.servedBytes);
    }
  }
});

test('the grouped solver equals exhaustive enumeration on 300 small seeded cases', t => {
  const r = random(20261230);
  let cases = 0, plans = 0, differ = 0;
  for (let n = 0; n < 300; n++) {
    const regions = 3, sites = madeUp(r, 6, regions);
    const set = {cost: r.pick([0.75, 1, 1.25, 1.5, 2]), price: r.pick([1, 2, 4, 8]), cut: r.pick([false, false, true])};
    const budget = r.int(2, 10), cap = r.int(3, 6);
    const table = G.table(sites, set, budget, cap);
    const frontier = G.frontier(table);
    for (const objective of G.OBJECTIVES) {
      const exact = G.solve(table, objective), all = G.exhaustive(table, objective);
      assert.deepEqual(tuple(exact), tuple(all), `case ${n}, ${objective}: solver ${tuple(exact)} against enumeration ${tuple(all)}`);
      assert.deepEqual(frontier, all.frontier, `case ${n}: the whole trade-off curve`);
      plans += all.plans;
    }
    if (G.solve(table, 'traffic').regionsOpen !== G.solve(table, 'presence').regionsOpen) differ++;
    cases++;
  }
  assert.equal(cases, 300);
  assert.ok(differ >= 30, 'the two aims disagree often enough for the check to mean something: ' + differ);
  t.diagnostic(`exact solver matched exhaustive enumeration in 300 of 300 cases (6 sites, 3 regions, budgets 2 to 10 HNT, cap 3 to 6 HNT a site), both aims and the whole trade-off curve; ${plans} plans enumerated; the two aims kept a different number of regions in ${differ} cases`);
});

test('the solver also agrees with enumeration on uneven regions and a tight cap', () => {
  const r = random(5);
  for (let n = 0; n < 40; n++) {
    const sites = madeUp(r, 7, r.int(1, 4)), set = {cost: r.pick([1, 1.5]), price: r.pick([2, 4]), cut: false};
    const table = G.table(sites, set, r.int(0, 8), r.int(1, 4));
    for (const objective of G.OBJECTIVES) assert.deepEqual(tuple(G.solve(table, objective)), tuple(G.exhaustive(table, objective)));
  }
  const none = G.solve(G.table(madeUp(r, 5, 2), {cost: 1.25, price: 2, cut: false}, 0), 'presence');
  assert.equal(none.scheduledHnt, 0);
});

test('the greedy rule is a heuristic: its gap to the exhaustive optimum, measured', t => {
  const r = random(20261230);
  const tally = {traffic: {same: 0, worst: 0, sum: 0, regions: 0}, presence: {same: 0, worst: 0, sum: 0, regions: 0}};
  const CASES = 300;
  for (let n = 0; n < CASES; n++) {
    const sites = madeUp(r, 6, 3);
    const set = {cost: r.pick([0.75, 1, 1.25, 1.5, 2]), price: r.pick([1, 2, 4, 8]), cut: r.pick([false, false, true])};
    const table = G.table(sites, set, r.int(2, 10), r.int(3, 6));
    for (const objective of G.OBJECTIVES) {
      const best = G.exhaustive(table, objective), greedy = G.heuristic(table, objective), gap = G.shortfall(objective, best, greedy);
      assert.ok(!G.better(objective, greedy, best), 'a heuristic can never beat the enumerated optimum');
      assert.equal(greedy.method, 'greedy heuristic');
      const row = tally[objective];
      row.same += gap.same;
      row.regions += gap.regions > 0;
      if (objective === 'traffic' || gap.regions === 0) { row.worst = Math.max(row.worst, gap.servedPct); row.sum += gap.servedPct; }
    }
  }
  for (const objective of G.OBJECTIVES) {
    const row = tally[objective];
    t.diagnostic(`${objective}: greedy heuristic equal to the exhaustive optimum in ${row.same} of ${CASES} cases; fewer regions kept in ${row.regions} cases; ` +
      `served-GB shortfall ${objective === 'presence' ? 'where regions were equal ' : ''}mean ${(row.sum / CASES).toFixed(3)}%, worst ${row.worst.toFixed(2)}%`);
    assert.ok(row.same < CASES, 'it is not exact, which is why it is labelled a heuristic');
  }
});

test('the example comparison in the public file is what the planner gives for the pipeline\'s decision-time inputs', () => {
  const given = python('pipeline/geo.py', 'example-plan');
  assert.equal(given.kind, G.INPUT_KIND);
  assert.equal(given.invented, true);
  assert.ok(given.sites.every(s => /^inv-site-\d{5}$/.test(s.id) && Object.keys(s).sort().join() === 'bytes,id,region'));
  const x = G.example(given);
  assert.deepEqual(x, file.experiment);
  assert.equal(x.label, 'Experimental · invented data · presence is a proxy');
  const [traffic, presence] = x.plans;
  assert.ok(traffic.servedBytes >= presence.servedBytes && presence.regionsOpen >= traffic.regionsOpen);
  assert.ok(presence.regionsOpen > traffic.regionsOpen, 'the example shows a real trade-off');
  assert.ok(x.noGrants.scheduledHnt === 0 && x.noGrants.paidHnt === 0 && x.noGrants.servedBytes <= presence.servedBytes);
  for (const p of x.plans) assert.ok(p.scheduledHnt <= x.budgetHnt && p.paidHnt <= p.scheduledHnt && Math.abs(p.paidHnt + p.unpaidHnt - p.scheduledHnt) < 1e-6);
  assert.doesNotMatch(JSON.stringify(x), /inv-site-|"A\d"|"B\d"/, 'plan totals only: no site and no region is named');
  // Checked the slow way too, on a cut-down copy small enough to enumerate.
  const few = {...given, sites: given.sites.filter((s, i) => i % 4 === 0)};
  const table = G.table(G.checkInputs(few), {cost: 1.25, price: 2, cut: false}, 9, 5);
  for (const objective of G.OBJECTIVES) assert.deepEqual(tuple(G.solve(table, objective)), tuple(G.exhaustive(table, objective)));
});

test('the pipeline finds the same reporting gaps as the approved definition', () => {
  const out = python('pipeline/geo.py', 'gaps');
  assert.equal(out.invented, true);
  const panel = {days: out.usage_ok.map((_, i) => 'day ' + i), source: out.usage_ok, sites: out.sites, kind: 'invented fixture'};
  const want = gaps.find(panel, 14).map(e => ({site: e.id, start: e.start, run_from: e.runFrom, declared: e.declared, back: e.back, observable: e.observable, outcome: e.outcome}));
  assert.ok(want.length >= 5);
  assert.deepEqual(out.gaps, want);
});
