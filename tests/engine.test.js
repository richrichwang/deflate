const {test}=require('node:test');
const assert=require('node:assert/strict');
const S=require('../dist/engine.js');
const {rounds}=require('../dist/rounds.json');
const sites=rounds[0].sites, ids=S.pick(sites,'volume');
test('120 anonymized sites across 6 rounds',()=>{
  assert.equal(rounds.length,6);
  assert.equal(new Set(rounds.flatMap(r=>r.sites.map(s=>s.name))).size,120);
  for(const b of rounds)for(const s of b.sites){
    assert.equal(s.bytes.length,21);assert.equal(s.bones.length,14);
    assert.deepEqual(Object.keys(s).sort(),['bones','bytes','id','name']);
  }
});
test('baseline and score match the independent Python calculation',()=>{
  assert.equal(S.score(sites,ids).share.toFixed(2),'76.51');
  assert.equal(S.score(sites,S.pick(sites,'growth')).share.toFixed(2),'41.22');
});
test('all week-three changes leave features and strategy rankings unchanged',()=>{
  for(const b of rounds){
    const modified=b.sites.map(s=>({...s,bytes:[...s.bytes.slice(0,14),...Array(7).fill(4567)]}));
    assert.deepEqual(b.sites.map(S.stats),modified.map(S.stats));
    for(const k of ['volume','growth','typical']){
      const picks=S.pick(b.sites,k);
      assert.deepEqual(picks,S.pick(modified,k));assert.equal(S.score(modified,picks).share,25);
    }
  }
});
test('reject duplicate IDs, incomplete boards, missing days, zero traffic',()=>{
  assert.throws(()=>S.score(sites,Array(5).fill(ids[0])));
  assert.throws(()=>S.score(sites,ids.slice(1)));
  assert.throws(()=>S.score(sites.slice(0,19),ids));
  assert.throws(()=>S.score(sites.map(s=>({...s,bytes:Array(21).fill(0)})),ids));
  const bad=structuredClone(sites);bad[0].bytes[16]=null;
  assert.throws(()=>S.score(bad,ids));
});
test('unknown token amounts stay unknown',()=>{
  assert.equal(S.stats({...sites[0],bones:[0,null]}).hnt,null);
  assert.equal(S.stats({...sites[0],bones:[0,0]}).hnt,0);
});
test('budgets conserve every bone and enforce a cap even with zeros',()=>{
  const cases=[Array(20).fill(0),[1,...Array(19).fill(0)],...rounds.map(r=>r.sites.map(s=>S.sum(s.bytes.slice(0,14))))];
  for(const weights of cases)for(const cap of [5,15,100]){
    const a=S.allocate(weights,100,cap);
    assert.equal(S.sum(a),1e10);assert.ok(a.every(v=>v>=0&&Number.isInteger(v)&&v<=cap*1e8));
  }
  assert.throws(()=>S.allocate([1,1],100,15));
});
test('ending support never increases survival and no sites return',()=>{
  for(const b of rounds)for(const rule of ['equal','weighted','capped'])for(const p of [0,.25,2,8]){
    const normal=S.simulate(b.sites,rule,1.25,p,false), cut=S.simulate(b.sites,rule,1.25,p,true);
    assert.ok(normal.share<=100&&cut.share>=0);
    assert.ok(normal.live>=cut.live&&normal.share>=cut.share-1e-8);
    assert.deepEqual(normal.daily.slice(0,7),cut.daily.slice(0,7));
    assert.ok(cut.daily.every((d,i)=>!i||d<=cut.daily[i-1]));
  }
});
