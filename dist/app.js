'use strict';
const $ = query=>document.querySelector(query);
const S = window.Signal, F = window.SignalFunding;
const main=$('#main'), modal=$('#sheet');
// Two separate decisions per board. `chosen` and `locked` are the forecast.
// `fund` is the funding draft, its submissions and the scenario being tried.
// Nothing in `fund` can change `chosen`, and the reverse.
let data, board, chosen=[], locked=false, fund=F.blank(), index=0, page='draft', sort='last', desc=true, only=false;
// The flexible-grants plan for this board, or null. It lives under its own
// storage key (see planview.js) and `view` says whether its screen is open.
let flex=null, view='';
// Settings for exploring the Simulator before a forecast is locked.
let explore={...F.defaults}, strategy='capped', span=3, stat='total';
let fsort='l7', fdesc=true, focusSite=null, shown={swap:false,five:false};
let toastTimer, sheetBack=null;
const lookup=id=>board.sites.find(s=>s.id===id);
const fmt=(v,n=2)=>v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n});
const gb=v=>v>0 && v<1e7?'<0.01':fmt(v/1e9);
const pct=v=>fmt(v,1)+'%';
const rules={volume:'Last week’s leaders',growth:'Fastest growth',typical:'Daily median'};
// "Sep 7–20" for day indexes 0 to 13, read from the round file's own dates.
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function period(from,to){
  const [a,b]=[from,to].map(i=>data.dates[i].split('-').map(Number));
  return MONTHS[a[1]-1]+' '+a[2]+'–'+(a[1]===b[1]?'':MONTHS[b[1]-1]+' ')+b[2];
}
const SEEN=()=>period(0,13), SCORED=()=>period(14,20);
function ico(name,size=18){
  const paths={
    next:'M4 12h16m-6-6 6 6-6 6',share:'M12 2v13m-5-8 5-5 5 5M4 14v6h16v-6',
    close:'M6 6l12 12M18 6L6 18',add:'M5 12h14M12 5v14',check:'m5 12 5 5L20 6',
    calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
    reset:'M3 5v6h6M3 11a9 9 0 1 1 2 7',
    hot:'M8 15a6 6 0 1 1 8 0M5 18a10 10 0 1 1 14 0M12 12v9M10 21h4M11 11a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
    cpu:'M6 6h12v12H6zM10 10h4v4h-4zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
    down:'m6 9 6 6 6-6', lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2m2 0V7a4 4 0 1 1 8 0v3m-4 5v2',
    play:'M6 4v16l14-8z',help:'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    energy:'M14 2 4 14h7l-1 8 10-12h-7z', settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
    data:'M3 6a9 3 0 1 1 18 0 9 3 0 1 1-18 0v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0',
    code:'m7 6-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
    graph:'M4 19v-6M10 19V5m6 14V9m6 10v-4',
    draft:'M3 6h18M3 12h18M3 18h18',coins:'M12 2a10 10 0 1 0 .01 0M7 12h10M9 8v8M15 8v8',
    swap:'M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7',undo:'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    up:'M12 19V5m-6 6 6-6 6 6',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  };
  return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
// Daily readings as straight segments with no smoothing. Every series passed
// in one call shares a vertical scale. `split` marks the reveal boundary: the
// history before it is drawn lighter and the revealed week at full strength.
function chart(series,{w=140,h=36,split=0,max,grid=false}={}) {
  const n=series[0].values.length;
  const top=Math.max(1,max??Math.max(...series.flatMap(s=>s.values)));
  const x=i=>2+i*(w-4)/(n-1), y=v=>h-3-(v/top)*(h-7);
  const line=(values,from,to,cls)=>'<polyline class="'+cls+'" points="'+
    values.slice(from,to).map((v,i)=>x(from+i).toFixed(1)+','+y(v).toFixed(1)).join(' ')+'"/>';
  return '<svg class="spark" viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none" aria-hidden="true">'+
    (grid?[1,2,3].map(i=>'<path class="rule" d="M0 '+h*i/4+'h'+w+'"/>').join(''):'')+
    (split?'<path class="edge" d="M'+x(split-1).toFixed(1)+' 0v'+h+'"/>':'')+
    series.map(s=>split?line(s.values,0,split,s.cls+' was')+line(s.values,split-1,n,s.cls+' next'):line(s.values,0,n,s.cls)).join('')+'</svg>';
}
function notify(s){$('#toast').textContent=s;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2400)}
// One dialog for every sheet. `cls` picks a layout: 'swap' is the narrow
// replace dialog, 'low' sits at the bottom edge on phones. When the dialog
// closes, focus goes back to the control that opened it, found again by
// selector because the page may have been redrawn underneath.
function trigger(el){
  if(!el||el===document.body)return null;
  if(el.id)return '#'+el.id;
  const {action,id}=el.dataset||{};
  const {d}=el.dataset||{};
  return action?'[data-action="'+action+'"]'+(id!==undefined?'[data-id="'+id+'"]':'')+(d!==undefined?'[data-d="'+d+'"]':''):null;
}
function openSheet(title,html,cls=''){
  if(!modal.open)sheetBack=trigger(document.activeElement);
  modal.className=cls;
  modal.innerHTML='<div class="modalhead"><h2 id="sheetTitle">'+title+'</h2><button class="iconBtn" data-action="close" aria-label="Close">'+ico('close',21)+'</button></div>'+html;
  if(!modal.open)modal.showModal();modal.scrollTop=0;
  modal.querySelector('[autofocus]')?.focus({preventScroll:true});
}
modal.addEventListener('close',()=>{
  const back=sheetBack&&document.querySelector(sheetBack);sheetBack=null;
  if(back&&!back.disabled)back.focus({preventScroll:true});
});
// The save is text in browser storage, and anything could be in there. Always
// read it through F.readSave: it accepts only a plain object, keeps the boards
// that are intact and drops the rest, so save() below can never throw.
function saved(){
  let text=null;
  try{text=localStorage.getItem('signal-'+data.version)}catch{}
  return F.readSave(text,data.rounds);
}
function save(){
  // The board name travels with the entry so funding saved for one board can
  // never be read back into another. Funding is stored only beside a locked forecast.
  const state=saved();state[index]={chosen,locked,name:board.name,...(locked?{funding:fund}:{})};state.last=index;
  try{localStorage.setItem('signal-'+data.version,JSON.stringify(state))}catch{}
}
// The names of the boards this player has already revealed (locked a forecast
// on). The replay page uses the list to decide whether it may name real
// hotspots from a board. The round on screen goes by what is on screen now.
// The other rounds are read from the save. This only reads. It never saves.
function revealedBoards(){
  const all=saved();
  return data.rounds.filter((b,n)=>n===index?locked:F.restore(all[n],b).locked).map(b=>b.name);
}
function switchRound(n){
  index=n;board=data.rounds[n];
  ({chosen,locked,funding:fund}=F.restore(saved()[n],board));
  focusSite=null;shown={swap:false,five:false};fsort='l7';fdesc=true;
  loadFlex();
  sort=locked?'actual':'last';desc=true;only=false;
}
function picker(){
 return '<label class="select"><select id="round" aria-label="Change round">'+data.rounds.map((b,i)=>'<option value="'+i+'" '+(index===i?'selected':'')+'>Round '+(i+1)+' · '+b.name+'</option>').join('')+'</select>'+ico('down')+'</label>';
}
function banner(kicker,title,line,extra=''){
 return '<section class="masthead"><div class="context"><div class="kicker">'+kicker+'</div><h1>'+title+'</h1><p>'+line+'</p></div>'+extra+'</section>';
}
function roundbar(){
 return '<div class="roundbar">'+picker()+'<span class="progressDots" aria-label="Round '+(index+1)+' of '+data.rounds.length+'">'+
   data.rounds.map((r,i)=>'<button data-action="round" data-id="'+i+'" aria-label="Round '+(i+1)+' · '+r.name+'" aria-pressed="'+(i===index)+'"></button>').join('')+'</span></div>';
}
function change(v){
 return '<span class="'+(v>=0?'pos':'neg')+'">'+(v===Infinity?'New':(v>0?'+':'')+pct(v))+'</span>';
}
// The address after "#": a screen name, an optional part after "/" and, after
// "?", public scenario parameters. Only Start reads the parameters. Every
// other screen ignores them, so '#lab?x=1' is still the Funding lab.
function route(){
  const text=location.hash.slice(1), cut=text.indexOf('?');
  const [name,sub]=(cut<0?text:text.slice(0,cut)).split('/');
  return {name,sub,query:cut<0?'':text.slice(cut+1)};
}
// Has this browser any Deflate progress: a pick, or a revealed forecast and
// whatever was built on it? This only reads the save.
function hasProgress(){
  const all=saved();
  return data.rounds.some((b,n)=>{const r=F.restore(all[n],b);return r.locked||r.chosen.length>0});
}
function render(){
  // '#lab/flex' is the flexible-grants workspace. It opens only after a funding
  // submission, so a typed or bookmarked link cannot reach it any earlier.
  const {name,sub,query}=route();
  // 'after' is the optional week-three replay (after.js and afterview.js). It
  // is a page of its own. It is handed the page element, the dataset name and
  // the list of boards this player has revealed, and nothing else.
  // The four older names open exactly what they always opened. 'start' is the
  // first minute and 'geo' is Regions. An empty address opens Start on a first
  // visit and the Challenge, as before, on a browser with saved progress. Any
  // other name is a link that matches no screen, and the page says so.
  page=['lab','learn','draft','after'].includes(name)?name:name==='start'||name==='geo'?name:name===''?(hasProgress()?'draft':'start'):'lost';
  view=page==='lab'&&sub==='flex'&&canFlex()?'flex':'';
  if(page==='lab'&&sub==='flex'&&!view)history.replaceState(null,'','#lab');
  document.querySelectorAll('nav a').forEach(a=>{
    if(page===a.dataset.page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  document.title='Deflate · '+({draft:'Hotspot forecast',lab:view==='flex'?'Flexible grants':!locked?'Funding lab':fund.open||!fund.last?'Funding draft':'Funding results',learn:'Workshop',after:'After day 14',
    start:'Start',geo:window.SignalGeo&&typeof window.SignalGeo.title==='string'?window.SignalGeo.title:'Regions',lost:'No such screen'})[page];
  drawStatus();
  document.body.classList.toggle('draft',page==='draft');
  document.body.classList.toggle('docked',page==='draft'||(page==='lab'&&locked));
  if(page==='draft'){
    // The link to the replay is words only. No figure from week three may sit
    // on the Challenge, where that week is still hidden.
    main.innerHTML='<section id="overview"></section>'+
      '<div class="afterentry"><a class="quiet" href="#after">What happens after day 14? '+ico('next',15)+'</a><span>Optional. A short replay of the week after the grants stop. It asks before it shows anything from week three.</span></div>'+
      '<div class="layout"><section class="panel board" id="board"></section><aside id="sidebar"></aside></div><div id="dock"></div>';
    drawDraft();
  } else if(page==='lab') renderLab();else if(page==='after') renderAfter(main,data.version,{version:data.version,revealed:revealedBoards()});else if(page==='learn') renderLearn();else renderOther(query);
}
// The screens the shell routes itself: Start (start.js), Regions (geoview.js)
// and a link that matches nothing. Start and Regions are separate files. If
// one is missing or fails, its screen says so plainly and the rest of the app
// carries on.
function renderOther(query){
  const plain=(kicker,title,line)=>{
    main.innerHTML='<section class="plainstate panel" id="plainstate"><div class="kicker">'+kicker+'</div><h1>'+title+'</h1><p>'+line+'</p>'+
      '<p class="plainlinks"><a class="primary" href="#start">Go to Start '+ico('next',16)+'</a><a class="quiet" href="#draft">Open the Challenge</a></p></section>';
  };
  const T=window.SignalStart, G=window.SignalGeo;
  if(page==='start'&&T&&typeof T.render==='function')T.render(main,{rounds:data,query});
  else if(page==='start')plain('Start','Start is not available in this build','The file for this screen did not load. Everything else still works.');
  else if(page==='geo'&&G&&typeof G.render==='function'){
    try{G.render(main)}catch(err){console.error(err);plain('Regions','Regions could not be shown','Something went wrong while drawing the regional comparison. Everything else still works.')}
  }
  else if(page==='geo')plain('Regions','Regions is not available in this build','The regional comparison is not part of this copy of Deflate. Everything else still works.');
  else plain('Deflate','That link does not match a screen','The address may be mistyped, or it may come from another version of Deflate. Nothing was changed.');
}
// The line at the foot of every screen: what the data is, and its dates. The
// teaching dates come from the round file. The rest comes from evidence.json,
// which start.js reads and checks. Asked for once. Until the answer is in,
// the line written in index.html stays.
let statusAsked=false;
function drawStatus(){
  const T=window.SignalStart, line=$('#status');
  if(!T||!line||typeof T.load!=='function')return;
  const paint=facts=>{line.innerHTML=T.status(data,facts)};
  if(!statusAsked){statusAsked=true;T.load().then(paint)}
  else if(T.peek()!==undefined)paint(T.peek());
}
// A clean reset for the Challenge, the funding that belongs to it and the
// flexible plans, on every board. It goes through the game's own two writers,
// one board at a time, so it can reach Deflate's own two keys and nothing else
// in the browser. Each board is left exactly as a first visit finds it.
// Whether the Funding lab has a saved experiment on any board. The lab keeps its own key and empties it itself on a reset.
function labHolds(){try{return Object.keys(window.SignalLab.read(localStorage,data.version)).length>0}catch{return false}}
function wipeSheet(){
  openSheet('Reset my progress?',hasProgress()||Object.keys(savedFlex()).length||labHolds()
    ?'<p>This clears what you have done in the Challenge and the Funding lab on this browser: your picks and revealed forecasts on all '+data.rounds.length+
      ' boards, your funding drafts and results with their first attempts, your flexible grants plans and your Funding lab experiments.</p>'+
      '<p>It cannot be undone. Nothing else this browser has stored is touched. Start keeps nothing, so it has nothing to clear.</p>'+
      '<button class="primary wide" data-action="wipeok">Clear my Deflate progress</button><button class="quiet wide" data-action="close">Keep it</button>'
    :'<p>There is nothing to reset. This browser holds no picks, forecasts, funding, flexible plans or Funding lab experiments for Deflate.</p><button class="primary wide" data-action="close">Close</button>');
}
function wipeProgress(){
  data.rounds.forEach((b,n)=>{index=n;board=b;chosen=[];locked=false;fund=F.blank();flex=null;saveFlex();save()});
  switchRound(0);save();
  explore={...F.defaults};strategy='capped';lastOutcome=undefined;
  if(modal.open)modal.close();
  render();window.scrollTo(0,0);notify('Your Deflate progress on this browser was cleared');
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-action="wipe"],[data-action="wipeok"]');
  if(!btn||!data)return;
  if(btn.dataset.action==='wipe')wipeSheet();else wipeProgress();
});
function drawDraft(){
 drawOverview();
 const f=only?board.sites.filter(s=>chosen.includes(s.id)):board.sites;
 const rowValue=s=>sort==='actual'?S.future(s):sort==='name'?s.name:S.stats(s)[sort];
 const visible=f.slice().sort((a,b)=>{
   const x=rowValue(a),y=rowValue(b);
   if(x===null||y===null)return (x===null)-(y===null);
   return (desc?-1:1)*(x>y?1:x<y?-1:0)||a.id.localeCompare(b.id);
 });
 const heading=(key,label,add='')=>'<button class="'+add+(sort===key?' sort':'')+'" data-action="sort" data-id="'+key+'">'+label+(sort===key?ico('down',13):'')+'</button>';
 $('#board').innerHTML='<div class="panelhead"><h2>Hotspots <small>'+visible.length+'</small></h2><div class="seg">'+
    ['All','My picks'].map((a,i)=>'<button data-action="filter" data-id="'+i+'" aria-pressed="'+(only===!!i)+'">'+a+'</button>').join('')+'</div></div>'+
    '<div class="grid labels '+(desc?'':'asc')+'">'+heading('name','Hotspot')+'<span>Daily traffic<em> · '+(locked?'Sep 7–27':'Sep 7–20')+'</em></span>'+
    (locked?heading('actual','Week 3 <i>GB</i>'):heading('last','Week 2 <i>GB</i>'))+heading('change','Wk 1 → 2','move')+heading('hnt','HNT earned','earned')+'<span></span></div>'+
    visible.map(s=>{
      const a=S.stats(s), on=chosen.includes(s.id);
      const reward=a.hnt===null?'—':a.hnt>0&&a.hnt<.01?'&lt;0.01':fmt(a.hnt);
      return '<div class="grid row'+(on?' selected':'')+'"><button class="inspect" data-action="site" data-id="'+s.id+'" aria-label="Inspect '+s.name+'"><b>'+s.name+'</b></button>'+
      '<button class="trend" tabindex="-1" data-action="site" data-id="'+s.id+'" aria-label="View '+s.name+' daily readings">'+chart([{values:locked?s.bytes:a.history,cls:on?'mine':''}],{split:locked?14:0})+'</button>'+
      '<span class="figure">'+gb(locked?S.future(s):a.last)+'</span><span class="move">'+change(a.change)+'</span><span class="earned">'+reward+'</span>'+
      '<button aria-label="'+(locked?'Details for ':on?'Remove ':'Pick ')+s.name+'" class="pick" data-action="'+(locked?'site':'toggle')+'" data-id="'+s.id+'" '+(locked?'':'aria-pressed="'+on+'"')+'>'+ico(on?'check':locked?'graph':'add',17)+'</button></div>';
    }).join('')+(!visible.length?'<p class="note">No picks yet. Choose All to add your first hotspot.</p>':'')+
    '<div class="footnote">Select a hotspot for its daily readings and a side-by-side comparison. Each row’s chart has its own scale. Wk 1 → 2 is the change in weekly GB. HNT earned is the recorded transfer reward for Sep 7–20, which is separate from the simulated grant. A dash means the reward record is missing.</div>';
 $('#sidebar').innerHTML=locked?report():slip();
 $('#dock').innerHTML=locked?'<button class="quiet" data-action="results">Score · '+fmt(outcome().me.share)+'%</button><button class="primary" data-action="'+(fund.last&&!fund.open?'fundview':'fund')+'">'+(fund.last&&!fund.open?'Funding results':fund.open&&fund.last?'Continue editing':'Draft funding')+ico('next',16)+'</button>':
 '<button class="quiet" data-action="review">'+chosen.length+' / 5 picks</button><button class="primary" data-action="'+(chosen.length===5?'lock':'review')+'">'+(chosen.length===5?'Reveal week 3':chosen.length?'Review picks':'Quick pick')+ico('next',16)+'</button>';
}

// One compact line of context above the board. After lock it states the
// recorded result, which no simulator setting can change.
function drawOverview(){
  const o=locked?outcome():null;
  $('#overview').innerHTML=banner('Historical replay <span>·</span> Helium Mobile <span>·</span> '+(locked?'Sep 21–27, 2026':'Sep 7–20, 2026'),
    locked?'Week three, revealed':'Predict the five busiest hotspots',
    locked?'Your five carried <b>'+fmt(o.me.share)+'%</b> of this board’s traffic. '+o.verdict:
      'Twenty real hotspots and two weeks of recorded traffic. Your five are scored on the seven days that follow. Can you beat last week’s leaders?',
    roundbar());
}

// Board total against the player's picks on one shared scale. Before lock
// this reads only the 14 visible days, so no hidden value reaches the page.
function traceData(){
  const days=locked?21:14;
  const daily=group=>Array.from({length:days},(_,i)=>S.sum(group.map(s=>s.bytes[i])));
  return {days,all:daily(board.sites),mine:daily(chosen.map(lookup))};
}
function traceLegend(t,day=null){
  const value=series=>gb(day===null?S.sum(series):series[day]);
  return '<span class="when">'+(day===null?(locked?'Sep 7–27':'Sep 7–20'):'Sep '+(7+day))+'</span>'+
    '<span class="k all">Board <b>'+value(t.all)+' GB</b></span>'+
    (chosen.length?'<span class="k mine">Your '+(chosen.length===5?'five':'picks')+' <b>'+value(t.mine)+' GB</b></span>':'');
}
function trace(){
  const t=traceData();
  const series=[{values:t.all,cls:'all'},...(chosen.length?[{values:t.mine,cls:'mine'}]:[])];
  return '<div class="tracebox"><div class="legend">'+traceLegend(t)+'</div>'+
    '<div class="trace" role="img" aria-label="Daily traffic in GB for the whole board from Sep 7: '+t.all.map(v=>fmt(v/1e9)).join(', ')+'">'+
    chart(series,{w:500,h:72,split:locked?14:0,max:Math.max(...t.all)})+'<div class="cursor"></div>'+
    '<input type="range" class="scrub" min="0" max="'+(t.days-1)+'" value="0" aria-label="Inspect one day of traffic"></div>'+
    '<div class="ticks"><span>Sep 7</span>'+(locked?'<span>Sep 20 │ week 3</span>':'')+'<span>Sep '+(6+t.days)+'</span></div></div>';
}
function scrub(el,day){
  const box=el.closest('.tracebox'), t=traceData(), cursor=box.querySelector('.cursor');
  box.querySelector('.legend').innerHTML=traceLegend(t,day);
  if(day===null){cursor.style.opacity=0;return}
  el.value=day;
  el.setAttribute('aria-valuetext','Sep '+(7+day)+', board '+gb(t.all[day])+' GB'+(chosen.length?', your picks '+gb(t.mine[day])+' GB':''));
  cursor.style.left=(2+day*496/(t.days-1))/5+'%';cursor.style.opacity=1;
}

function slip(){
  const full=chosen.length===5;
  const slots=Array.from({length:5},(_,i)=>{
    const s=lookup(chosen[i]);
    if(!s)return '<li class="empty"><span>'+(i+1)+'</span><i>Open slot</i></li>';
    return '<li><span>'+(i+1)+'</span><b>'+s.name+'</b><em>'+gb(S.stats(s).last)+' GB</em>'+
      '<button class="drop" aria-label="Remove '+s.name+'" data-action="toggle" data-id="'+s.id+'">'+ico('close',14)+'</button></li>';
  });
  const week=S.sum(board.sites.map(s=>S.stats(s).last)), mine=S.sum(chosen.map(id=>S.stats(lookup(id)).last));
  const hints={volume:'Most GB in week 2',growth:'Biggest GB increase, not the biggest %',typical:'Highest median day',personal:'Exported from your laptop'};
  const options={...rules};
  if(Array.isArray(window.myPicks?.[index]))options.personal='My Python rule';
  return '<div class="panel slip"><div class="between"><h2>Your forecast</h2><span class="counter" aria-live="polite">'+chosen.length+' / 5</span></div>'+
    '<ol class="slots">'+slots.join('')+'</ol>'+
    '<div class="between stat"><span>Share of week 2 traffic</span><b>'+(chosen.length?fmt(100*mine/week)+'%':'—')+'</b></div>'+trace()+
    '<button class="primary wide" data-action="lock" '+(full?'':'disabled')+'>'+ico(full?'play':'lock',16)+(full?'Reveal week 3':'Pick '+(5-chosen.length)+(chosen.length?' more':' hotspots'))+'</button>'+
    '<p class="muted">Predict the five busiest hotspots of '+SCORED()+'. You decide who gets funding after the reveal.</p>'+
    (chosen.length?'<button class="link clear" data-action="clear">Clear picks</button>':'')+'</div>'+
    '<div class="panel quick"><h3>Start from a rule</h3><p>Load five, then change one.</p>'+
    Object.entries(options).map(([k,v])=>'<button class="wide strategy" data-action="quick" data-id="'+k+'"><span>'+v+'<small>'+hints[k]+'</small></span>'+ico('next',16)+'</button>').join('')+'</div>';
}

// Use a fixed 0–100% horizontal scale. Each bar counts possible lineups, not players.
function histogram(distribution,score){
  const bins=Array(50).fill(0);
  for(const v of distribution)bins[Math.min(49,Math.floor(v/2))]++;
  const top=Math.max(...bins);
  return '<div class="histogram" role="img" aria-label="Distribution of all five-site traffic shares from zero to 100 percent. Your share is '+pct(score)+'">'+
    bins.map(n=>'<i style="height:'+100*n/top+'%"></i>').join('')+'<b style="left:'+score+'%"></b></div>'+
    '<div class="between axis"><span>0%</span><span>All 15,504 lineups</span><span>100%</span></div>';
}
// Everything the reveal states about this lineup, computed once per lineup.
// Enumerating 15,504 combinations is cheap but not free on every redraw.
let lastOutcome;
function outcome(){
 const key=index+'|'+chosen.join(',');
 if(lastOutcome?.key===key)return lastOutcome;
 const a=board.sites, me=S.score(a,chosen), position=S.standing(a,chosen);
 const metrics=[['Your picks',me.share],...Object.entries(rules).map(([k,n])=>[n,S.score(a,S.pick(a,k)).share]),['Random average',25],['Best possible',position.distribution.at(-1)]];
 const delta=me.share-metrics[1][1];
 const miss=S.rank(a.filter(s=>!chosen.includes(s.id)),S.future)[0];
 const worst=S.rank(a.filter(s=>chosen.includes(s.id)),S.future).at(-1);
 const gain=100*(S.future(miss)-S.future(worst))/me.total;
 const better=position.rank-1;
 const verdict=better===0?(position.tied>1?'No lineup did better, and '+fmt(position.tied-1,0)+' tied it.':'No lineup did better.'):
   better===1?'Only one lineup did better.':fmt(better,0)+' of '+fmt(position.total,0)+' possible lineups did better.';
 const standing=(position.tied>1?'Tied for ':'')+'#'+fmt(position.rank,0)+' of '+fmt(position.total,0);
 const result=delta===0?'Tied last week’s leaders':fmt(Math.abs(delta))+' percentage points '+(delta>0?'above':'below')+' last week’s leaders';
 const summary='Deflate · Round '+(index+1)+' · '+board.name+'\n'+standing+' possible lineups · '+fmt(me.share)+'% of traffic\n'+result+'\nHelium Mobile · Sep 21–27, 2026 · historical replay';
 // The hand-off to the funding question, always at the standard settings.
 const none=S.simulate(a,'none',F.defaults.cost,F.defaults.price,F.defaults.cut);
 const handoff=F.transition(position,none,chosen);
 return lastOutcome={key,me,position,metrics,delta,miss,worst,gain,verdict,standing,result,summary,handoff};
}
function report(){
 const o=outcome(), {me,position}=o;
 return '<div class="panel slip results"><div class="between"><h2>Traffic captured</h2><button class="iconBtn" title="Copy result" aria-label="Copy result" data-action="copy">'+ico('share')+'</button></div>'+
   '<span class="tag rec">Recorded · Sep 21–27, 2026</span>'+
   '<div class="big">'+fmt(me.share)+'%</div><p>'+gb(me.bytes)+' of '+gb(me.total)+' GB on this board</p><strong class="'+(o.delta>0?'pos':o.delta<0?'neg':'')+'">'+o.result+'</strong>'+
   '<div class="ranking">'+o.standing+' <span>possible lineups</span></div>'+histogram(position.distribution,me.share)+
   '<p class="miss">'+(o.gain>0?'The one swap that mattered: <b>'+o.miss.name+'</b> over <b>'+o.worst.name+'</b> would add '+fmt(o.gain)+' percentage points.':'No swap would have added traffic. This is the best five on the board.')+'</p>'+
   handoff(o)+
   '<div class="across"><h3>Your five across the reveal</h3>'+trace()+'</div>'+
   '<div class="comparisons"><h3>Strategy comparison</h3>'+o.metrics.map(([n,v])=>'<div class="between"><span>'+n+'</span><b>'+fmt(v)+'%</b></div><div class="rail"><div style="width:'+v+'%"></div></div>').join('')+'</div></div>';
}
// The step from forecast to funding. Before a funding submission this asks the
// second question. After one it leads back to the results.
function handoff(o){
 const next='<button class="quiet" data-action="next">Next round</button><button class="quiet" data-action="reset">'+ico('reset',15)+' Replay forecast</button>';
 if(fund.last&&!fund.open)return '<div class="handoff"><span class="tag sim">Funding · simulated '+SEEN()+'</span><p>You gave the 100 HNT to '+
   fund.last.ids.map(id=>lookup(id).name).join(', ')+'.</p><button class="primary wide" data-action="fundview">View funding results '+ico('next',16)+'</button>'+
   '<div class="actions"><button class="quiet" data-action="fundedit">'+ico('edit',15)+' Edit grants</button>'+next+'</div></div>';
 return '<div class="handoff"><p>'+o.handoff+'</p><button class="primary wide" data-action="fund">'+(fund.open&&fund.last?'Continue editing grants ':fund.draft?'Continue funding draft ':'Draft funding ')+ico('next',16)+'</button>'+
   '<div class="actions">'+next+'</div></div>';
}
async function copyText(btn,text,what){
 try{
   await navigator.clipboard.writeText(text);
   btn.textContent='✓';btn.setAttribute('aria-label','Copied the '+what);
   setTimeout(()=>{btn.innerHTML=ico('share');btn.setAttribute('aria-label','Copy '+what)},1600);
 }catch{
   openSheet('Copy '+what,'<textarea readonly id="resultText"></textarea>');
   $('#resultText').value=text;$('#resultText').select();
 }
}
function copyResult(btn){
 if(locked)copyText(btn,outcome().summary,'result');
}
// Inspect one site, optionally against another on the same vertical scale.
// Before lock every number here comes from the 14 visible days.
function details(id,versus=''){
 const s=lookup(id), a=S.stats(s), on=chosen.includes(id);
 const other=versus&&versus!==id?lookup(versus):null;
 const days=x=>locked?x.bytes:S.stats(x).history;
 const facts=x=>{
   const b=S.stats(x);
   return [gb(b.prev),gb(b.last),change(b.change),gb(S.typical(b.history)),pct(100*Math.max(...b.history)/(b.last+b.prev)),
     ...(locked?[gb(S.future(x))]:[])];
 };
 const labels=['Week 1 · GB','Week 2 · GB','Change','Median day · GB','Busiest day’s share of the fortnight',...(locked?['Week 3 · GB, revealed']:[])];
 const columns=[facts(s),...(other?[facts(other)]:[])];
 openSheet(s.name,'<p class="lede">Daily traffic · GB · recorded'+(other?' · both lines share one scale':'')+'</p>'+
 '<div class="chart">'+chart([...(other?[{values:days(other),cls:'other'}]:[]),{values:days(s),cls:on?'mine':'ink'}],{w:480,h:134,grid:true,split:locked?14:0})+'</div>'+
 '<div class="between caption"><span>Sep 7</span>'+(locked?'<span>Sep 20 │ week 3</span>':'')+'<span>'+(locked?'Sep 27':'Sep 20')+'</span></div>'+
 (other?'<div class="legend"><span class="k '+(on?'mine':'ink')+'">'+s.name+'</span><span class="k other">'+other.name+'</span></div>':'')+
 '<label class="field">Compare with<select id="versus" data-id="'+id+'"><option value="">No comparison</option>'+
 board.sites.filter(x=>x.id!==id).map(x=>'<option value="'+x.id+'"'+(x.id===versus?' selected':'')+'>'+x.name+' · '+gb(S.stats(x).last)+' GB in week 2</option>').join('')+'</select></label>'+
 '<table class="facts"><thead><tr><th></th><th>'+s.name+'</th>'+(other?'<th>'+other.name+'</th>':'')+'</tr></thead><tbody>'+
 labels.map((label,i)=>'<tr><td>'+label+'</td>'+columns.map(c=>'<td>'+c[i]+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
 '<p>'+(a.hnt===null?'Some reward records are missing for '+s.name+'.':'Recorded transfer rewards for Sep 7–20 totaled '+fmt(a.hnt,4)+' HNT.')+' That is history, separate from the simulated grant.</p>'+
 '<details><summary>Inspect daily records</summary><table><thead><tr><th>Sept.</th><th>Traffic · bytes</th><th>Rewards · HNT</th></tr></thead><tbody>'+days(s).map((d,i)=>'<tr><td>'+(7+i)+'</td><td>'+fmt(d,0)+'</td><td>'+(i>=14?'n/a':s.bones[i]==null?'—':fmt(s.bones[i]/1e8,5))+'</td></tr>').join('')+'</tbody></table></details>'+
 (locked?'':'<button class="primary wide" data-action="toggle" data-id="'+id+'">'+(on?'Remove '+s.name:'Pick '+s.name)+'</button>'));
}
