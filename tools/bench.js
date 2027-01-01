#!/usr/bin/env node
/* Timing of the pieces a person waits for. Invented data only.

     node tools/bench.js

   It prints what it measured on this machine, with the hardware, the board
   size and the number of repetitions. It writes nothing. Do not quote a
   figure from another machine. */
'use strict';
const os = require('node:os'), path = require('node:path');
const S = require(path.join(__dirname, '..', 'dist', 'engine.js')), L = require('../research/lib.js'), W = require('../research/walkforward.js'), D = require('../research/development.js'), F = require('../research/fixtures.js');
const next = L.rng('bench'), GB = 1e9;
const board = Array.from({length: 20}, (_, i) => ({id: 'made-up-' + i, bytes: Array.from({length: 14}, () => Math.floor(next() * 25 * GB))}));
function time(label, reps, fn) {
  for (let i = 0; i < Math.min(reps, 5); i++) fn();                    // warm up
  const runs = [];
  for (let i = 0; i < reps; i++) { const a = process.hrtime.bigint(); fn(); runs.push(Number(process.hrtime.bigint() - a) / 1e6); }
  runs.sort((a, b) => a - b);
  const ms = v => v.toFixed(v < 1 ? 4 : 2);
  console.log(label.padEnd(62) + ' reps ' + String(reps).padStart(5) + '   median ' + ms(runs[reps >> 1]).padStart(9) + ' ms   slowest ' + ms(runs[reps - 1]).padStart(9) + ' ms');
}
console.log('Machine: ' + os.cpus()[0].model + ', ' + os.cpus().length + ' logical cores, ' + Math.round(os.totalmem() / 2 ** 30) + ' GB memory, ' + os.platform() + ' ' + os.release() + ', Node ' + process.version);
console.log('Board: 20 sites, 14 days, 100 whole HNT. Invented traffic.\n');
const set = {cost: 1.25, price: 2, cut: false}, daily = Array.from({length: 14}, (_, d) => 0.5 + 0.05 * d);
time('one site, 14 days, one ledger run (fixed price)', 20000, () => S.runSite(board[0].bytes, 5e8, 1.25, 2, false));
time('one site, 14 days, one ledger run (daily prices)', 20000, () => S.runSite(board[0].bytes, 5e8, 1.25, daily, false));
time('replay a 20-site board under one plan', 5000, () => S.replay(L.board(board), Array(20).fill(5e8), 1.25, 2, false));
time('build the payoff table for a board (20 sites x 0..100 HNT)', 200, () => L.table(L.board(board), set));
const table = L.table(L.board(board), set);
time('solve the exact whole-HNT allocation from a table', 200, () => L.solve(table, 100));
const raw = F.makePanel(1, {sites: 900, weeks: 43, gapDay: -1, start: '2025-12-08'}), panel = W.loadPanel(raw), t = panel.days.indexOf('2026-06-01');
time('one decision: as-of view, eligibility, 10 boards, 3 plans each', 5, () => W.decide(panel, t, D.CONFIG.cfg));
