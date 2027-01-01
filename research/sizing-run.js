#!/usr/bin/env node
/* Runs the price-sizing experiment (`sizing-1`) on the private development
   panel and writes its dated report. Added 2026-12-31, AFTER the experiment
   was authorized in research/experiments.json.

     node research/sizing-run.js --panel .cache/dev/panel.json [--date YYYY-MM-DD] [--out DIR] [--commitments DIR]

   This file holds no method. research/sizing.js is the experiment and it is
   byte-for-byte what was rehearsed on invented data before the authorization
   (its sha256 is printed into the report). Everything here is: load the panel,
   load the recorded prices, call sizing.js `run` ONCE, write two files.

   It refuses a panel that reaches the reserved days, and it refuses to replace
   a report that already exists with different contents. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const W = require('./walkforward.js'), P = require('./prices.js'), Z = require('./sizing.js');
const RESERVED_FROM = '2026-10-05';
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (require.main === module) {
  try {
    const argv = process.argv.slice(2), at = k => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
    if (!at('--panel')) throw Error('Give --panel, a private development panel');
    const date = at('--date') || new Date().toISOString().slice(0, 10), out = path.resolve(at('--out') || path.join(__dirname, 'reports')), base = path.join(out, date + '-sizing-1');
    const panel = W.loadPanel(JSON.parse(fs.readFileSync(path.resolve(at('--panel')), 'utf8')));
    if (panel.days.some(d => d >= RESERVED_FROM)) throw Error('This panel reaches the reserved days. The price-sizing experiment never covers them. Nothing was run.');
    const grant = Z.authorized();
    if (panel.kind === 'history' && !grant) throw Error('The price-sizing experiment is not authorized on real development records. Nothing was run.');
    const result = Z.run(panel, P.recorded(), {dir: at('--commitments') || path.join(__dirname, '..', '.cache', 'dev', 'commitments')});
    const r = {...result, generated: date, experimentCode: sha(path.join(__dirname, 'sizing.js')),
      authorization: grant ? {experiment: grant.experiment, design: grant.design, actor: grant.actor, date: grant.date} : null};
    const md = Z.markdown(result) + '\nDesign `' + r.design.slice(0, 12) + '…`, experiment code `' + r.experimentCode.slice(0, 12) + '…`, commitment `' + r.commitment.slice(0, 12) + '…`. '
      + (grant ? 'Authorized by ' + grant.actor + ' on ' + grant.date + ' for development records only.' : 'Invented data.') + ' Generated ' + date + '.\n';
    for (const [file, body] of [[base + '.json', JSON.stringify(r) + '\n'], [base + '.md', md]]) {
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== body) throw Error(path.relative(process.cwd(), file) + ' already exists with different contents. Nothing was written.');
    }
    for (const [file, body] of [[base + '.json', JSON.stringify(r) + '\n'], [base + '.md', md]]) fs.writeFileSync(file, body);
    console.log('Wrote ' + path.relative(process.cwd(), base) + '.json and .md');
  } catch (e) { console.error(e.message); process.exit(1); }
}
