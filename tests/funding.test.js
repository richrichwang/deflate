const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const F = require('../dist/funding.js');
const data = require('../dist/rounds.json');

const D = F.defaults;
const board = n => data.rounds.find(r => r.name === n).sites;
const ids = (sites, names) => names.map(n => sites.find(s => s.name === n).id);
const run = (sites, rule, set = D, picks) => S.simulate(sites, rule, set.cost, set.price, set.cut, picks);
const row = (r, sites, name) => r.rows[sites.findIndex(s => s.name === name)];
const two = v => v.toFixed(2);
// A made-up board with one site of interest and 19 quiet neighbours.
const toy = bytes => Array.from({length: 20}, (_, i) => ({id: 'T-' + String(i + 1).padStart(2, '0'),
  name: 'Site' + (i + 1), bytes: i ? Array(21).fill(0) : bytes, bones: Array(14).fill(0)}));
const gb = n => Math.round(n * 1e9);

// ---------------------------------------------------------------- Fix A

test('A · Aspen survives on reserves, and the page says so', () => {
  const sites = board('Heavy hitters');
  const none = run(sites, 'none'), a = S.accounts(row(none, sites, 'Aspen'));
  assert.equal(a.survived, true);
  assert.equal(two(a.fees), '14.16');
  assert.equal(two(a.expenses), '17.50');
  assert.equal(two(a.operating), '-3.34');
  assert.equal(two(a.end), '1.66');
  assert.equal(a.start, 5);
  assert.equal(a.result, 'shortfall');
  assert.equal(a.drew, true);
  // Cash is conserved: start + grants + fees - costs = end.
  assert.ok(Math.abs(a.start + a.grants + a.operating - a.end) < 1e-9);

  const equal = run(sites, 'equal');
  const story = F.siteStory({name: 'Aspen', none: row(none, sites, 'Aspen'), cost: D.cost,
    runs: [{label: 'Equal shares', row: row(equal, sites, 'Aspen')}]});
  assert.equal(story[0], 'Aspen stayed online for 14 days without a grant. Traffic fees fell $3.34 short of costs, so it used its starting cash.');
  // The grant effect is a separate sentence built from the funded run.
  assert.match(story[1], /^Equal shares paid it 5 HNT \(\$10\.00\)\./);
  assert.match(story[1], /added no operating days and no traffic/);
  assert.doesNotMatch(story.join(' '), /covers its own costs/);
});

test('A · the no-grant summary counts survivors and reserve drawdowns from the run', () => {
  const sites = board('Heavy hitters'), none = run(sites, 'none');
  assert.equal(F.baseline(none), '15 of 20 sites stayed online through day 14 without grants. Six drew down their starting cash.');
  const open = board('Open field');
  assert.equal(F.baseline(run(open, 'none')),
    '1 of 20 sites stayed online through day 14 without grants. It did not draw down its starting cash.');
  // Raise the cost so nothing can open at all.
  assert.equal(F.baseline(run(sites, 'none', {...D, cost: 5.25})),
    'No site stayed online through day 14 without grants.');
});

test('A · surplus, break-even, early closure and zero-traffic days are told apart', () => {
  const even = toy(Array(21).fill(gb(12.5)));         // $1.25 of fees a day
  const rich = toy(Array(21).fill(gb(20)));           // $2.00 of fees a day
  const idle = toy([...Array(3).fill(gb(30)), ...Array(18).fill(0)]);  // traffic stops, cash lasts
  const dry = toy(Array(21).fill(gb(2)));             // $0.20 a day, closes on day 5
  const acc = sites => S.accounts(run(sites, 'none').rows[0]);

  assert.equal(acc(even).result, 'even');
  assert.equal(acc(even).drew, false);
  assert.equal(acc(rich).result, 'surplus');
  assert.equal(two(acc(rich).operating), '10.50');

  // Open on days with no traffic: an operating day that earns nothing.
  const quiet = run(idle, 'none').rows[0];
  assert.equal(quiet.days, 11);
  assert.equal(quiet.ledger.filter(l => l.open && l.gb === 0).length, 8);
  assert.equal(acc(idle).result, 'shortfall');

  const closed = run(dry, 'none').rows[0];
  assert.equal(closed.closed, 4);
  assert.equal(acc(dry).survived, false);
  const story = F.siteStory({name: 'Site1', none: closed, cost: D.cost, runs: []});
  assert.equal(story[0], 'Without a grant Site1 could not open on the morning of day 5. It held $0.80, less than the $1.25 daily cost. It ran 4 days and served 8.00 of 28.00 GB.');

  // A grant that buys only empty days adds operating days and no traffic.
  const paid = run(idle, 'equal').rows[0], base = run(idle, 'none').rows[0];
  assert.ok(paid.days > base.days);
  assert.equal(paid.served, base.served);
  const told = F.siteStory({name: 'Site1', none: base, cost: D.cost, runs: [{label: 'Equal shares', row: paid}]});
  assert.match(told[1], /no traffic was recorded on them/);
});

