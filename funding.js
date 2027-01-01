/* The second decision: who gets the 100 HNT. Pure functions only, shared by
   the browser and the tests. Nothing here reads the held-out week. */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const S = node ? require('./engine.js') : root.Signal;

  // The standard scenario. A first attempt is always scored here so results
  // compare across rounds. Starting cash and the fee per GB live in S.model.
  const defaults = Object.freeze({cost: 1.25, price: 2, cut: false});
  const PICKS = 5, GRANT = S.model.budget / PICKS;          // five grants of 20 HNT
  const references = ['forecast', 'equal', 'weighted', 'capped', 'none'];

  const fmt = (v, n = 2) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
  const usd = v => '$' + fmt(Math.abs(v) < 0.005 ? 0 : v);
  const hnt = v => fmt(v, Number.isInteger(v) ? 0 : 2);
  // A real difference never prints as zero.
  const gbText = bytes => bytes > 0 && bytes < 5e6 ? 'less than 0.01' : fmt(bytes / 1e9);
  const words = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
    'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
  const word = n => words[n] ?? fmt(n, 0);
  const days = n => n + (n === 1 ? ' day' : ' days');
  function ordinal(n) {
    const end = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
    return fmt(n, 0) + end;
  }

  // ------------------------------------------------------------ ranking

  // Sites are independent in this model: no rerouting, one fixed grant size.
  // So a lineup's extra traffic is the sum of five per-site gains, and one
  // pair of runs per site is enough to score all 15,504 lineups.
  function gains(sites, set) {
    const bones = GRANT * 1e8;
    const funded = sites.map(s => S.runSite(s.bytes, bones, set.cost, set.price, set.cut));
    const none = sites.map(s => S.runSite(s.bytes, 0, set.cost, set.price, set.cut));
    return {gain: funded.map((r, i) => r.served - none[i].served), funded, none};
  }
  function indexes(sites, ids) {
    const at = ids.map(id => sites.findIndex(s => s.id === id));
    if (ids.length !== PICKS || new Set(ids).size !== PICKS || at.includes(-1))
      throw Error('Choose five different hotspots from this board');
    return at;
  }
  // Rank is 1 plus the number of strictly better lineups, on integer bytes.
  // Rounded GB or percentages are never compared.
  function rank(sites, g, ids) {
    const v = g.gain, n = v.length;
    const bytes = indexes(sites, ids).reduce((t, i) => t + v[i], 0);
    let better = 0, tied = 0, total = 0;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++)
      for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
        const t = v[a] + v[b] + v[c] + v[d] + v[e];
        total++;
        if (t > bytes) better++; else if (t === bytes) tied++;
      }
    return {rank: better + 1, tied, total, bytes, allTied: v.every(x => x === v[0])};
  }
  const byId = (x, y) => x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  // One best lineup. When several tie, the lowest site IDs are shown.
  function bestFive(sites, g) {
    return sites.map((s, i) => ({id: s.id, gain: g.gain[i]}))
      .sort((x, y) => y.gain - x.gain || byId(x, y)).slice(0, PICKS).map(s => s.id);
  }
  // Move one grant from a funded site to an unfunded one. `ties` counts the
  // swaps that add exactly as much. Of tied outgoing sites the last slot is
  // shown, of tied incoming sites the lowest ID. Null means no swap helps,
  // which under independent sites means the five are already a best set.
  function bestSwap(sites, g, ids) {
    const mine = indexes(sites, ids);
    let best = null, ties = 0;
    mine.forEach((out, slot) => sites.forEach((s, i) => {
      if (mine.includes(i)) return;
      const bytes = g.gain[i] - g.gain[out];
      if (bytes <= 0) return;
      if (!best || bytes > best.bytes) { best = {out: sites[out].id, in: s.id, bytes, slot}; ties = 1; return; }
      if (bytes !== best.bytes) return;
      ties++;
      const sameIn = s.id === best.in;
      if (s.id < best.in || (sameIn && slot > best.slot)) best = {out: sites[out].id, in: s.id, bytes, slot};
    }));
    return best && {out: best.out, in: best.in, bytes: best.bytes, ties};
  }

  // ------------------------------------------------------------ saved state

  const blank = () => ({draft: null, open: false, first: null, last: null, scenario: {...defaults},
    reference: 'equal', seen: false, swap: null, undo: null, attempts: 0});
  const validSet = s => !!s && typeof s === 'object' && typeof s.cut === 'boolean' &&
    Number.isFinite(s.cost) && s.cost >= 0.25 && s.cost <= 5 && Number.isFinite(s.price) && s.price >= 0 && s.price <= 8;
  const cleanSet = s => ({cost: s.cost, price: s.price, cut: s.cut});
  const sameSet = (a, b) => a.length === b.length && new Set([...a, ...b]).size === a.length;
  const sameSettings = (a, b) => a.cost === b.cost && a.price === b.price && a.cut === b.cut;
  // A submitted attempt: exactly five sites and the settings it was scored at.
  // Frozen, so later experiments cannot reach back and change it.
  function submission(ids, set, extra = {}) {
    if (!Array.isArray(ids) || ids.length !== PICKS || new Set(ids).size !== PICKS || !validSet(set))
      throw Error('A funding attempt needs five different hotspots');
    return Object.freeze({...extra, ids: Object.freeze([...ids]), set: Object.freeze(cleanSet(set))});
  }
  // Read one board's saved entry. Old saves hold only {chosen, locked}. Anything
  // that does not belong to this board is dropped. A valid forecast is always
  // kept, and funding is kept only beside a locked forecast.
  function restore(raw, board) {
    const known = new Set(board.sites.map(s => s.id));
    const list = (v, max = PICKS) => [...new Set((Array.isArray(v) ? v : []).filter(id => typeof id === 'string' && known.has(id)))].slice(0, max);
    const chosen = list(raw?.chosen), locked = !!raw?.locked && chosen.length === PICKS;
    const funding = blank(), f = raw?.funding;
    const mine = typeof raw?.name !== 'string' || raw.name === board.name;
    if (!locked || !mine || !f || typeof f !== 'object' || Array.isArray(f)) return {chosen, locked, funding};
    const attempt = v => {
      try {
        return list(v?.ids).length === PICKS && v.ids.length === PICKS ? submission(v.ids, v.set, {informed: !!v.informed, n: Number.isInteger(v.n) ? v.n : 1}) : null;
      } catch { return null; }
    };
    const first = attempt(f.first), last = attempt(f.last);
    if (first && last) Object.assign(funding, {first, last, seen: !!f.seen,
      attempts: Number.isInteger(f.attempts) && f.attempts > 0 ? f.attempts : 1});
    if (Array.isArray(f.draft)) funding.draft = list(f.draft);
    funding.open = !!f.open && funding.draft !== null;
    if (validSet(f.scenario) && funding.last) funding.scenario = cleanSet(f.scenario);
    if (references.includes(f.reference)) funding.reference = f.reference;
    if (funding.open && Array.isArray(f.undo?.draft) && typeof f.undo.label === 'string')
      funding.undo = {draft: list(f.undo.draft), label: f.undo.label.slice(0, 80)};
    if (funding.open && typeof f.swap === 'string') funding.swap = f.swap.slice(0, 80);
    return {chosen, locked, funding};
  }

  // The whole save, as the text kept in browser storage, turned into an object
  // the app can trust: {"0": entry, "1": entry, ..., last: 2}.
  //   Only a plain object counts. Other valid JSON (true, 7, "text", a list,
  //   null) and text that is not JSON at all are treated as no save.
  //   A board's entry is kept only if it is a plain object for a round that
  //   exists and holds a list of picks. restore() above checks the picks.
  //   `last` is kept only if it is the number of a round that exists.
  // A partly damaged save therefore keeps its good boards. Never throws.
  function readSave(text, rounds) {
    const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const out = {};
    let raw = null;
    try { raw = JSON.parse(text); } catch { return out; }
    if (!plain(raw)) return out;
    rounds.forEach((_, n) => { if (plain(raw[n]) && Array.isArray(raw[n].chosen)) out[n] = raw[n]; });
    if (Number.isInteger(raw.last) && raw.last >= 0 && raw.last < rounds.length) out.last = raw.last;
    return out;
  }

  // ------------------------------------------------------------ statements

  const standing = r => r.allTied ? 'Every lineup serves the same traffic at these settings'
    : (r.tied > 1 ? 'Tied for ' : '') + '#' + fmt(r.rank, 0) + ' of ' + fmt(r.total, 0);

  // The line between the two decisions. It reports only whether the forecast
  // five needed help in the standard no-grant run. It never names the best set.
  function transition(position, none, picks) {
    const alone = none.rows.filter(r => picks.includes(r.id) && r.closed === null).length;
    const who = alone === PICKS ? 'All five' : alone === 0 ? 'None of your five' : (alone === 1 ? 'Only one' : word(alone)) + ' of your five';
    return 'Your forecast ' + (position.tied > 1 ? 'tied for ' : 'ranked ') + ordinal(position.rank) + '. ' + who +
      ' would have stayed online without a grant in this simulation. Who should get the 100 HNT?';
  }

  // Survivors and reserve drawdown, counted from the zero-grant run itself.
  function baseline(none) {
    const alive = none.rows.filter(r => r.closed === null), n = alive.length;
    if (!n) return 'No site stayed online through day 14 without grants.';
    const drew = alive.filter(r => S.accounts(r).drew).length;
    const tail = n === 1 ? (drew ? 'It drew down its starting cash.' : 'It did not draw down its starting cash.')
      : drew === 0 ? 'None drew down their starting cash.'
      : drew === 1 ? 'One drew down its starting cash.'
      : drew === n ? (n === 2 ? 'Both' : 'All ' + word(n).toLowerCase()) + ' drew down their starting cash.'
      : word(drew) + ' drew down their starting cash.';
    return n + ' of ' + none.rows.length + ' sites stayed online through day 14 without grants. ' + tail;
  }

  // How each rule reads at the start and in the middle of a sentence.
  const grammar = {
    'Your grants': {mid: 'your grants', plural: true},
    'Your plan': {mid: 'your plan'},
    'Forecast five': {start: 'Your forecast five', mid: 'your forecast five', plural: true},
    'Equal shares': {mid: 'Equal shares'},
    'By traffic': {start: 'Funding by traffic', mid: 'funding by traffic'},
    '15 HNT cap': {start: 'The 15 HNT cap', mid: 'the 15 HNT cap'},
    'No grants': {mid: 'no grants', plural: true},
  };
  const say = name => ({start: name, mid: name, plural: false, ...grammar[name]});

  // One site across the zero-grant run and any funded runs. What the site
  // could do alone always comes from the zero-grant ledger. Each grant's
  // effect is its own sentence and quotes HNT actually paid.
  function siteStory({name, none, cost, runs}) {
    const a = S.accounts(none), out = [];
    if (a.survived) {
      out.push(name + ' stayed online for 14 days without a grant. ' + (
        a.result === 'shortfall' ? 'Traffic fees fell ' + usd(-a.operating) + ' short of costs, so it used its starting cash.'
        : a.result === 'surplus' ? 'Traffic fees covered its costs with ' + usd(a.operating) + ' to spare.'
        : 'Traffic fees matched its costs.'));
    } else {
      const shut = none.ledger[none.ledger.length - 1], asked = S.sum(none.bytes.slice(0, S.model.days));
      out.push('Without a grant ' + name + ' could not open on the morning of day ' + (none.closed + 1) + '. It held ' +
        usd(shut.ready) + ', less than the ' + usd(cost) + ' daily cost. ' +
        (none.days ? 'It ran ' + days(none.days) + ' and served ' + fmt(none.served / 1e9) + ' of ' + fmt(asked / 1e9) + ' GB.' : 'It never opened.'));
    }
    for (const {label, row} of runs) {
      const who = say(label);
      if (!row.hnt) { out.push(who.start + (who.plural ? ' give' : ' gives') + ' it no grant.'); continue; }
      const more = row.days - none.days, extra = row.served - none.served;
      let text = who.start + ' paid it ' + hnt(row.paid) + ' HNT (' + usd(S.accounts(row).grants) + '). ';
      if (more > 0 && extra > 0) text += 'It stayed online ' + more + ' more ' + (more === 1 ? 'day' : 'days') + ' and served ' + gbText(extra) + ' more GB.' +
        (row.closed === null ? '' : ' It still closed on the morning of day ' + (row.closed + 1) + '.');
      else if (more > 0) text += 'It stayed open ' + more + ' more ' + (more === 1 ? 'day' : 'days') + ', but no traffic was recorded on them.';
      else if (row.closed === null) text += 'It was online every day already, so the grant added no operating days and no traffic. It ended with ' +
        usd(row.cash) + ' instead of ' + usd(none.cash) + '.';
      else text += 'That did not change the morning it closed.';
      if (row.hnt - row.paid > 1e-9) text += ' ' + hnt(row.hnt - row.paid) + ' of its ' + hnt(row.hnt) + ' HNT stayed unpaid.';
      out.push(text);
    }
    return out;
  }

  // Words for a signed breakdown from S.decompose(a, b). The net advantage
  // leads. Gains and sacrifices are reported from the winner's side.
  function verdict(d, names, runs) {
    const A = say(names.a), B = say(names.b);
    const online = 'Online on day 14: ' + runs.a.live + ' under ' + A.mid + ', ' + runs.b.live + ' under ' + B.mid + '.';
    const many = (n, one, lots) => n === 1 ? one : lots.replace('#', n);
    if (d.identical) return {headline: 'Traffic is unchanged. Every site serves the same amount under both.', detail: '', online, gainLabel: '', lossLabel: ''};
    if (d.offsetting) return {
      headline: A.start + ' and ' + B.mid + ' serve the same total traffic. The ' + gbText(d.gains.bytes) + ' GB ' + A.mid +
        (A.plural ? ' add ' : ' adds ') + many(d.gains.count, 'at one site', 'across # sites') + ' is cancelled by ' + gbText(d.losses.bytes) +
        ' GB lost ' + (d.losses.count === 1 ? (d.gains.count === 1 ? 'at another' : 'at one site') : 'across ' + d.losses.count + ' sites') + '.',
      detail: '', online, gainLabel: 'Where ' + A.mid + (A.plural ? ' serve' : ' serves') + ' more', lossLabel: 'Where ' + B.mid + (B.plural ? ' serve' : ' serves') + ' more'};
    const [W, L] = d.winner === 'a' ? [A, B] : [B, A];
    const pp = Math.abs(runs.a.share - runs.b.share);
    const points = pp > 0 && pp < 0.005 ? 'less than 0.01 percentage points' : '+' + fmt(pp) + ' percentage points';
    return {
      headline: W.start + (W.plural ? ' serve ' : ' serves ') + gbText(d.net) + ' GB more than ' + L.mid + ' (' + points + ').',
      detail: d.losses.count
        ? (W.plural ? 'They gain ' : 'It gains ') + gbText(d.gains.bytes) + ' GB ' + many(d.gains.count, 'at one site', 'across # sites') +
          (W.plural ? ' and give up ' : ' and gives up ') + gbText(d.losses.bytes) + ' GB ' + many(d.losses.count, 'at one site', 'across #') + '.'
        : 'All of it comes from ' + many(d.gains.count, 'one site', '# sites') + (d.gains.count === 1 ? '.' : ', and no site serves less.'),
      online, gainLabel: d.gains.count > 1 ? 'Biggest gain' : 'Only gain',
      lossLabel: d.losses.count > 1 ? 'Largest sacrifice' : d.losses.count ? 'Only sacrifice' : ''};
  }

  function swapText(swap, sites) {
    const name = id => sites.find(s => s.id === id).name;
    return (swap.ties > 1 ? 'One of the best swaps' : 'Best single swap') + ': ' + name(swap.out) + ' → ' + name(swap.in) +
      ' adds ' + gbText(swap.bytes) + ' GB.';
  }

  const api = {defaults, references, PICKS, GRANT, gains, rank, bestFive, bestSwap, blank, restore, readSave, submission, sameSet,
    sameSettings, validSet, standing, transition, baseline, siteStory, verdict, swapText, ordinal, word, gbText, say};
  if (node) module.exports = api;
  else root.SignalFunding = api;
})(globalThis);
