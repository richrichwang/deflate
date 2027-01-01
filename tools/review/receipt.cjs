const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),root=path.resolve('.')
const W=require(root+'/research/walkforward.js'),E=require(root+'/research/evaluate.js'),C=require(root+'/research/calendar.js'),K=require(root+'/research/confirm.js');
const days=[]; for(let d='2026-08-09';d<='2026-12-20';d=C.add(d,1))days.push(d);
const p=W.loadPanel({format:'signal-panel-2',kind:'rehearsal',availability:'received',revisionsKept:false,provenance:{identity:'made-up', generation:'fake',snapshots:{example:'fake'}, manifest_version:3},days,sites:Array.from({length:20},(_,i)=>({id:'test'+String(i).padStart(3,'0'),bytes:days.map((_,j)=>1e9), arrived:days.map((_,j)=>j+2)}))});
const spec=E.specFor({...E.PROPOSED.cfg,boardsPerDecision:1},{candidate:'exact+topup',identity:'made-up', dates:C.MANIFEST.reserved,source:E.expectedSource(p)});
const original={actor:'synthetic tester',date:'2026-01-01',spec:spec.sha}
const gate=(receipts,approvals=[original])=>({receipts,approvals:{format:'signal-approvals-1',approvals},authorization:{spec:spec.sha,phrase:E.PHRASE}});
for(const trigger of ['decision','released']){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hypothetical-signal-'));
 try{
  try{K.confirm(p,spec,{...gate(dir),observer(e){if(e.type===trigger)throw Error('simulated interruption at '+trigger)}})}catch(e){console.log(e.message)}
  const file=path.join(dir,spec.sha+'.jsonl'),state=K.state(file);console.log(state.state,state.outcome,fs.readdirSync(dir));
  try{K.confirm(p,spec,gate(dir,[original,{...original, date:'2026-01-02',afterInterrupted:state.last}]))}catch(e){console.log('Appended retry approval, result:',e.message)}
 }finally{ fs.rmSync(dir,{recursive:true,force:true}) }
}