test('A · two funded rules keep a site open that no grants would not', () => {
  const sites = board('Heavy hitters');
  const picks = ids(sites, ['Jade', 'Terra', 'Lake', 'Mars', 'Neon']);
  const mine = run(sites, 'draft', D, picks), capped = run(sites, 'capped'), none = run(sites, 'none');
  const fern = n => row(n, sites, 'Fern');
  assert.equal(fern(none).closed, 12);
  assert.equal(fern(capped).closed, null);
  const story = F.siteStory({name: 'Fern', none: fern(none), cost: D.cost,
    runs: [{label: 'Your grants', row: fern(mine)}, {label: '15 HNT cap', row: fern(capped)}]}).join(' ');
  // What Fern could do alone comes from the zero-grant run, never from a funded one.
  assert.match(story, /^Without a grant Fern could not open on the morning of day 13\./);
  assert.match(story, /Your grants give it no grant\./);
  assert.match(story, /15 HNT cap paid it .* It stayed online 2 more days and served 19\.36 more GB\./);
  assert.doesNotMatch(story, /covers its own costs|stayed online for 14 days without a grant/);
});

test('A · idle HNT is counted two ways, from HNT actually paid', () => {
  const idle = toy([...Array(3).fill(gb(30)), ...Array(18).fill(0)]);
  const c = S.compare(idle, 'equal', D.cost, D.price, D.cut);
  // Site1 gains empty operating days, so its grant is not idle by days but is idle by traffic.
  assert.ok(c.rows[0].extraDays > 0);
  assert.equal(c.rows[0].extraGb, 0);
  assert.ok(c.idleGb > c.idle);
  assert.ok(Math.abs(c.idleGb - c.funded.paid) < 1e-9);

  const open = board('Open field'), picks = S.pick(open, 'volume');
  const mine = S.compare(open, 'draft', D.cost, D.price, D.cut, picks);
  assert.equal(two(mine.idle), '20.00');
  assert.equal(mine.funded.scheduled, 100);
});

// ---------------------------------------------------------------- Fix B

test('B · Middle mile: the explanation is oriented to the winner', () => {
  const sites = board('Middle mile'), picks = S.pick(sites, 'volume');
  const mine = run(sites, 'draft', D, picks), equal = run(sites, 'equal');
  assert.equal(two(mine.share), '49.00');
  assert.equal(two(equal.share), '81.77');

  const d = S.decompose(mine, equal);
  assert.equal(d.winner, 'b');
  assert.equal(two(d.gains.bytes / 1e9), '176.95');
  assert.equal(d.gains.count, 15);
  assert.equal(two(d.losses.bytes / 1e9), '38.23');
  assert.equal(d.losses.count, 3);
  assert.equal(two(d.net / 1e9), '138.72');
  assert.equal(d.net, d.gains.bytes - d.losses.bytes);
  assert.equal(d.gains.sites[0].name, 'River');
  assert.equal(two(d.gains.sites[0].bytes / 1e9), '18.33');
  assert.equal(d.losses.sites[0].name, 'Birch');
  assert.equal(two(d.losses.sites[0].bytes / 1e9), '22.49');
  // The old helper picked Birch, a site the winner lost traffic on.
  assert.equal(S.pivot(mine, equal).name, 'Birch');

  const v = F.verdict(d, {a: 'Your grants', b: 'Equal shares'}, {a: mine, b: equal});
  assert.equal(v.headline, 'Equal shares serves 138.72 GB more than your grants (+32.77 percentage points).');
  assert.equal(v.detail, 'It gains 176.95 GB across 15 sites and gives up 38.23 GB across 3.');
  assert.equal(v.gainLabel, 'Biggest gain');
  assert.equal(v.lossLabel, 'Largest sacrifice');
  // Sites online is a separate fact: equal funding serves far more traffic here
  // even though fewer of its sites are still open on the last day.
  assert.equal(v.online, 'Online on day 14: 5 under your grants, 3 under Equal shares.');
});

