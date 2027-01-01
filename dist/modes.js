/* Workshop, help sheets and every click, input and change handler. */
function renderLearn(){
 main.innerHTML=banner('Hands-on guide <span>·</span> Python <span>·</span> Self-paced','Workshop','Trace one reading, write a ranking rule and test your prediction.','<div class="roundbar">'+picker()+'</div>')+
 '<div class="layout learn"><section class="panel pad"><h2>1. Read a hotspot</h2><p>The first two weeks are clues. The final seven days are the test. Each number below is a day of rewarded traffic in bytes.</p>'+
 '<label class="field">Hotspot<select id="sample">'+board.sites.map(s=>'<option value="'+s.id+'">'+s.name+'</option>').join('')+'</select></label><div id="reading"></div>'+
 '<h2>2. Make your own rule</h2><p>Pick a window. The green numbers are the days your model can see. Predict the top five before you run it.</p>'+
 '<div class="between"><label for="span">Days to include</label><b id="count"></b></div><input type="range" id="span" min="1" max="14" value="'+span+'">'+
 '<div class="seg">'+['total','peak','floor'].map(k=>'<button data-action="stat" data-id="'+k+'" aria-pressed="'+(stat===k)+'">'+({total:'Total',peak:'Highest day',floor:'Lowest day'})[k]+'</button>').join('')+'</div>'+
 '<pre id="snippet"></pre><div id="example"></div><button class="primary" data-action="use">Try this rule in Challenge</button>'+
 '<h2>3. Test a change</h2><p>Open the project on your laptop. Find <code>practice/my_strategy.py</code> and edit the return line to match your rule. From the project folder, run this command.</p><pre>python3 practice/lesson.py --export</pre><p>Refresh your local app to see My Python rule under Quick pick. Use the next command once you are ready to see every score.</p><pre>python3 practice/lesson.py --grade --all</pre><p>Count how many rounds your rule won. All six boards share the same calendar week. What might change if you tested it on another month?</p></section>'+
 '<aside class="panel pad"><h2>Scoring practice</h2><p>Suppose your five picks carried 420 GB. All twenty sites together carried 1,000 GB. What percentage did you capture?</p><form id="quiz"><label class="field">Your prediction (%)<input required type="number" min="0" max="100" step="any" placeholder="0–100" id="guess"></label><button class="primary wide">Check answer</button></form><p role="status" id="tip"></p><hr><h3>Where data comes from</h3><p>Helium rewards independent wireless operators in HNT, its token. The challenge uses actual recorded traffic. The grants are fictional.</p><button class="link" data-action="source">See the data pipeline</button></aside></div>';
 showExample();
}
function custom(){
 return S.rank(board.sites,s=>windowValue(s)).slice(0,5).map(s=>s.id);
}
function windowValue(s){
 const days=s.bytes.slice(14-span,14);
 return stat==='total'?S.sum(days):stat==='peak'?Math.max(...days):Math.min(...days);
}
function showExample(){
 const s=lookup($('#sample').value), f={total:'sum',peak:'max',floor:'min'}[stat];
 $('#reading').innerHTML='<div class="readings">'+s.bytes.slice(0,14).map((v,i)=>'<div class="'+(i>=14-span?'lit':'')+'"><small>Sep '+(i+7)+'</small>'+fmt(v,0)+'</div>').join('')+'</div>';
 $('#count').textContent=span;
 $('#snippet').textContent='def rank(days):\n    return '+f+'(days[-'+span+':])';
 $('#example').innerHTML='<p><code>days[-'+span+':]</code> takes the last '+span+' '+(span===1?'day':'days')+' of visible history. <code>'+f+'</code> '+({sum:'adds the values',max:'returns the biggest value',min:'returns the smallest value'})[f]+'. For '+s.name+' that gives <b>'+fmt(windowValue(s),0)+' bytes</b> ('+gb(windowValue(s))+' GB).</p>';
}
function source(){
 openSheet('Data & methodology','<p><a class="link" href="https://docs.helium.com/network-data/mobile-network-data/" target="_blank" rel="noopener">Helium Mobile public records</a> · UTC, Sep 7–27, 2026. Each alias stands for a single hotspot key, with its location withheld.</p>'+
 '<h3>Which numbers count?</h3><p>We keep the latest daily usage report per key and score its rewarded traffic. The transfer reward table supplies HNT separately. The two tables can report different byte counts. A missing payment stays unknown.</p>'+
 '<p>One GB is one billion bytes. One HNT is 100 million bones, the smallest token unit. Historical earnings and the game’s simulated grants are separate.</p>'+
 '<h3>How boards are chosen</h3><p>Of '+fmt(data.eligible,0)+' hotspots with 14 complete days and positive usage, a fixed random seed selects 20 per round. The first draw spans the whole group. Later draws use bands of similar prior traffic. No key appears twice.</p><p>We excluded '+data.rejected.length+' incomplete draws before freezing six rounds. This favors consistent reporting. Every round uses the same dates. Results are practice scores on historical records, with no live trading, cash value or public leaderboard.</p>'+
 '<p><a class="link" href="audit.json" target="_blank" rel="noopener">View daily data checks</a></p>');
}
function howTo(){
 openSheet('How to play','<h3>1. Compare 20 hotspots</h3><p>These are real wireless hotspots on Helium. The lines show daily traffic over two weeks, each scaled separately. Week 2 shows the most recent seven days in GB. Tap a name to inspect it.</p>'+
 '<h3>2. Predict the five busiest hotspots</h3><p>Use the plus buttons or try a quick pick. You are forecasting traffic, not spending anything yet. You can change your mind until you lock.</p>'+
 '<h3>3. Reveal the hidden week</h3><p>Your score is your five sites’ share of all traffic on this board in week three. A random five average 25%. Can you beat the sites that led last week?</p>'+
 '<h3>4. Then decide who gets funded</h3><p>After the reveal you get 100 simulated HNT to give to any five sites, 20 each. The busiest sites are not always the ones that need it. Your forecast stays locked while you choose, and your grants get their own rank.</p>'+
 '<h3>5. Then choose the amounts</h3><p>Once your five grants are in, Flexible grants lets you give any whole number of HNT to any site and leave some unspent. HNT is Helium’s token. A grant is paid in 14 daily installments at the price on the slider, and a site needs its daily cost in cash each morning to open. This screen is not ranked and cannot change your scores. A slider shows the best plan that was possible, worked out after seeing all 14 days. Use it to judge simple rules, not as a forecast.</p>'+
 '<details><summary>What do the quick picks use?</summary><p>Last week ranks by total GB in week two. Fastest growth ranks the increase in GB between weeks. Daily median ranks the typical day across both weeks. Ties use site ID. The change column shows percentage growth.</p></details>'+
 '<p>Each rank compares all 15,504 combinations of five sites on this board, including yours. Ties share a rank. The forecast rank uses recorded traffic. The five-grant rank uses a simple cash model of the two weeks before it. The grants are imaginary and no real tokens move.</p><button class="primary wide" data-action="close">Got it</button>');
}
function review(){
 openSheet('Review picks','<div class="review">'+slip()+'</div>');
}
function commit(){
 if(chosen.length!==5||locked)return;
 clearTimeout(toastTimer);$('#toast').classList.remove('show');locked=true;fund=F.blank();flex=null;saveFlex();sort='actual';desc=true;only=false;save();render();window.scrollTo(0,0);if(matchMedia('(max-width:880px)').matches)openSheet('Round '+(index+1)+' results',report());
 else if(modal.open)modal.close();
}
function goLab(){
 if(location.hash!=='#lab')location.hash='lab';else{render();window.scrollTo(0,0)}
}
function pageChange(){
 if(modal.open)modal.close();$('#toast').classList.remove('show');render();window.scrollTo(0,0);
}
// Starting a new forecast always clears the funding and the flexible plan
// that belonged to the old one.
function replacePicks(ids){
 chosen=ids;locked=false;fund=F.blank();flex=null;saveFlex();focusSite=null;shown={swap:false,five:false};only=false;sort='last';desc=true;save();
 if(page!=='draft')location.hash='draft';else render();
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-action]');
 if(!btn||!data)return;
 const {action,id}=btn.dataset;
 const inReview=modal.open&&!!modal.querySelector('.review');
 const close=()=>{if(modal.open)modal.close()};
 switch(action){
   case 'source':source();break;
   case 'round':switchRound(Number(id));save();pageChange();break;
   // Forecast to funding. The draft starts as a separate copy of the forecast.
   case 'fund':
     if(!locked)break;
     if(!fund.last){if(fund.draft===null)fund.draft=[...chosen];fund.open=true}
     save();close();goLab();break;
   case 'fundview':if(!fund.last)break;fund.open=false;save();close();goLab();break;
   case 'fundedit':
     if(!fund.last)break;
     fund.draft=[...fund.last.ids];fund.open=true;fund.undo=null;fund.swap=null;save();close();goLab();break;
   case 'fundcancel':
     if(!fund.last)break;
     fund.draft=[...fund.last.ids];fund.scenario={...fund.last.set};fund.open=false;fund.undo=null;fund.swap=null;save();close();goLab();break;
   case 'fundrun':{
     if(!fund.open||fund.draft.length!==5)break;
     // A first attempt is always scored at the standard settings.
     const sub=F.submission(fund.draft,fund.last?fund.scenario:F.defaults,{informed:fund.seen,n:fund.attempts+1});
     if(!fund.first){fund.first=sub;fund.scenario={...F.defaults}}
     fund.last=sub;fund.attempts++;fund.open=false;fund.undo=null;fund.swap=null;focusSite=null;shown={swap:false,five:false};
     save();close();goLab();break;
   }
   case 'grant':{
     const s=lookup(id), d=fund.draft;
     if(!fund.open||!s)break;
     if(d.includes(id))setDraft(d.filter(x=>x!==id),'Removed '+s.name);
     else if(d.length<5)setDraft([...d,id],'Added '+s.name);
     else {replaceSheet(id);break}
     if(modal.open&&!modal.querySelector('.fundreview'))close();
     if(!modal.open)document.querySelector('.pick.grant[data-id="'+id+'"]')?.focus({preventScroll:true});
     break;
   }
   case 'fundswap':{
     const into=btn.dataset.in;
     if(!fund.open||!fund.draft.includes(id)||fund.draft.includes(into)||!lookup(into))break;
     setDraft(fund.draft.map(x=>x===id?into:x),lookup(id).name+' → '+lookup(into).name);close();break;
   }
   case 'fundundo':
     if(!fund.undo)break;
     fund.draft=fund.undo.draft;fund.undo=null;fund.swap=null;save();drawFund();
     if(modal.open&&modal.querySelector('.fundreview'))fundReview();
     else document.querySelector('#grantslip .actions button:not(:disabled)')?.focus({preventScroll:true});
     break;
   case 'fundforecast':setDraft([...chosen],'Forecast five loaded');break;
   case 'fundclear':setDraft([],'Cleared all five');break;
   case 'fundreview':fundReview();break;
   case 'fundsite':fundSite(id);break;
   case 'fsort':fdesc=fsort===id?!fdesc:id!=='name';fsort=id;drawFund();document.querySelector('.labels [data-id="'+id+'"]')?.focus({preventScroll:true});break;
   case 'reference':fund.reference=id;focusSite=null;save();simUpdate();break;
   case 'focus':focusSite=id;simUpdate();break;
   case 'reveal':shown[id]=!shown[id];if(shown[id]&&!fund.seen){fund.seen=true;save()}simUpdate();break;
   case 'tryswap':case 'tryfive':{
     const before=[...fund.last.ids], into=btn.dataset.in;
     fund.draft=action==='tryswap'?before.map(x=>x===id?into:x):F.bestFive(board.sites,gainsNow(scene()));
     fund.swap=action==='tryswap'?lookup(id).name+' → '+lookup(into).name:'Best five loaded';
     fund.undo={draft:before,label:fund.swap};fund.open=true;save();goLab();break;
   }
   case 'restorefirst':
     if(!fund.first)break;
     fund.last=fund.first;fund.scenario={...fund.first.set};fund.draft=[...fund.first.ids];focusSite=null;save();renderResults();
     notify('First attempt restored · '+setText(fund.first.set));break;
   case 'fundcopy':copyText(btn,fundSummary(),'funding result');break;
   case 'copy':copyResult(btn);break;
   case 'help':howTo();break;
   case 'close':close();break;
   case 'site':details(id);break;
   case 'ledger':ledgerSheet(id);break;
   case 'policy':strategy=id;focusSite=null;simUpdate();break;
   case 'sort':desc=sort===id?!desc:id!=='name';sort=id;drawDraft();document.querySelector('.labels [data-id="'+id+'"]')?.focus({preventScroll:true});break;
   case 'filter':only=id==='1';drawDraft();break;
   case 'toggle':
     if(locked)break;
     if(chosen.includes(id))chosen=chosen.filter(x=>x!==id);
     else if(chosen.length<5)chosen.push(id);
     else {if(!inReview)close();notify('Five selected. Remove a pick to swap.');break;}
     save();drawDraft();
     if(inReview)review();else close();
     if(!modal.open && btn.classList.contains('pick'))document.querySelector('.pick[data-id="'+id+'"]')?.focus({preventScroll:true});
     break;
   case 'clear':chosen=[];only=false;save();drawDraft();if(inReview)review();break;
   case 'quick':{
     if(locked)break;
     const next=id==='personal'?window.myPicks?.[index]:S.pick(board.sites,id);
     if(!Array.isArray(next)||next.length!==5||new Set(next).size!==5||!next.every(lookup)){
       openSheet('Check your picks','<p>Export five valid, unique sites with your Python rule and refresh.</p>');break;
     }
     chosen=[...next];only=false;save();drawDraft();
     if(inReview)review();else notify((rules[id]||'My Python rule')+' selected');
     break;
   }
   case 'review':review();break;
   case 'lock':commit();break;
   case 'results':openSheet('Round '+(index+1)+' results',report());break;
   case 'next':switchRound((index+1)%data.rounds.length);save();pageChange();break;
   // Replaying a forecast clears the funding linked to it, so ask first.
   case 'reset':
     if(fund.last||fund.draft!==null){openSheet('Replay this forecast?','<p>Your funding draft and funding results for '+board.name+' belong to this forecast. Replaying it clears them, including your first attempt.'+(flex?' <b>Your flexible grants plan for this board is linked to them and will be cleared too.</b>':'')+'</p>'+
       '<button class="primary wide" data-action="resetok">Replay forecast and clear funding'+(flex?' and flexible grants':'')+'</button><button class="quiet wide" data-action="close">Keep them</button>');break}
     close();replacePicks([]);window.scrollTo(0,0);break;
   case 'resetok':close();replacePicks([]);window.scrollTo(0,0);break;
   // Only the money controls. The lineup and the rule being compared stay.
   case 'defaults':Object.assign(scene(),F.defaults);if(locked)save();renderResults();document.querySelector('.simbar [data-action="defaults"]')?.focus({preventScroll:true});break;
   case 'stat':stat=id;btn.parentElement.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',el===btn));showExample();break;
   case 'use':if(chosen.length)openSheet('Replace your picks?','<p>This starts a fresh forecast on the current board with your workshop rule.'+(fund.last||fund.draft!==null?' Your funding draft and funding results for '+board.name+' will be cleared'+(flex?', along with your flexible grants plan':'')+'.':'')+'</p><button class="primary wide" data-action="confirm">Use my rule</button>');else replacePicks(custom());break;
   case 'confirm':close();replacePicks(custom());break;
   default:if(action.startsWith('flex'))flexAction(action,id,btn);
 }
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(flexInput(el))return;
 if(el.classList.contains('scrub'))scrub(el,+el.value);
 if(el.id==='span'){span=Number(el.value);showExample();}
 // What-if settings. These reach the live experiment and nothing else: the
 // recorded forecast and the stored first attempt cannot be changed from here.
 if(['price','cost'].includes(el.id)){
   scene()[el.id]=+el.value;
   el.parentElement.querySelector('output').textContent=usd(+el.value);
   el.setAttribute('aria-valuetext',usd(+el.value)+(el.id==='price'?' per HNT':' a day'));
   if(locked)save();
   simUpdate();
 }
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(flexChange(el))return;
 if(el.id==='sample')showExample();
 if(el.id==='versus'){details(el.dataset.id,el.value);$('#versus').focus({preventScroll:true})}
 if(el.id==='cut'){scene().cut=el.checked;if(locked)save();simUpdate()}
 if(el.id==='policy'){strategy=el.value;focusSite=null;simUpdate()}
 if(el.id==='reference'){fund.reference=el.value;focusSite=null;save();simUpdate()}
 if(el.id==='fsort'){fsort=el.value;fdesc=fsort!=='name';drawFund();$('#fsort').focus({preventScroll:true})}
 if(el.id==='round'){switchRound(+el.value);save();pageChange()}
});
// The traffic scrubber can appear in the sidebar and in a sheet at once, so
// its events are handled here by class instead of by element ID.
const scrubber=e=>e.target.classList?.contains('scrub')?e.target:null;
document.addEventListener('focusin',e=>{const el=scrubber(e);if(el)scrub(el,+el.value)});
document.addEventListener('focusout',e=>{const el=scrubber(e);if(el)scrub(el,null)});
document.addEventListener('pointermove',e=>{
 const el=scrubber(e);
 if(el&&e.pointerType==='mouse')scrub(el,Math.max(0,Math.min(+el.max,Math.round(e.offsetX/el.clientWidth*el.max))));
});
document.addEventListener('pointerout',e=>{const el=scrubber(e);if(el&&e.pointerType==='mouse')scrub(el,null)});
document.addEventListener('submit',e=>{
 if(e.target.id==='quiz'){e.preventDefault();$('#tip').textContent=+$('#guess').value===42?'Correct. 420 ÷ 1,000 × 100 = 42%.':'Divide the selected traffic by all traffic, then multiply by 100. Try again.';}
});
modal.addEventListener('click',e=>{if(e.target===modal){const b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close()}});
window.addEventListener('hashchange',()=>{if(data)pageChange()});
(async()=>{
 try {
  data=window.SIGNAL_ROUNDS || await (await fetch('rounds.json')).json();
  const prev=saved().last;switchRound(Number.isInteger(prev)&&data.rounds[prev]?prev:0);render();
 } catch(err) {
  main.innerHTML='<p>The round file could not load. Start the project server from the README or reconnect and refresh.</p>';
  console.error(err);
 }
})();
