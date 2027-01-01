const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../dist/engine.js');
const {rounds}=require('../dist/rounds.json');

// Independent reference. Extend groups of k-1 sites with each new hotspot,
// updating the largest groups first so the same site is never used twice.
function reference(sites) {
  const totals=[[0],[],[],[],[],[]];
  const weekly=sites.map(s=>s.bytes.slice(-7).reduce((a,b)=>a+b,0));
  for(const bytes of weekly) {
    for(let k=5;k>=1;k--) {
      for(const subtotal of totals[k-1]) totals[k].push(subtotal+bytes);
    }
  }
  const all=weekly.reduce((a,b)=>a+b,0);
  return totals[5].sort((a,b)=>a-b).map(v=>100*v/all);
}

test('all six boards match an independent distribution of every possible lineup',()=>{
  for(const {sites} of rounds) {
    const expected=reference(sites);
    const ids=S.pick(sites,'volume');
    const share=S.score(sites,ids).share;
    const result=S.standing(sites,ids);
    assert.equal(result.total,15504);
    assert.deepEqual(result.distribution,expected);
    assert.equal(result.rank,1+expected.filter(v=>v>share).length);
    assert.equal(result.tied,expected.filter(v=>v===share).length);
    assert.equal(result.beaten,expected.filter(v=>v<share).length);
    assert.deepEqual(S.standing(sites,[...ids].reverse()),result);
  }
});

const fixture=fn=>Array.from({length:20},(_,i)=>({id:String(i),bytes:[...Array(20).fill(0),fn(i)]}));
const first=['0','1','2','3','4'];
test('ties share a competition rank, including all-equal boards',()=>{
  const all=S.standing(fixture(()=>1),first);
  assert.equal(all.rank,1);
  assert.equal(all.tied,15504);
  assert.equal(all.beaten,0);
  assert.ok(all.distribution.every(v=>v===25));
  // A single byte at one site makes 19 choose 4 lineups leaders.
  const single=fixture(i=>i===0?1:0);
  const high=S.standing(single,first);
  const low=S.standing(single,['1','2','3','4','5']);
  assert.deepEqual([high.rank,high.tied,high.beaten],[1,3876,11628]);
  assert.deepEqual([low.rank,low.tied,low.beaten],[3877,11628,0]);
});

test('a one-byte difference changes rank even when displayed shares tie',()=>{
  const sites=fixture(i=>1e9+i);
  const last=['15','16','17','18','19'];
  assert.equal(S.score(sites,first).share.toFixed(2),S.score(sites,last).share.toFixed(2));
  const bottom=S.standing(sites,first), top=S.standing(sites,last);
  assert.deepEqual([bottom.rank,bottom.tied,bottom.beaten],[15504,1,0]);
  assert.deepEqual([top.rank,top.tied,top.beaten],[1,1,15503]);
  const next=S.standing(sites,['14','16','17','18','19']);
  assert.deepEqual([next.rank,next.tied,next.beaten],[2,1,15502]);
});

test('invalid picks and unusable rounds cannot be ranked',()=>{
  const sites=fixture(()=>1);
  for(const ids of [first.slice(1),[...first,'5'],['1','1','2','3','4'],['1','2','3','4','missing']])
    assert.throws(()=>S.standing(sites,ids));
  assert.throws(()=>S.standing(sites.slice(0,19),first));
  for(const value of [0,-1,null,NaN,Number.MAX_SAFE_INTEGER])
    assert.throws(()=>S.standing(fixture(()=>value),first));
  sites[19].id=sites[18].id;
  assert.throws(()=>S.standing(sites,first));
});