test('B · input order and row order do not change the answer', () => {
  const sites = board('Middle mile'), picks = S.pick(sites, 'volume');
  const mine = run(sites, 'draft', D, picks), equal = run(sites, 'equal');
  const d = S.decompose(mine, equal), r = S.decompose(equal, mine);
  assert.equal(r.winner, 'a');
  for (const k of ['net']) assert.equal(r[k], d[k]);
  assert.deepEqual(r.gains, d.gains);
  assert.deepEqual(r.losses, d.losses);

  const shuffled = {...equal, rows: equal.rows.slice().reverse()};
  const mixed = {...mine, rows: [...mine.rows.slice(7), ...mine.rows.slice(0, 7)]};
  const p = S.decompose(mixed, shuffled);
  assert.equal(p.winner, 'b');
  assert.deepEqual(p.gains, d.gains);
  assert.deepEqual(p.losses, d.losses);
  assert.throws(() => S.decompose(mine, {...equal, rows: equal.rows.slice(1)}), /same sites/);
});

test('B · one-sided, offsetting, identical and tiny differences each get their own words', () => {
  const sites = board('Heavy hitters');
  const picks = ids(sites, ['Jade', 'Terra', 'Lake', 'Mars', 'Neon']);
  const mine = run(sites, 'draft', D, picks), none = run(sites, 'none');
  const one = S.decompose(mine, none);
  assert.equal(one.winner, 'a');
  assert.equal(one.losses.count, 0);
  const v = F.verdict(one, {a: 'Your grants', b: 'No grants'}, {a: mine, b: none});
  assert.equal(v.headline, 'Your grants serve 97.88 GB more than no grants (+2.54 percentage points).');
  assert.equal(v.detail, 'All of it comes from one site.');
  assert.equal(v.gainLabel, 'Only gain');

  const same = S.decompose(mine, mine);
  assert.equal(same.winner, null);
  assert.equal(same.identical, true);
  assert.equal(F.verdict(same, {a: 'Your grants', b: 'Forecast five'}, {a: mine, b: mine}).headline,
    'Traffic is unchanged. Every site serves the same amount under both.');

  // Synthetic runs: site 1 gains exactly what site 2 loses.
  const fake = (x, y) => ({live: 2, share: 50, rows: [{id: 's1', name: 'One', served: x}, {id: 's2', name: 'Two', served: y}]});
  const tie = S.decompose(fake(gb(3), gb(1)), fake(gb(1), gb(3)));
  assert.equal(tie.winner, null);
  assert.equal(tie.offsetting, true);
  assert.equal(tie.gains.sites[0].name, 'One');
  assert.equal(tie.losses.sites[0].name, 'Two');
  assert.equal(F.verdict(tie, {a: 'Your grants', b: 'Equal shares'}, {a: fake(0, 0), b: fake(0, 0)}).headline,
    'Your grants and Equal shares serve the same total traffic. The 2.00 GB your grants add at one site is cancelled by 2.00 GB lost at another.');

  const tiny = S.decompose(fake(gb(1) + 1000, gb(1)), fake(gb(1), gb(1)));
  assert.equal(tiny.winner, 'a');
  assert.match(F.verdict(tiny, {a: 'Your grants', b: 'Equal shares'}, {a: {share: 50.0000001, live: 2}, b: {share: 50, live: 2}}).headline,
    /less than 0\.01 GB more .*less than 0\.01 percentage points/);

  // Equal gaps are ordered by site ID, never by where a row sits.
  const even = S.decompose({rows: [{id: 'b', name: 'B', served: 5}, {id: 'a', name: 'A', served: 5}]},
    {rows: [{id: 'a', name: 'A', served: 0}, {id: 'b', name: 'B', served: 0}]});
  assert.deepEqual(even.gains.sites.map(s => s.id), ['a', 'b']);
});

// ---------------------------------------------------------------- Funding rank

const forecast = sites => S.pick(sites, 'volume');

