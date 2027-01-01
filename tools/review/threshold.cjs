// Synthetic one-site checks using Deflate's own fixed-price ledger.
const S = require(require('node:path').resolve('dist/engine.js'));
const assert = require('node:assert/strict');
const run = (price, gb, day = 1) => S.runSite(Array.from({length:14}, (_,i)=> i+1===day ? Math.round(1e9*gb) : 0), 6e8,1.25,price,false);
for (const price of [2,1,.89]) {
 const minimum = Math.round(10 * Math.max(0,(14*1.25 - S.model.reserve-6*price)/S.model.fee))/10;
 const justEnough = run(price,minimum), justShort = run(price, minimum-0.01), late=run(price, minimum,14);
 console.log({price,minimum,earlyDaysOpen:justEnough.days,withTenMbLess:justShort.days,lateDaysOpen:late.days});
 assert.equal(justEnough.days,14);
 assert.equal(justShort.days,13);
 assert.ok(late.days<14);
}
