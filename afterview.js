/* The browser part of the "What happens after day 14?" replay.

   All the words and numbers come from after.js. This file only fetches
   weekthree.json, puts the markup on the page and listens for clicks and the
   day slider.

   It is kept apart from the game. Everything is inside one function. app.js
   hands it three things: the page element, the dataset name, and a small
   permission that lists the boards this player has revealed. It asks for one
   file of its own, weekthree.json, and for nothing else.

   THE SAVED GAME. What is promised, and tested in tests/after.test.js:
     Opening the replay never writes, removes or clears the save.
   This file and after.js do not use browser storage at all. But the promise
   is not "nothing is read": app.js does read the save. It reads it twice when
   the game starts, and once more each time this page opens, to work out the
   permission. Reading changes nothing.

   EVERY VISIT STARTS AGAIN. Each time the page opens, renderAfter() throws
   away where you were and the permission from last time. It starts at the
   notice with only the permission it is handed now. So a named example that
   was open before can never still be on screen after the player has gone
   back and reset that forecast. Nothing is kept on reload either. */
(function () {
  'use strict';
  const A = window.SignalAfter;
  let host = null;              // the page's <main>, while the replay is the open page
  let facts = null;             // weekthree.json, once it has loaded and passed A.valid
  let asked = false, failed = false;
  let state = A.start();        // which step, which day, original or moved, and the permission. None yet.
  let drawn = {};               // the last markup put into each changing part

  // Draw the whole screen. Used when the page opens and when a new step opens.
  function draw() {
    host.innerHTML = failed ? A.problem() : facts ? A.page(facts, state) : A.loading();
    drawn = facts && !failed ? A.parts(facts, state) : {};
  }
  // Redraw only the parts that changed. The slider and buttons stay where they
  // are, so a drag carries on and keyboard focus is kept. A part whose text is
  // the same is left alone, so a screen reader does not read it out again.
  function update() {
    const parts = A.parts(facts, state);
    for (const id of Object.keys(parts)) {
      const el = host.querySelector('#' + id);
      if (el && drawn[id] !== parts[id]) el.innerHTML = parts[id];
    }
    drawn = parts;
    for (const b of host.querySelectorAll('[data-after][aria-pressed]'))
      b.setAttribute('aria-pressed', String(A.pressed(state, b.dataset.after, b.dataset.value)));
    const slider = host.querySelector('#afterday');
    if (slider) { slider.value = state.day; slider.setAttribute('aria-valuetext', A.valueText(facts, state.day)); }
  }
  // One click or one slider move. A.step decides what, if anything, changes.
  // It is given the numbers file so it can check the permission itself before
  // it opens the named example. This file never decides that.
  function act(kind, value) {
    const next = A.step(state, kind === 'move' ? {type: 'move', value: value === '1'} : kind === 'day' || kind === 'slide' ? {type: 'day', value: Number(value)} : {type: kind}, facts);
    if (next === state) return;
    const opened = next.stage !== state.stage;
    state = next;
    if (!opened) return update();
    // A new step: draw it all and put keyboard focus on its heading.
    draw();
    const heading = host.querySelector(state.stage === 2 ? '#aftermovehead' : '#afterhead');
    if (heading) heading.focus();
  }
  // True while the replay is still the page on screen.
  const open = () => !!host && !!host.querySelector('#after');

  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-after]');
    if (b && facts && open() && host.contains(b)) act(b.dataset.after, b.dataset.value);
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'afterday' && facts && open()) act('slide', e.target.value);
  });

  // Called by app.js when the address is #after. `version` names the dataset
  // the game is using, and the numbers file must have been built from the same one.
  // `permit` lists the boards this player has revealed. Leave it out and the
  // visit has no permission. A.start() makes a brand new state every time, so
  // nothing carries over from an earlier visit to this page.
  window.renderAfter = function (main, version, permit) {
    host = main;
    state = A.start(permit);
    draw();
    if (asked || facts) return;
    asked = true;
    fetch('weekthree.json').then(reply => {
      if (!reply.ok) throw Error('weekthree.json did not load');
      return reply.json();
    }).then(d => {
      if (!A.valid(d) || d.version !== version) throw Error('weekthree.json does not fit this version of the game');
      facts = d; failed = false;
    }).catch(err => {
      failed = true; asked = false;         // a later visit to the page tries again
      console.error(err);
    }).then(() => { if (open()) draw(); });
  };
})();