test('Heavy hitters: three lineups, one forecast that never moves', () => {
  const sites = board('Heavy hitters'), lead = forecast(sites);
  assert.deepEqual(lead.map(id => sites.find(s => s.id === id).name), ['Jade', 'Terra', 'Lake', 'Mars', 'Aster']);
  const neon = ids(sites, ['Jade', 'Terra', 'Lake', 'Mars', 'Neon']);
  const best = ids(sites, ['Fern', 'Grove', 'Neon', 'Kestrel', 'Sage']);
  const g = F.gains(sites, D);
  const expect = [
    [lead, '0.00', '92.24', 15, 12502, 3003, 0],
    [neon, '97.88', '94.78', 16, 4312, null, 10],
    [best, '298.55', '100.00', 20, 1, 1, 30],
  ];
  for (const [picks, extra, share, live, rank, tied, days] of expect) {
    const c = S.compare(sites, 'draft', D.cost, D.price, D.cut, picks), r = F.rank(sites, g, picks);
    assert.equal(two(c.extraGb), extra);
    assert.equal(two(c.funded.share), share);
    assert.equal(c.funded.live, live);
    assert.equal(c.extraDays, days);
    assert.equal(r.rank, rank);
    assert.equal(r.total, 15504);
    if (tied) assert.equal(r.tied, tied);
    // Summing five per-site gains is the same number the full replay gives.
    assert.equal(r.bytes, c.funded.servedBytes - c.base.servedBytes);
    // The recorded forecast is untouched by any of this.
    assert.equal(two(S.score(sites, lead).share), '44.53');
    assert.equal(S.standing(sites, lead).rank, 19);
  }
  assert.equal(F.standing(F.rank(sites, g, lead)), 'Tied for #12,502 of 15,504');
  assert.equal(F.standing(F.rank(sites, g, neon)), 'Tied for #4,312 of 15,504');
  assert.equal(F.standing(F.rank(sites, g, best)), '#1 of 15,504');
  assert.equal(S.compare(sites, 'draft', D.cost, D.price, D.cut, neon).extraLive, 1);

  const none = run(sites, 'none'), mine = run(sites, 'draft', D, neon);
  assert.equal(row(none, sites, 'Neon').days, 4);
  assert.equal(row(mine, sites, 'Neon').days, 14);
  assert.equal(row(none, sites, 'Aster').days, 14);
  assert.equal(row(run(sites, 'draft', D, lead), sites, 'Aster').days, 14);
});

test('Aster to Neon against equal shares', () => {
  const sites = board('Heavy hitters');
  const neon = ids(sites, ['Jade', 'Terra', 'Lake', 'Mars', 'Neon']);
  const mine = run(sites, 'draft', D, neon), equal = run(sites, 'equal');
  const d = S.decompose(mine, equal);
  assert.equal(d.winner, 'b');
  assert.equal(two(d.net / 1e9), '107.33');
  assert.equal(two(equal.share - mine.share), '2.79');
  assert.equal(d.gains.sites[0].name, 'Grove');
  assert.equal(two(d.gains.sites[0].bytes / 1e9), '94.22');
  assert.equal(d.losses.sites[0].name, 'Neon');
  assert.equal(two(d.losses.sites[0].bytes / 1e9), '93.33');
});

test('per-site gains match full replays on every board and at several settings', () => {
  for (const {sites} of data.rounds) {
    for (const set of [D, {cost: 1.25, price: 1, cut: false}, {cost: 2.5, price: 4, cut: true}, {cost: 0.25, price: 8, cut: false}]) {
      const g = F.gains(sites, set), none = run(sites, 'none', set);
      for (const picks of [forecast(sites), S.pick(sites, 'growth'), sites.slice(15).map(s => s.id)]) {
        const full = run(sites, 'draft', set, picks);
        assert.equal(F.rank(sites, g, picks).bytes, full.servedBytes - none.servedBytes);
      }
      assert.ok(g.gain.every(v => Number.isSafeInteger(v) && v >= 0));
    }
  }
});

