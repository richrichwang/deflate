/* From the Deflate root, node /path/to/usage-gap.cjs. No history. */
const path=require('node:path');
const mod=name=>require(path.resolve('research/'+name+'.js'));
const W=mod('walkforward'), D=mod('development'), P=mod('prices'), F=mod('fixtures');
const start='2025-12-08', end='2026-09-06';
const gapDay=(Date.parse(end)-Date.parse(start))/86400000;
const panel=W.loadPanel(F.makePanel(1,{sites:900, weeks:43, start, gapDay}));
const date=D.CONFIG.dates.at(-1), cfg={...D.CONFIG,dates:[date]};
const cut=W.decide(panel,panel.days.indexOf(date),cfg.cfg);
const fixed=W.score(panel,cut,cfg.cfg);
const prices=new Map(panel.days.map(d=>[d,2]));
const daily=P.diagnostic(panel,prices,cfg).dates[0];
console.log('SYNTHETIC: missing', panel.days[gapDay], 'verified source?',panel.source[gapDay]);
console.log('Regular scorer',fixed.state,fixed.why);
console.log('Daily price scorer',daily.state,daily.boards,'boards',daily.bytes,'bytes');
