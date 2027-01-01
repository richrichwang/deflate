/* "What happens after day 14?" An optional replay, separate from the game.

   The game scores a funding plan on days 1 to 14. This screen keeps the clock
   running to day 21 with no more grants, using totals that were worked out
   ahead of time by the week-three generator and stored in weekthree.json.
   (tests/weekthree.test.js names the generator and checks the file against it.)

   This file is plain functions only: numbers and a small state go in, text
   and markup come out. It has no way to reach the page, browser storage or
   the round file, so Node can test every sentence (tests/after.test.js). The
   browser part is afterview.js.

   Three kinds of fact are kept apart everywhere on the screen:
     reported    daily traffic, from Helium Mobile records
     simulated   every opening, closure and dollar, under the model below
     hindsight   two of the three plans (fewest and most) and the one-HNT
                 move were picked after seeing week three. The original plan
                 was not: it is worked out from days 1 to 14 only.

   THE SPOILER RULE. The Challenge asks the player to forecast week three.
   So nothing here may show a real hotspot's name or its week-three traffic
   to a player who has not revealed that board yet.
     Part 1 adds up all six boards and names nothing. Anyone may see it.
     Part 2 is a practice board for everyone. Its numbers are made up.
     The named example (two real hotspots on one board) needs a permission
     that the Challenge hands over when this page opens. See allowed(). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;

  const FIRST = 14, LAST = 21;                       // the slider runs from the last funded day to the last day
  const KEYS = ['fewest', 'original', 'most'];
  const NAMES = {fewest: 'Fewest left on day 21', original: 'Original plan', most: 'Most left on day 21'};
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const fmt = (v, n = 2) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
  const gb = bytes => fmt(bytes / 1e9);
  const usd = v => '$' + fmt(v);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  // "Sep 20" for day 14, and "Sep 21–27" for days 15 to 21, read from the file's own dates.
  const date = (d, day) => { const [, m, n] = d.dates[day - 1].split('-').map(Number); return MONTHS[m - 1] + ' ' + n; };
  const dates = (d, from, to) => date(d, from) + '–' + (date(d, from).slice(0, 3) === date(d, to).slice(0, 3) ? date(d, to).slice(4) : date(d, to));
  const year = d => d.dates[0].slice(0, 4);

  // ------------------------------------------------------------ the file

  // Is this the file the screen was written for? Checked once, when it loads.
  function valid(d) {
    const list = (v, n, ok) => Array.isArray(v) && v.length === n && v.every(ok);
    const num = v => typeof v === 'number' && Number.isFinite(v), yes = v => typeof v === 'boolean';
    try {
      const m = d.model, mv = d.move, pr = d.practice, a = d.plans[0];
      const word = v => typeof v === 'string' && v.trim() !== '';
      const site = s => word(s.name) && num(s.before) && num(s.after) && list(s.openDays, 2, num) && list(s.cash14, 2, num);
      // One move, real or practice: the two sites and the board totals around them.
      const move = v => word(v.board) && [v.sites, v.scheduled, v.paid, v.firstBytes].every(num) &&
        list(v.lateBytes, 2, num) && list(v.online, 2, o => list(o, LAST, num)) && site(v.from) && site(v.to) &&
        list(v.to.lateBytes, LAST - FIRST, num) && list(v.to.open, 2, o => list(o, LAST - FIRST, yes)) && list(v.to.cashDay16, 2, num) &&
        // The sentences say the receiving site first fails to open on day 16.
        v.to.openDays[0] === FIRST + 1 && v.to.openDays[1] > v.to.openDays[0];
      return list(d.dates, LAST, v => /^\d{4}-\d\d-\d\d$/.test(v)) && [m.reserve, m.cost, m.fee, m.price, m.budget].every(num) &&
        m.installments === FIRST && m.days === LAST && num(d.sites) && num(d.boards) && typeof d.tieBreak === 'string' &&
        list(d.plans, 3, (p, i) => p.key === KEYS[i] && list(p.daily, LAST, num) && [p.scheduled, p.paid, p.firstBytes, p.lateBytes].every(num) &&
          // The premise of the screen: nothing differs through day 14.
          p.daily.slice(0, FIRST).every((v, k) => v === a.daily[k]) && p.scheduled === a.scheduled && p.paid === a.paid && p.firstBytes === a.firstBytes) &&
        move(mv) && [mv.qualifying, mv.qualifyingAllBoards].every(num) &&
        // The practice board must say that it is made up, and must not borrow
        // a name from the named example.
        move(pr) && word(pr.label) && pr.board !== mv.board &&
        [pr.from.name, pr.to.name].every(n => n !== mv.from.name && n !== mv.to.name);
    } catch { return false; }
  }

  // ------------------------------------------------------------ the steps

  // stage 0  a notice, and nothing from week three
  // stage 1  part 1 (six boards added together) and part 2 (the practice board)
  // stage 2  the named example in place of the practice board. Needs permission.

  // A visit always starts here. `permit` is what the Challenge hands over:
  // {version: the dataset name, revealed: [names of the boards this player has
  // revealed]}. It is copied and frozen, and anything of another shape counts
  // as no permission. Nothing later can add to it: step() never changes it.
  function start(permit) {
    const ok = !!permit && typeof permit === 'object' && typeof permit.version === 'string' && Array.isArray(permit.revealed);
    return {stage: 0, day: FIRST, moved: false,
      permit: ok ? Object.freeze({version: permit.version, revealed: Object.freeze(permit.revealed.filter(n => typeof n === 'string'))}) : null};
  }
  // May this visit see the named example? Only if the Challenge said, for this
  // same dataset, that the example's own board has been revealed.
  function allowed(d, state) {
    const p = state && state.permit;
    return !!p && !!d && !!d.move && typeof d.move.board === 'string' && typeof p.version === 'string' && p.version === d.version &&
      Array.isArray(p.revealed) && p.revealed.includes(d.move.board);
  }
  // Is the named example the thing on screen? Asked again at every draw, so a
  // state that says "stage 2" without permission still gets the practice board.
  const named = (d, state) => state.stage === 2 && allowed(d, state);

  // The only way the state changes. Returns the same object when nothing does.
  // `d` is the numbers file. It is needed to open the named example, because
  // the permission is checked right here, against the board named in the file.
  function step(state, action, d) {
    if (!action || typeof action !== 'object') return state;
    if (action.type === 'show') return state.stage === 0 ? {...state, stage: 1} : state;
    // The guard. No permission, no file, or the wrong step: nothing happens.
    if (action.type === 'example') return state.stage === 1 && allowed(d, state) ? {...state, stage: 2, moved: false} : state;
    if (action.type === 'day' && state.stage > 0) {
      const v = typeof action.value === 'string' && action.value.trim() ? Number(action.value) : action.value;
      if (typeof v !== 'number' || !Number.isFinite(v)) return state;
      const day = Math.min(LAST, Math.max(FIRST, Math.round(v)));
      return day === state.day ? state : {...state, day};
    }
    // The switch belongs to whichever board part 2 is showing.
    if (action.type === 'move' && state.stage > 0) return !!action.value === state.moved ? state : {...state, moved: !!action.value};
    return state;
  }
  // Is this button the one that is switched on?
  const pressed = (state, kind, value) => kind === 'day' ? state.day === Number(value) : kind === 'move' ? state.moved === (value === '1') : false;

  // ------------------------------------------------------------ reported, simulated, hindsight

  // The same three statements in every state of the screen.
  function key(d) {
    const m = d.model;
    return '<dl class="afterkey">' +
      '<div><dt><span class="tag rec">Reported</span></dt><dd>Daily traffic for each hotspot is reported Helium Mobile usage, ' + dates(d, 1, LAST) + ', ' + year(d) + '. Nothing else here was recorded.</dd></div>' +
      '<div><dt><span class="tag sim">Simulated</span></dt><dd>Every opening, closure and dollar is simulated. Each site starts with ' + usd(m.reserve) + ', pays ' + usd(m.cost) +
      ' a day and earns ' + usd(m.fee) + ' per GB. HNT is worth ' + usd(m.price) + '. Each board schedules ' + m.budget + ' HNT in ' + m.installments +
      ' daily installments. A closed site stays closed.</dd></div>' +
      '<div><dt><span class="tag afterhind">Hindsight</span></dt><dd>Only the fewest and most plans used week three to choose their grants. No one could have picked them in advance. ' +
      'The original plan did not use week three. The six boards were also picked with hindsight.</dd></div></dl>';
  }
  // The short form of the same three statements, beside the chart.
  const tags = '<div class="tags"><span class="tag rec">Traffic: reported</span><span class="tag sim">Closures: simulated</span><span class="tag afterhind">Fewest and most: picked with hindsight</span></div>';

  function head(d, line, back) {
    return '<section class="masthead"><div class="context"><div class="kicker">Optional replay <span>·</span> Simulation <span>·</span> ' + dates(d, 1, LAST) + ', ' + year(d) + '</div>' +
      '<h1 id="afterhead" tabindex="-1">What happens after day ' + FIRST + '?</h1><p>' + line + '</p></div>' +
      (back ? '<a class="quiet" href="#draft">Back to the Challenge</a>' : '') + '</section>';
  }

  // ------------------------------------------------------------ stage 0: the notice

  function notice(d) {
    return head(d, 'The Challenge scores a funding plan on days 1 to ' + FIRST + ' and stops there. This replay keeps going for ' + (LAST - FIRST) + ' more days, with no grants.') +
      '<section class="panel pad afternotice"><h2>Before you look</h2><ul class="afterlist">' +
      '<li>This replay uses records from <b>' + dates(d, FIRST + 1, LAST) + '</b>. That is the week the Challenge asks you to forecast.</li>' +
      '<li><b>Part 1</b> adds up all six boards. It names no board and no hotspot.</li>' +
      '<li><b>Part 2</b> moves one HNT on a practice board. The practice board is made up, not Helium data.</li>' +
      '<li>A real example from one Challenge board opens only after you have revealed week three on that board.</li>' +
      '<li>Nothing here is saved. It cannot change your picks, your grants or your scores.</li></ul>' +
      key(d) +
      '<div class="afteracts"><button class="primary" data-after="show">Show the replay</button><a class="quiet" href="#draft">Back to the Challenge</a></div></section>';
  }

  // ------------------------------------------------------------ stage 1: three plans, pooled

  const dayLabel = (d, day) => 'Day ' + day + ' · ' + date(d, day);
  const phase = (d, day) => day === FIRST ? 'Last day with a grant' : 'Grants ended ' + plural(day - FIRST, 'day') + ' ago';
  const valueText = (d, day) => 'Day ' + day + ', ' + date(d, day) + '. ' + phase(d, day) + '.';

  // The three lines, drawn only as far as `day`. Days 1 to 14 are one shared
  // line because the plans are identical there. The picture stretches to any
  // width, so labels sit outside the drawing as ordinary text.
  function chart(d, day) {
    const W = 600, H = 200, top = d.sites, n = LAST;
    const x = i => 4 + i * (W - 8) / (n - 1), y = v => H - 4 - v / top * (H - 8);
    const pts = (values, from) => values.map((v, i) => x(from + i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ');
    const edge = (x(FIRST - 1) + x(FIRST)) / 2, split = (100 * edge / W).toFixed(2) + '%';
    const shared = d.plans[0].daily.slice(0, FIRST);
    const lines = '<polyline class="shared" points="' + pts(shared, 0) + '"/>' +
      (day > FIRST ? d.plans.map(p => '<polyline class="' + p.key + '" points="' + pts(p.daily.slice(FIRST - 1, day), FIRST - 1) + '"/>').join('') : '');
    const dot = (cls, v) => '<span class="dot ' + cls + '" style="left:' + (100 * x(day - 1) / W).toFixed(2) + '%;top:' + (100 * y(v) / H).toFixed(2) + '%"></span>';
    const dots = day > FIRST ? d.plans.map(p => dot(p.key, p.daily[day - 1])).join('') : dot('shared', shared[FIRST - 1]);
    const level = v => '<span style="top:' + (100 * y(v) / H).toFixed(2) + '%">' + v + '</span>';
    const label = 'Hotspots online each day, out of ' + top + ', through day ' + day + '. Days 1 to ' + FIRST + ', the same for all three plans: ' + shared.join(', ') + '.' +
      (day > FIRST ? ' From day ' + (FIRST + 1) + '. ' + d.plans.map(p => NAMES[p.key] + ': ' + p.daily.slice(FIRST, day).join(', ') + '.').join(' ') : '');
    return '<div class="cash afterchart"><div class="legend"><span class="k shared">Days 1–' + FIRST + ', all three plans</span>' +
      KEYS.map(k => '<span class="k ' + k + '">' + NAMES[k] + '</span>').join('') + '</div>' +
      '<div class="afterspan" style="grid-template-columns:' + split + ' 1fr" aria-hidden="true"><span>Grants paid</span><span class="late">No grants</span></div>' +
      '<div class="plot"><div class="levels" aria-hidden="true">' + level(top) + level(top / 2) + level(0) + '</div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(label) + '">' +
      '<rect class="late" x="' + edge.toFixed(1) + '" y="0" width="' + (W - edge).toFixed(1) + '" height="' + H + '"/>' +
      [top, top / 2, 0].map(v => '<path class="rule" d="M0 ' + y(v).toFixed(1) + 'H' + W + '"/>').join('') + lines + '</svg>' + dots + '</div>' +
      '<div class="afterspan afterticks" style="grid-template-columns:' + split + ' 1fr" aria-hidden="true"><span><b>Day 1<i> · ' + date(d, 1) + '</i></b><b>Day ' + FIRST + '<i> · ' + date(d, FIRST) + '</i></b></span>' +
      '<span><b>Day ' + LAST + '<i> · ' + date(d, LAST) + '</i></b></span></div></div>';
  }

  // The three counts for this day. Week-three traffic is added on day 21 only.
  function numbers(d, day) {
    return d.plans.map(p => '<div class="' + p.key + '"><dt>' + NAMES[p.key] + '</dt><dd>' + p.daily[day - 1] + '</dd>' +
      (day === LAST ? '<dd class="aftergb">' + gb(p.lateBytes) + ' GB served in days ' + (FIRST + 1) + '–' + LAST + '</dd>' : '') + '</div>').join('');
  }

  function readout(d, day) {
    const p = d.plans, end = p.map(x => x.daily[LAST - 1]);
    if (day === FIRST) return 'On day ' + FIRST + ' the three plans look the same: ' + fmt(p[0].scheduled, 0) + ' HNT scheduled, ' + fmt(p[0].paid) + ' HNT paid, ' +
      gb(p[0].firstBytes) + ' GB served and ' + p[0].daily[FIRST - 1] + ' of ' + d.sites + ' hotspots online. A ' + FIRST + '-day score cannot tell them apart. Go to day ' + LAST + '.';
    if (day < LAST) return 'The grants have stopped. Each site now runs on the cash it had left on day ' + FIRST +
      '. The fewest and most plans were picked for how they end on day ' + LAST + ', so the order of the lines can change on the way.';
    return 'Same score on day ' + FIRST + '. A week later ' + end[0] + ', ' + end[1] + ' or ' + end[2] + ' hotspots are online, a gap of ' + (Math.max(...end) - Math.min(...end)) +
      '. Only the fewest and most plans were picked with hindsight, by looking at this day.';
  }

  function figure(d, state) {
    const day = state.day;
    return '<section class="panel pad afterfig"><div class="kicker">Part 1 <span>·</span> ' + d.boards + ' boards added together</div>' +
      '<div class="between"><h2>Hotspots online <small>of ' + d.sites + '</small></h2>' +
      '<output id="afterdayout" for="afterday">' + dayLabel(d, day) + '</output></div>' + tags +
      '<div id="afterplot">' + chart(d, day) + '</div>' +
      '<label class="range"><span class="between"><span>Replay through day</span><span class="afterphase" id="afterphase">' + phase(d, day) + '</span></span>' +
      '<input type="range" id="afterday" data-after="slide" min="' + FIRST + '" max="' + LAST + '" step="1" value="' + day + '" aria-label="Replay through day" aria-valuetext="' + esc(valueText(d, day)) + '"></label>' +
      '<div class="seg" role="group" aria-label="Jump to a day">' + [FIRST, FIRST + 1, LAST].map(n =>
        '<button data-after="day" data-value="' + n + '" aria-pressed="' + pressed(state, 'day', n) + '">Day ' + n + '</button>').join('') + '</div>' +
      '<dl class="afternums" id="afternums" aria-live="polite" aria-atomic="true">' + numbers(d, day) + '</dl>' +
      '<p class="statement" id="afterread" aria-live="polite">' + readout(d, day) + '</p></section>';
  }

  // ------------------------------------------------------------ part 2: move one HNT

  // Part 2 is drawn from one "move": d.practice (made up, for everyone) or
  // d.move (two real hotspots, with permission). Both have the same shape, so
  // the same functions draw both. k is 0 for the original plan and 1 after the move.
  const moveOf = (d, state) => named(d, state) ? d.move : d.practice;

  function cash(m, k) {
    return [m.from, m.to].map(s => '<div><dt><b>' + esc(s.name) + ' · ' + (k ? s.after : s.before) + ' HNT</b> grant</dt><dd>' +
      usd(s.cash14[k]) + ' left after day ' + FIRST + '</dd></div>').join('');
  }
  const gain = (m, k) => '+' + gb(m.lateBytes[k] - m.lateBytes[0]) + ' GB in days ' + (FIRST + 1) + '–' + LAST;
  // The receiving site's seven unfunded days. Open or closed is what the model
  // says, and it is the only part that changes.
  function strip(m, k) {
    const to = m.to;
    return to.lateBytes.map((bytes, i) => {
      const open = to.open[k][i], extra = open && !to.open[0][i];
      return '<li class="' + (extra ? 'gained' : open ? 'open' : 'closed') + '"><span>Day ' + (FIRST + 1 + i) + '</span><b>' + gb(bytes) + ' GB</b><em>' +
        (extra ? 'Open · extra' : open ? 'Open' : 'Closed') + '</em></li>';
    }).join('');
  }
  function say(d, m, k, real) {
    const to = m.to, from = m.from, cost = usd(d.model.cost), where = real ? esc(m.board) : 'the practice board', late = (FIRST + 1) + '–' + LAST;
    const stays = n => n === LAST ? 'stays open all ' + LAST + ' days' : 'is open for ' + plural(n, 'day');
    const more = to.openDays[1] - to.openDays[0];
    return '<p>' + (k
      ? esc(to.name) + ' has ' + usd(to.cashDay16[1]) + ' on the morning of day ' + (FIRST + 2) + ', so it opens. It stays open ' + plural(more, 'more day') + ', through day ' + to.openDays[1] + '. '
      : esc(to.name) + ' has ' + usd(to.cashDay16[0]) + ' on the morning of day ' + (FIRST + 2) + '. That is less than the ' + cost + ' daily cost, so it closes and misses ' + gb(to.lateBytes[1]) + ' GB that day. ') +
      esc(from.name) + ' ' + stays(from.openDays[k]) + '.</p>' +
      '<p><b>' + gb(m.lateBytes[k]) + ' GB</b> served on ' + where + ' in days ' + late + '.' + (k ? ' That is <b>' + gb(m.lateBytes[1] - m.lateBytes[0]) + ' GB more</b>.' : '') + '</p>' +
      '<p>Both versions schedule ' + m.scheduled + ' HNT, pay ' + fmt(m.paid) + ' HNT, serve ' + gb(m.firstBytes) + ' GB in days 1–' + FIRST + ' and end with ' +
      plural(m.online[k][LAST - 1], 'site') + ' online on day ' + LAST + '. The day-' + LAST + ' count cannot see ' + esc(to.name) + '’s ' + plural(more, 'extra day') + '.</p>';
  }

  // The whole of part 2 for one move. `real` is false for the practice board:
  // then the traffic is tagged as made up, never as reported.
  function transfer(d, m, k, real) {
    const to = esc(m.to.name), from = esc(m.from.name), board = esc(m.board);
    const made = real ? '' : '<span class="tag afterfake">' + esc(m.label) + '</span>';
    const note = real
      ? '<span class="tag afterhind">Hindsight</span> This move was picked after looking at week three. It is the largest gain in days ' + (FIRST + 1) + '–' + LAST + ' among ' +
        m.qualifying + ' one-HNT moves on ' + board + ' that leave days 1–' + FIRST + ' unchanged, and among ' + m.qualifyingAllBoards + ' across the six boards.'
      : 'Every number on this practice board is made up. It says nothing about any Challenge board.';
    return '<section class="panel pad aftermove"><div class="kicker">Part 2 <span>·</span> One transfer <span>·</span> ' + board + '</div>' +
      '<h2 id="aftermovehead" tabindex="-1">Move one HNT from ' + from + ' to ' + to + '.</h2>' + (real ? '' : '<div class="tags">' + made + '</div>') +
      '<p>' + (real ? '' : 'This board has ' + m.sites + ' made-up sites that share ' + m.scheduled + ' HNT, under the same cash rules. ') + from + ' has cash to spare. ' + to + ' starts day ' + (FIRST + 2) + ' with less than the ' + usd(d.model.cost) + ' it needs to open. Take one HNT out of ' + from +
      '’s grant, give it to ' + to + ' and replay. The other ' + (m.sites - 2) + ' grants stay as they are.</p>' +
      '<div class="between afterswitch"><div class="seg" role="group" aria-label="Which plan to replay">' +
      [['0', 'Original'], ['1', 'Move 1 HNT']].map(([v, name]) => '<button data-after="move" data-value="' + v + '" aria-pressed="' + (k === Number(v)) + '">' + name + '</button>').join('') +
      '</div><output id="aftergain">' + gain(m, k) + '</output></div>' +
      '<dl class="aftercash" id="aftercash">' + cash(m, k) + '</dl>' +
      '<div class="between afterstriphead"><h3>' + to + ', days ' + (FIRST + 1) + '–' + LAST + '</h3><div class="tags"><span class="tag ' + (real ? 'rec">GB: reported' : 'afterfake">GB: made up') +
      '</span><span class="tag sim">Open or closed: simulated</span></div></div>' +
      '<ol class="afterstrip" id="afterstrip" aria-label="' + to + ', day by day">' + strip(m, k) + '</ol>' +
      '<div id="aftersay" aria-live="polite">' + say(d, m, k, real) + '</div>' +
      '<p class="muted">' + note + '</p></section>';
  }

  // The practice board. Made up, so anyone may see it.
  const practice = (d, state) => transfer(d, d.practice, state.moved ? 1 : 0, false);

  // The named example: two real hotspots and one real week three. This checks
  // the permission itself and draws nothing without it, whoever calls it.
  function example(d, state) {
    if (!named(d, state)) return '';
    return transfer(d, d.move, state.moved ? 1 : 0, true);
  }

  // Under the practice board: the way to the named example. With permission it
  // is a button. Without, one sentence on how to earn it. The board is named
  // so the player knows which round to play. Its hotspots are not: their names
  // alone would be a hint.
  function door(d, state) {
    const board = esc(d.move.board), open = allowed(d, state);
    return '<section class="panel pad aftergate"><div class="kicker">A real example <span>·</span> ' + board + '</div>' + (open
      ? '<p>You have revealed week three on ' + board + ', so its real example is open to you. It names two hotspots on that board and shows the reported traffic of one of them for each day of ' +
        dates(d, FIRST + 1, LAST) + '.</p><div class="afteracts"><button class="primary" data-after="example">Show the ' + board + ' example</button></div>'
      : '<p>A real example from the ' + board + ' board opens after you reveal week three on that board. Until then this page names no real hotspot.</p>' +
        '<div class="afteracts"><a class="quiet" href="#draft">Go to the Challenge</a></div>') + '</section>';
  }

  // ------------------------------------------------------------ how to read it

  // The same notes whichever board part 2 shows. They name no hotspot. The
  // three statements (reported, simulated, hindsight) are said in full here,
  // once. The tags beside the chart are their short form.
  function reading(d) {
    return '<section class="panel pad afterhow"><div class="kicker">How to read this replay</div><h2>The score stops on day ' + FIRST + '.</h2>' +
      '<p>A ' + FIRST + '-day score rewards plans that keep sites open through day ' + FIRST + '. Cash a site still holds on day ' + FIRST +
      ' buys it time afterwards, and the score does not see that. So look at <b>traffic served in the unfunded week</b> as well as the final count.</p>' +
      key(d) +
      '<details open><summary>Data, limits and ties</summary>' +
      '<p><b>Data.</b> ' + d.boards + ' Deflate boards, ' + d.sites + ' hotspots. Hotspot names are aliases.</p>' +
      '<p><b>Limits.</b> A site that cannot pay one morning closes. Payments stop after day ' + FIRST + '. Real operators could react differently.</p>' +
      '<p><b>The three plans.</b> The original plan is the best plan for days 1–' + FIRST + ', worked out after those ' + FIRST + ' days were known, with leftover HNT spread one at a time. It never saw days ' +
      (FIRST + 1) + '–' + LAST + '. For the other two, every site that closed in days 1–' + FIRST + ' keeps its grant, and whole HNT move only between sites that were still open on day ' + FIRST +
      '. That keeps every site’s open and closed days, the HNT paid and the traffic served through day ' + FIRST + ' exactly the same.</p>' +
      '<p><b>Ties.</b> ' + esc(d.tieBreak) + ' These examples show a limit of a ' + FIRST + '-day score. They do not show which plan someone could have picked in advance.</p>' +
      '<p><b>Rounding.</b> Differences are worked out before rounding, so a last digit can be one off from the figures beside it.</p></details></section>';
  }

  // ------------------------------------------------------------ the whole screen

  const wrap = inner => '<div class="after" id="after">' + inner + '</div>';
  const loading = () => wrap('<p class="muted">Loading the replay…</p>');
  const problem = () => wrap('<section class="panel pad"><h2>The replay could not load</h2><p>Its numbers file is missing or does not match this version of the game. ' +
    'Nothing else is affected.</p><div class="afteracts"><a class="quiet" href="#draft">Back to the Challenge</a></div></section>');

  function page(d, state) {
    if (state.stage === 0) return wrap(notice(d));
    // Part 2 is the named example only when this visit is allowed to see it.
    // Otherwise it is the practice board, and the way to the named example.
    return wrap(head(d, 'Three simulated funding plans look the same through day ' + FIRST + '. Then the grants stop. <b>Move the day forward.</b>', true) +
      figure(d, state) + (named(d, state) ? example(d, state) : practice(d, state) + door(d, state)) + reading(d));
  }
  // The pieces that change when the day or the plan changes, by element ID.
  // Redrawing only these leaves the slider and the buttons in place, so a drag
  // is not interrupted and keyboard focus is not lost.
  function parts(d, state) {
    if (state.stage === 0) return {};
    const day = state.day, k = state.moved ? 1 : 0, real = named(d, state), m = moveOf(d, state);
    return {afterdayout: dayLabel(d, day), afterphase: phase(d, day), afterplot: chart(d, day), afternums: numbers(d, day), afterread: readout(d, day),
      aftergain: gain(m, k), aftercash: cash(m, k), afterstrip: strip(m, k), aftersay: say(d, m, k, real)};
  }

  const api = {FIRST, LAST, KEYS, NAMES, valid, start, allowed, step, pressed, key, notice, dayLabel, phase, valueText, chart, numbers, readout, practice, door, example, reading,
    loading, problem, page, parts};
  if (node) module.exports = api;
  else root.SignalAfter = api;
})(globalThis);