test('funding rank counts strictly better lineups, by brute force on one board', () => {
  const sites = board('Underdogs'), g = F.gains(sites, D), picks = forecast(sites);
  const mine = picks.reduce((n, id) => n + g.gain[sites.findIndex(s => s.id === id)], 0);
  let better = 0, tied = 0, total = 0;
  const n = sites.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
    for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
      const v = g.gain[a] + g.gain[b] + g.gain[c] + g.gain[d] + g.gain[e];
      total++; if (v > mine) better++; else if (v === mine) tied++;
    }
  const r = F.rank(sites, g, picks);
  assert.deepEqual([r.rank, r.tied, r.total], [better + 1, tied, total]);
  assert.equal(total, 15504);
  assert.throws(() => F.rank(sites, g, picks.slice(1)), /five/);
  assert.throws(() => F.rank(sites, g, [...picks.slice(1), 'nope']), /five/);
});

test('at a price of zero every lineup ties and nothing is called first', () => {
  const sites = board('Heavy hitters'), g = F.gains(sites, {...D, price: 0});
  const r = F.rank(sites, g, forecast(sites));
  assert.equal(r.allTied, true);
  assert.equal(r.tied, 15504);
  assert.equal(F.standing(r), 'Every lineup serves the same traffic at these settings');
  assert.equal(F.bestSwap(sites, g, forecast(sites)), null);
});

test('best swap and best five, with ties named as ties', () => {
  const sites = board('Heavy hitters'), g = F.gains(sites, D), lead = forecast(sites);
  const swap = F.bestSwap(sites, g, lead);
  const name = id => sites.find(s => s.id === id).name;
  assert.equal(name(swap.in), 'Neon');
  assert.equal(name(swap.out), 'Aster');       // last slot shown; the other four tie with it
  assert.equal(swap.ties, 5);
  assert.equal(two(swap.bytes / 1e9), '97.88');
  assert.equal(F.swapText(swap, sites), 'One of the best swaps: Aster → Neon adds 97.88 GB.');

  const top = F.bestFive(sites, g);
  assert.deepEqual(top.map(name).sort(), ['Fern', 'Grove', 'Kestrel', 'Neon', 'Sage']);
  assert.equal(F.rank(sites, g, top).rank, 1);
  assert.equal(F.bestSwap(sites, g, top), null);
  // Lineup order is the player's; the answer does not depend on it.
  assert.equal(F.rank(sites, g, lead.slice().reverse()).rank, 12502);
});

test('Open field policy table still holds and the forecast stays put', () => {
  const sites = board('Open field'), picks = forecast(sites);
  const at = (rule, price) => two(run(sites, rule, {...D, price}, picks).share);
  assert.deepEqual(['draft', 'equal', 'weighted', 'capped', 'none'].map(r => at(r, 2)), ['82.26', '97.91', '90.98', '92.56', '53.13']);
  assert.equal(at('capped', 1), '89.13');
  assert.ok(['draft', 'equal', 'weighted'].every(r => at(r, 1) < at('capped', 1)));
  assert.equal(two(S.score(sites, picks).share), '76.51');
  assert.equal(S.standing(sites, picks).rank, 2);
});

// ---------------------------------------------------------------- Statements

test('transition line after the reveal', () => {
  const hh = board('Heavy hitters'), lead = forecast(hh);
  const said = (sites, picks) => F.transition(S.standing(sites, picks), run(sites, 'none'), picks);
  assert.equal(said(hh, lead), 'Your forecast ranked 19th. All five would have stayed online without a grant in this simulation. Who should get the 100 HNT?');
  const open = board('Open field');
  assert.equal(said(open, forecast(open)), 'Your forecast ranked 2nd. Only one of your five would have stayed online without a grant in this simulation. Who should get the 100 HNT?');
  const mm = board('Middle mile');
  assert.match(said(mm, forecast(mm)), /^Your forecast ranked 803rd\. (None|Only one|Two|Three|Four) of your five would/);
  assert.equal(F.ordinal(1), '1st'); assert.equal(F.ordinal(11), '11th'); assert.equal(F.ordinal(12502), '12,502nd');
  assert.equal(F.ordinal(113), '113th'); assert.equal(F.ordinal(23), '23rd');
});

// ---------------------------------------------------------------- Saved state

test('old saves migrate and bad funding data is dropped without losing the forecast', () => {
  const b = data.rounds[2], sites = b.sites, lead = forecast(sites);
  const neon = ids(sites, ['Jade', 'Terra', 'Lake', 'Mars', 'Neon']);
  const old = F.restore({chosen: lead, locked: true}, b);
  assert.deepEqual(old.chosen, lead);
  assert.equal(old.locked, true);
  assert.deepEqual(old.funding, F.blank());

  const sub = {ids: neon, set: {...D}};
  const good = F.restore({chosen: lead, locked: true, funding: {draft: neon.slice(0, 3), open: true, first: sub, last: sub,
    scenario: {cost: 2, price: 1, cut: true}, reference: 'weighted'}}, b);
  assert.deepEqual(good.funding.draft, neon.slice(0, 3));
  assert.equal(good.funding.open, true);
  assert.deepEqual(good.funding.last.ids, neon);
  assert.deepEqual(good.funding.scenario, {cost: 2, price: 1, cut: true});
  assert.equal(good.funding.reference, 'weighted');

  // IDs from another board, a duplicate, four picks, wild settings.
  const other = data.rounds[0].sites.slice(0, 5).map(s => s.id);
  for (const bad of [
    {first: {ids: other, set: D}, last: {ids: other, set: D}},
    {first: {ids: [...neon.slice(0, 4), neon[0]], set: D}, last: sub},
    {first: sub, last: {ids: neon.slice(0, 4), set: D}},
    {first: sub, last: {ids: neon, set: {cost: -1, price: 99, cut: 'yes'}}},
    {first: 'x', last: 7, draft: 'nope', scenario: null},
    null, 'junk', [],
  ]) {
    const r = F.restore({chosen: lead, locked: true, funding: bad}, b);
    assert.deepEqual(r.chosen, lead);
    assert.equal(r.locked, true);
    assert.equal(r.funding.first, null);
    assert.equal(r.funding.last, null);
    assert.deepEqual(r.funding.scenario, D);
  }
  const messy = F.restore({chosen: lead, locked: true, funding: {draft: [neon[0], neon[0], other[0], neon[1], 5, ...neon]}}, b);
  assert.deepEqual(messy.funding.draft, [neon[0], neon[1], neon[2], neon[3], neon[4]]);

  // Funding never survives without a locked forecast, and a saved board name must match.
  assert.deepEqual(F.restore({chosen: lead.slice(0, 4), locked: true, funding: {first: sub, last: sub}}, b).funding, F.blank());
  assert.equal(F.restore({chosen: lead.slice(0, 4), locked: true}, b).locked, false);
  assert.equal(F.restore({chosen: lead, locked: true, name: 'Another board', funding: {first: sub, last: sub}}, b).funding.last, null);
  assert.deepEqual(F.restore(undefined, b), {chosen: [], locked: false, funding: F.blank()});
  assert.deepEqual(F.restore({chosen: 'x', locked: 1}, b).chosen, []);
});

test('a first attempt is frozen and later settings never reach it', () => {
  const sub = F.submission(['a', 'b', 'c', 'd', 'e'], {cost: 1.25, price: 2, cut: false});
  assert.ok(Object.isFrozen(sub) && Object.isFrozen(sub.ids) && Object.isFrozen(sub.set));
  assert.throws(() => { 'use strict'; sub.ids.push('f'); });
  assert.throws(() => F.submission(['a', 'b', 'c', 'd'], D), /five/);
  assert.throws(() => F.submission(['a', 'b', 'c', 'd', 'a'], D), /five/);
  assert.equal(F.sameSet(['a', 'b', 'c', 'd', 'e'], ['e', 'd', 'c', 'b', 'a']), true);
  assert.equal(F.sameSet(['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'f']), false);
});

test('funding reads only the 14 visible days', () => {
  const b = data.rounds[2], picks = forecast(b.sites);
  const scrambled = b.sites.map(s => ({...s, bytes: [...s.bytes.slice(0, 14), ...s.bytes.slice(14).map((v, i) => v * 7 + i)]}));
  for (const set of [D, {cost: 2, price: 3, cut: true}]) {
    assert.deepEqual(F.gains(scrambled, set).gain, F.gains(b.sites, set).gain);
    assert.deepEqual(F.rank(scrambled, F.gains(scrambled, set), picks), F.rank(b.sites, F.gains(b.sites, set), picks));
    assert.deepEqual(run(scrambled, 'equal', set).rows.map(r => r.served), run(b.sites, 'equal', set).rows.map(r => r.served));
  }
});
