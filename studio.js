/* Studio DGRM · MIT */
'use strict';
const $=id=>document.getElementById(id);
const {clock,seconds,parse,lrc,clamp,wav,pack,unpack}=Music;
const panels=Array.from(document.querySelectorAll('#tabs button')),presets=Array.from(document.querySelectorAll('#lengths button'));
const saved=new Set(),downloads=new Set();
let ctx,track,source=null,position=0,from=0,to=36,repeat=false,staging=null;
let number=0,focused=-1,editing=false,file=null,busy=false,resumeSeek=false;
let clips=[],whole=null,referenceCount=0;
let expanded=false,liveEntries=[],bookEntries=[],comparePool=[],sides={},activeSide='A',round=0;
function expand(on){
 expanded=on;document.body.classList.toggle('focusMode',on);
 $('focusMode').setAttribute('aria-pressed',String(on));
 $('focusLabel').textContent=on?'Riduci':'Espandi';
 $('focusMode').title=on?'Riduci il testo':'Espandi il testo';
 $('focusMode').setAttribute('aria-label',$('focusMode').title)
}
$('focusMode').onclick=()=>expand(!expanded);
document.addEventListener('keydown',e=>{if(expanded&&e.key==='Escape')expand(false)});
const demo=()=>({title:'Fuori orario',demo:true,keyName:'Re maggiore',duration:36,bpm:120,base:75,lead:52,...parse(Music.demoText,36)});
const tell=message=>{$('status').textContent=message};
const quiet=()=>document.querySelectorAll('audio').forEach(player=>player.pause());
const stopMic=s=>s?.getTracks().forEach(t=>t.stop());
function nameOf(title){return title.replace(/[^\p{L}\p{N} -]/gu,'').trim().replace(/ +/g,'-').slice(0,68)||'DGRM'}
function url(blob){const value=URL.createObjectURL(blob);downloads.add(value);return value}
function release(value){if(value&&downloads.delete(value))URL.revokeObjectURL(value)}
function save(blob,filename){
 const a=document.createElement('a');a.download=filename;a.href=url(blob);document.body.append(a);a.click();a.remove();
 setTimeout(()=>release(a.href),60000)
}
function show(id){
 for(const b of panels){const selected=b.dataset.panel===id;$(b.dataset.panel).hidden=!selected;b.setAttribute('aria-pressed',String(selected))}
}
panels.forEach(b=>b.onclick=()=>show(b.dataset.panel));
function sliders(){
 if(track.base!==Number($('base').value))clearWhole();
 for(const k of ['base','lead']){
   $(k+'Val').value=k==='lead'&&!track.demo&&!track.guide?'Assente':$(k).value+'%';
   track[k]=Number($(k).value);
   if(source?.gain[k])source.gain[k].gain.setTargetAtTime(track[k]/100,ctx.currentTime,.015)
 }
 if(track.lead>0)track.lastLevel=track.lead;
 $('guideOff').hidden=$('lead').disabled;
 $('guideOff').textContent=track.lead?'Spegni guida':'Riattiva guida';
 $('guideOff').setAttribute('aria-pressed',String(!track.lead))
}
$('guideOff').onclick=()=>{$('lead').value=track.lead?0:track.lastLevel||35;sliders()};
$('base').oninput=$('lead').oninput=sliders;
function syncControls(){
 const rec=Boolean(source?.rec),waiting=source?.at===undefined&&!!source,active=!!source;
 document.body.classList.toggle('live',rec&&!waiting);
 $('state').textContent=waiting?'Preparazione':rec?'Registrazione':staging?'Sincronizza':active?'Ascolto':'Pronto';
 $('playText').textContent=active&&!rec?'Pausa':position>from+.02&&position<to?'Riprendi':'Ascolta';
 $('playIcon').setAttribute('href',active&&!rec?'#i-pause':'#i-play');
 $('recIcon').setAttribute('href',rec?'#i-stop':'#i-mic');
 $('recText').textContent=rec?(waiting?'Annulla':'Stop'):'Registra';
 $('level').hidden=!rec||waiting;
 $('rec').disabled=!!staging||busy;
 $('voiceImport').disabled=$('hearDemo').disabled=$('memoFiles').disabled=rec||!!staging||busy;
 $('soloRec').disabled=!!staging||busy||rec&&!source.solo;
 $('soloText').textContent=source?.solo?'Annulla':'Registra a cappella';
 $('openListening').setAttribute('aria-disabled',String(rec||!!staging||busy));
 const canHear=track.demo||!!track.tracks?.[1],part=Music.example(track.cues,from,to);
 $('example').hidden=!canHear||!part||(!track.demo&&part.first>=track.tracks[1].duration);
 $('example').disabled=rec||!!staging||busy;
 $('firstVerse').hidden=!track.cues.some(c=>c.line);
 $('firstVerse').disabled=rec||!!staging||busy;
 $('allSong').disabled=rec||!!staging||busy;
 $('listenMix').disabled=rec||!!staging||busy||!clips.some(c=>c.box.checked);
 $('exampleLabel').textContent=source?.lesson?'Ferma la prova':'Ascolta e canta';
 $('exampleHint').textContent=source?.lesson?'Torna all’inizio':part?'Guida '+Math.ceil(part.until-part.first)+' s · poi tu':'';

 $('focusMode').disabled=!!staging||busy||!!source?.solo;
 for(const b of document.querySelectorAll('.fromBook button'))b.disabled=rec||!!staging||busy;
 for(const id of ['chorus','quickVoice','sessionCompare','compareVoice','compareTake','ask','bookOpen','restart','seek','loop','open','edit','from','to','cut','ticks','saveProject','help'])$(id).disabled=rec||!!staging||busy;
 $('play').disabled=rec||busy;$('sync').disabled=rec||!track.cues.some(c=>c.line)||busy;
 $('saveLrc').disabled=!!staging||!track.cues.length||busy;
 $('stamp').hidden=!staging;$('sync').textContent=staging?'Annulla':'Segna a tempo';
 for(const b of presets)b.disabled=rec||!!staging||busy;
 for(const b of document.querySelectorAll('#lines button'))b.disabled=rec||!!staging;
}
function renderLines(){
 track.chorus=Music.chorus(track.cues,track.duration);
 $('chorus').hidden=!track.chorus;
 $('chorus').setAttribute('aria-pressed',String(track.chorus?.from===from&&track.chorus?.to===to));
 if(track.chorus){
  $('chorusTime').textContent=clock(track.chorus.from,true)+' – '+clock(track.chorus.to,true);
  $('chorus').title='Parte stimata dai versi che si ripetono'
 }
 const box=$('lines');box.replaceChildren();focused=-1;
 $('lyricHelp').textContent=!track.cues.length?'Aggiungi i versi con Modifica.':track.estimated?'Tempi stimati. Premi Segna a tempo e batti gli ingressi.':'Scegli un verso per ripartire da lì.';
 for(const [i,c] of track.cues.entries()){
  const b=document.createElement('button'),t=document.createElement('time');t.textContent=clock(c.t);
  b.append(t,c.line||'Strumentale');
  b.onclick=()=>{if(source?.rec||staging)return;stop('pause');setRange(Math.max(0,c.t-1.6),track.duration);play(false)};
  box.append(b)
 }
}
let lyricNodes=[],displayedCue=null,displayedGuide=null,wordIndex=-1;
function singLine(cue,limit,title,waiting){
 const guide=track.tracks?.[1];
 if(cue!==displayedCue||guide!==displayedGuide){
  displayedCue=cue;displayedGuide=guide;wordIndex=-1;
  const h=$('line');h.textContent=title;
  lyricNodes=Music.phrase(cue,limit,guide).map(w=>{
   const el=document.createElement('span');el.textContent=w.text;
   return {...w,el}
  });
  if(lyricNodes.length)h.replaceChildren(...lyricNodes.flatMap(({el},j)=>j?[' ',el]:[el]))
 }
 if(!cue?.line||!lyricNodes.length){
  $('line').textContent=title;$('hold').textContent='';$('melody').textContent='';
  $('linebar').style.width='0%';return
 }
 const idx=lyricNodes.findIndex(w=>position<w.stop);
 const current=lyricNodes[idx],soon=waiting||position<(current?.t??Infinity);
 if(idx!==wordIndex){
  lyricNodes.forEach(({el},j)=>{el.className=idx<0||j<idx?'sung':idx===j?'sing':'later'});
  wordIndex=idx
 }
 const note=current?.note,following=lyricNodes.slice(idx+1).find(w=>w.note&&w.note!==note);
 const noteText=note?'♪ '+note+(following?' → '+following.note:''):guide?'♪ —':'';
 if($('melody').textContent!==noteText)$('melody').textContent=noteText;
 const frac=!current?1:soon?0:clamp((position-current.t)/Math.max(.01,current.stop-current.t),0,1);
 $('linebar').style.width=(frac*100)+'%';
 $('hold').textContent=current?(cue.words?'':'≈ ')+(current.stop-current.t).toFixed(2).replace('.',',')+' s':'Respira';
 if(current)current.el.style.setProperty?.('--progress',Math.round(frac*100)+'%')
}
function draw(t,pre=0){
 position=clamp(t,from,to);
 const p=(position-from)/(to-from),c=track.cues;
 let i=-1;while(i<c.length-1&&c[i+1].t<=position)i++;
 let current=c[i],next=c[i+1],before=c[i-1];
 const wait=!current?.line&&!!next;
 let title=current?.line||'Strumentale',above=before?.line||'',below=next?.line||'';
 let label=track.estimated?'Tempi stimati':i<0?'Introduzione':current.line?'Verso '+(i+1)+' / '+c.length:'Strumentale';
 if(!c.length){title='Segui la base';label='Strumentale';above='';below='Aggiungi i versi in Testo'}
 else if(wait){title=next.line;above='Entra tra '+Math.ceil(next.t-position)+' s';below=c[i+2]?.line||''}
 if(staging){
  const k=staging.taps.length;above='Segna il verso '+(k+1)+' di '+staging.lines.length;title=staging.lines[k];below=staging.lines[k+1]||'';label='Ascolta e tocca';
  $('stamp').textContent='Segna il verso '+(k+1);
 }
 if(pre>0){above='Preparati · '+Math.min(4,Math.ceil(pre*track.bpm/60));label='Conteggio'}
 const row=staging?staging.taps.length:wait?i+1:i;
 singLine(staging?null:c[row],c[row+1]?.t??track.duration,title,wait||pre>0);
 $('part').textContent=label;$('line').classList.toggle('long',title.length>54);
 $('prev').textContent=above;$('next').textContent=below;document.body.classList.toggle('waiting',wait||pre>0||!!staging);
 if(row!==focused){
  const box=$('lines'),b=box.children[row];box.children[focused]?.classList.remove('on');b?.classList.add('on');focused=row;
  if(b&&!$('lyrics').hidden)box.scrollTop=Math.max(0,b.offsetTop-box.offsetTop-box.clientHeight*.38);
 }
 $('t1').setAttribute('offset',p);$('t2').setAttribute('offset',p);$('cursor').style.left=(100*p)+'%';
 $('elapsed').textContent=clock(position);$('seek').value=position;$('seek').setAttribute('aria-valuetext',clock(position));
}
function waveform(){
 let d='',buf=track.tracks?.[0],x=buf?.getChannelData(0),scale=buf?.sampleRate||0;
 for(let i=0;i<180;i++){
  const start=Math.floor((from+(to-from)*i/180)*scale),end=Math.floor((from+(to-from)*(i+1)/180)*scale);
  let peak=0;
  if(x)for(let k=start;k<end;k+=Math.max(1,Math.floor((end-start)/250)))peak=Math.max(peak,Math.abs(x[k]||0));
  else peak=.17+.32*Math.sin(i*.27)**2+.31*Math.cos(i*.77)**2+.17*Math.sin(i*.11)**2;
  const h=3+Math.min(51,peak*54);
  d+='M'+(2+i*4)+' '+(30-h/2)+'v'+h;
 }
 $('bars').setAttribute('d',d)
}
function setRange(a,b){
 if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b-a<.25||b>track.duration+.02)throw Error('Indica un inizio e una fine nel brano, per esempio 0:12 e 0:32.');
 from=a;to=Math.min(b,track.duration);
 $('from').value=clock(from,true);$('to').value=clock(to,true);$('end').textContent=clock(Math.round(to));
 $('seek').min=from;$('seek').max=to;
 const full=from===0&&Math.abs(to-track.duration)<.01;
 $('partLength').textContent=clock(to-from,true);
 $('chorus').setAttribute('aria-pressed',String(track.chorus?.from===from&&track.chorus?.to===to));
 $('center').textContent=full?'Brano intero':'Tratto · '+clock(Math.round(to-from));
 for(const btn of presets)btn.setAttribute('aria-pressed',String(full?btn.dataset.secs==='0':Math.abs(+btn.dataset.secs-(to-from))<.01));
 waveform();draw(from);syncControls()
}
$('chorus').onclick=()=>{
 if(!track.chorus)return;
 choose(track.chorus.from,track.chorus.to);
 tell('Ritornello stimato dai versi ripetuti. Puoi regolare inizio e fine nel Mixer.')
};
$('firstVerse').onclick=()=>{
 const first=track.cues.find(c=>c.line);if(first)choose(Math.min(first.t,track.duration-.25),track.duration)
};
$('allSong').onclick=()=>{
 if(source?.rec||busy||staging)return;
 choose(0,track.duration);
 if(repeat)$('loop').click();
 return play(false)
};
function mount(next){
 revokeTake('Hai cambiato brano. Accesso revocato.');
 for(const c of clips)c.el.querySelector('.useTake').hidden=true;
 clips=[];clearWhole();$('fullSong').hidden=true;
 expand(false);
 for(const el of [...$('list').children,...$('refView').children])$('oldCards').append(el);
 $('otherSessions').hidden=!$('oldCards').childElementCount;
 liveEntries=[];bookEntries=[];renderCollection();
 $('refInfo').textContent='Solo sul dispositivo. Scegli tu se condividere.';
 track=next;
 track.keyName=typeof next.keyName==='string'?next.keyName.trim().slice(0,32):'';
 $('songKey').textContent=track.keyName;
 window.DgrmBook?.mount(next);
 $('song').textContent=next.title;$('song').title=next.title;
 $('origin').textContent=(next.demo?'Demo originale':'Brano locale')+' · '+next.bpm+' BPM';
 $('base').value=next.base;$('lead').value=next.lead;
 $('guideName').textContent=next.demo?'Melodia guida':'Voce guida';$('lead').disabled=!next.demo&&!next.guide;
 $('ticks').checked=next.ticks!==false;sliders();renderLines();setRange(0,track.duration);
 if(Number.isFinite(next.from)&&Number.isFinite(next.to)&&next.from>=0&&next.to-next.from>=.25&&next.to<=track.duration+.02)setRange(next.from,next.to);
 show('mix');
}
function choose(a,b){
 if(source?.rec||staging||busy)throw Error('Termina prima la prova.');
 stop('pause');quiet();setRange(a,b);tell('Selezione pronta. Registra riparte da '+clock(from,true)+'.')
}
$('cut').onclick=()=>{try{choose(seconds($('from').value),seconds($('to').value))}catch(e){tell(e.message)}};
for(const b of presets)b.onclick=()=>{
 const span=+b.dataset.secs,d=track.duration,a=span?clamp(position,0,Math.max(0,d-span)):0;
 choose(a,span?Math.min(d,a+span):d)
};
$('loop').onclick=()=>{repeat=!repeat;$('loop').setAttribute('aria-pressed',String(repeat));tell(repeat?'L’ascolto si ripete. Ogni registrazione termina dopo una prova.':'Ripetizione disattivata.')};
$('restart').onclick=()=>{const go=!!source;stop('pause');draw(from);syncControls();if(go)play(false)};
$('seek').oninput=e=>{const t=+e.target.value;resumeSeek=resumeSeek||!!source;stop('pause');draw(t);syncControls()};
$('seek').onchange=()=>{if(resumeSeek)play(false);resumeSeek=false};
function audioContext(){
 if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
 return ctx
}
async function decode(file){
 if(!file?.size||file.size>Music.maxBytes)throw Error('Scegli un file audio da 1 byte a 120 MB.');
 let buf;
 try{buf=await audioContext().decodeAudioData(await file.arrayBuffer())}
 catch{throw Error('Il browser non legge questo audio. Prova con un MP3 o un WAV.')}
 if(buf.duration<.5||buf.duration>900)throw Error('Scegli un brano tra mezzo secondo e 15 minuti.');
 return buf
}
function picked(f){
 if(!f)return;file=f;$('chosen').textContent=f.name;
 $('more').hidden=$('lyricInput').hidden=/\.dgrm$/i.test(f.name);$('error').textContent=''
}
function dialog(edit){
 if(source?.rec||staging)return;
 if(!edit&&window.DgrmBook?.unsaved()&&!confirm('Hai appunti non salvati. Vuoi cambiare brano senza conservarli?'))return;
 stop('pause');quiet();editing=edit;file=null;
 $('entry').hidden=edit;$('more').hidden=false;$('lyricInput').hidden=false;
 $('heading').textContent=edit?'Modifica testo':'Apri un brano';
 $('apply').textContent=edit?'Applica':'Apri nello studio';$('demo').hidden=edit;
 $('text').value=edit?(track.estimated?track.cues.map(c=>c.line).join('\n'):lrc(track.cues)):'';
 $('keyName').value=edit?track.keyName:'';$('bpm').value=edit?track.bpm:120;$('error').textContent='';$('chosen').textContent='Scegli la base o un progetto';
 for(const key of ['audio','guide','wordsFile'])$(key).value='';
 $('importer').showModal()
}
$('drop').ondragover=e=>e.preventDefault();
$('drop').ondrop=e=>{e.preventDefault();picked(e.dataTransfer.files[0])};
$('audio').onchange=e=>picked(e.target.files[0]);
$('wordsFile').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 if(f.size>320000){$('error').textContent='Testo troppo lungo.';return}
 $('text').value=await f.text();$('error').textContent=''
};
$('open').onclick=()=>dialog(false);$('edit').onclick=()=>dialog(true);
$('help').onclick=()=>$('manual').showModal();
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>{if(!busy)b.closest('dialog').close()});
$('importer').oncancel=e=>{if(busy)e.preventDefault()};
$('demo').onclick=()=>{mount(demo());$('importer').close();tell('Demo pronta. Premi Ascolta per cominciare.')};
$('apply').onclick=async()=>{
 if(busy)return;
 busy=true;$('apply').disabled=$('demo').disabled=true;$('error').textContent='Preparo il brano…';
 try{
  let bpm=+$('bpm').value,keyName=$('keyName').value.trim().slice(0,32),lyrics=$('text').value;
  if(!editing&&!file)throw Error('Scegli una base o un progetto .dgrm.');
  if(!editing&&/\.dgrm$/i.test(file.name)){
   const {meta,back,lead}=await unpack(file),d=meta.demo===true;
   const tracks=d?null:[await decode(back),lead?await decode(lead):null],duration=d?36:tracks[0].duration;
   const data=parse(meta.lyrics,duration),volume=v=>Number.isFinite(v)?clamp(v,0,100):75;
   mount({keyName:meta.keyName,title:meta.title||'Il mio brano',demo:d,bpm:meta.bpm,duration,tracks,back,guide:lead,base:volume(meta.base),lead:volume(meta.lead),...data,estimated:data.estimated||meta.estimated===true,from:meta.from,to:meta.to,ticks:meta.ticks});
  }else{
   if(!Number.isFinite(bpm)||bpm<40||bpm>240)throw Error('Indica un tempo tra 40 e 240 BPM.');
   if(editing){
    const changes=parse(lyrics,track.duration);
    Object.assign(track,changes,{bpm,keyName});$('songKey').textContent=keyName;window.DgrmBook?.updated();$('origin').textContent=(track.demo?'Demo originale':'Brano locale')+' · '+bpm+' BPM';
    renderLines();draw(position);show('lyrics')
   }else{
    const back=file,guide=$('guide').files[0]||null,baseBuffer=await decode(back),duration=baseBuffer.duration;
    const data=parse(lyrics,duration),tracks=[baseBuffer,guide?await decode(guide):null];
    mount({keyName,title:back.name.replace(/\.[^.]*$/,'').slice(0,180)||'Il mio brano',demo:false,tracks,back,guide,duration,bpm,base:75,lead:guide?55:0,...data});
   }
  }
  $('importer').close();file=null;
  tell(track.estimated?'Tempi stimati. In Testo scegli Segna a tempo per sincronizzare i versi.':track.tracks?.[1]&&Math.abs(track.tracks[1].duration-track.duration)>1?'La guida ha una durata diversa. Parte insieme alla base e termina al più tardi con il brano.':'Brano pronto. Premi Ascolta oppure Registra.')
 }catch(err){$('error').textContent=err instanceof SyntaxError?'Il file di progetto è danneggiato.':err.message}
 finally{busy=false;$('apply').disabled=$('demo').disabled=false;syncControls()}
};
$('saveProject').onclick=()=>{
 const {title,bpm,base,lead,demo,estimated,cues,back,guide}=track;
 try{save(pack({title,keyName:track.keyName,bpm,base,lead,demo,estimated,lyrics:lrc(cues),from,to,ticks:$('ticks').checked},back,guide),nameOf(title)+'.dgrm');
 tell('Il progetto contiene musica, testo e impostazioni. Salva le prese WAV separatamente.')}
 catch(e){tell(e.message)}
};
$('saveLrc').onclick=()=>save(new Blob([lrc(track.cues)],{type:'text/plain;charset=utf-8'}),nameOf(track.title)+'.lrc');
function stamp(){
 if(!staging||!source||source.at===undefined||ctx.currentTime<source.at)return;
 const t=Math.max(0,ctx.currentTime-source.at+source.start-(ctx.outputLatency||0));
 if(t>=to||t-(staging.taps.at(-1)?.t??-1)<.12)return;
 staging.taps.push({t:Math.round(t*100)/100,line:staging.lines[staging.taps.length]});
 if(staging.taps.length===staging.lines.length){
  track.cues=staging.taps;track.estimated=false;staging=null;window.DgrmBook?.updated();
  stop('pause');renderLines();draw(from);syncControls();tell('Versi sincronizzati. Riascolta e salva il progetto o il testo LRC.')
 }else draw(position)
}
function cancelSync(){
 staging=null;stop('pause');renderLines();draw(from);syncControls();tell('Sincronizzazione annullata. I tempi precedenti sono rimasti invariati.')
}
$('sync').onclick=()=>{
 if(staging){cancelSync();return}
 stop('pause');setRange(0,track.duration);
 staging={lines:track.cues.filter(c=>c.line).map(c=>c.line),taps:[]};
 $('lyricHelp').textContent='Premi il pulsante arancione o la barra spaziatrice a ogni ingresso.';
 $('stamp').hidden=false;draw(0);play(false)
};
$('stamp').onclick=stamp;
document.addEventListener('keydown',e=>{
 if(e.code==='Space'&&staging&&!e.repeat&&!$('manual').open){e.preventDefault();stamp()}
});
// Accesso limitato alla sola presa scelta. Nessuna lettura di progetto o microfono.
let activeTake=null,grantNumber=0;
function revokeTake(reason='Accesso revocato.'){
 const grant=activeTake;if(!grant)return;
 activeTake=null;clearTimeout(grant.timer);grant.controller.abort();
 grant.button.textContent='Voce per ChatGPT';grant.button.setAttribute('aria-pressed','false');
 grant.status.textContent=reason
}
async function allowTake(owner,blob,info,button,status){
 if(busy||source?.rec||staging)return;
 if(activeTake?.owner===owner){revokeTake();return}
 revokeTake('Hai scelto un’altra presa.');
 const controller=new AbortController(),expires=Date.now()+600000;
 const grant=activeTake={owner,button,status,controller,expires};
 const available=()=>{
  if(activeTake!==grant||controller.signal.aborted||Date.now()>=expires)throw Error('Condivisione scaduta o revocata.')
 };
 const tool={
  name:'dgrm_presa_condivisa_'+(++grantNumber),title:'Ascolta la presa scelta dal cantante',
  description:'Leggi le misure locali o il WAV mono della sola presa autorizzata per 10 minuti. Per il WAV concatena i blocchi decodificati da base64. Nessun accesso ad altri dati.',
  inputSchema:{type:'object',properties:{azione:{type:'string',enum:['analisi','wav']},daByte:{type:'integer',minimum:0},lunghezza:{type:'integer',minimum:1,maximum:196608}},required:['azione'],additionalProperties:false},
  async execute(input){
   available();
   if(!input||typeof input!=='object'||Object.keys(input).some(k=>!['azione','daByte','lunghezza'].includes(k)))throw Error('Richiesta non valida.');
   if(input.azione==='analisi'){
    status.textContent='L’agente ha richiesto l’analisi. Puoi revocare l’accesso.';
    return {...info,formato:'audio/wav',byte:blob.size,scadenza:expires}
   }
   const {daByte=0,lunghezza=24576}=input;
   if(input.azione!=='wav'||!Number.isSafeInteger(daByte)||daByte<0||daByte>=blob.size||!Number.isSafeInteger(lunghezza)||lunghezza<1||lunghezza>196608)
    throw Error('Intervallo audio non valido.');
   const bytes=new Uint8Array(await blob.slice(daByte,daByte+lunghezza).arrayBuffer());
   available();
   let data='';
   for(let j=0;j<bytes.length;j+=8192)data+=String.fromCharCode(...bytes.subarray(j,j+8192));
   status.textContent='L’agente ha richiesto l’audio della presa. Puoi revocare l’accesso.';
   return {formato:'audio/wav',totale:blob.size,daByte,prossimo:daByte+bytes.length,base64:btoa(data)}
  }
 };
 button.textContent='Revoca accesso';button.setAttribute('aria-pressed','true');
 status.textContent='Preparo la condivisione…';
 grant.timer=setTimeout(()=>{if(activeTake===grant)revokeTake('I 10 minuti sono terminati. Puoi condividere di nuovo.')},600000);
 try{
  await document.modelContext.registerTool(tool,{signal:controller.signal});
  if(activeTake===grant)status.textContent='Presa disponibile per 10 minuti. Lascia aperta la pagina e scrivi «ascolta» nella chat. Nessun invio automatico.'
 }catch{
  if(activeTake===grant)revokeTake('Accesso non disponibile. Salva Voce WAV e allegalo in chat.')
 }
}
window.addEventListener('pagehide',()=>revokeTake());
function voiceCard(el,blob,report,info,filename){
 const button=el.querySelector('.agentTake'),status=el.querySelector('.takeStatus'),share=el.querySelector('.nativeTake');
 const compatible=typeof document.modelContext?.registerTool==='function';
 const details=el.querySelector('.voiceData'),summary=el.querySelector('.takeSummary');
 const pitch=report.zona?'Zona vocale '+report.zona.join(' – '):'Estensione incerta';
 const lag=report.scartoMs;
 const rhythm=info.riferimento?'Voce senza guida':lag==null?'Ritmo non confrontabile':Math.abs(lag)<40?'Ritmo vicino alla guida':Math.abs(lag)+' ms circa '+(lag<0?'in anticipo':'in ritardo')+' sulla guida';
 const rows=[pitch,report.notaCentrale?'Nota centrale '+report.notaCentrale:'',rhythm,'Picco '+report.piccoDb+' dBFS',
   report.centroSpettraleHz?'Centro spettrale '+report.centroSpettraleHz+' Hz (80–5000 Hz)':''];
 summary.textContent=(report.notaCentrale?'Nota centrale '+report.notaCentrale+' · ':'')+'Picco '+report.piccoDb+' dBFS';
 details.textContent=rows.filter(Boolean).join(' · ');
 el.querySelector('.voiceTip').textContent=report.consiglio;
 const hint=el.querySelector('.grantHint');
 let file;
 try{if(navigator.canShare&&navigator.share){
   const f=new File([blob],filename,{type:'audio/wav'});
   if(navigator.canShare({files:[f]}))file=f
 }}catch{}
 share.hidden=!file||!compatible;
 const native=async()=>{
  if(!file){el.querySelector('.dryFile').click();status.textContent='Allega il WAV nella tua chat e premi Invia.';return}
  try{await navigator.share({files:[file]});status.textContent='Controlla nella destinazione che hai scelto.'}
  catch(e){status.textContent=e.name==='AbortError'?'Condivisione annullata.':'Salva il WAV della voce e allegalo nella chat.'}
 };
 share.onclick=native;
 button.onclick=compatible?()=>allowTake(el,blob,info,button,status):native;
 hint.textContent=compatible?'Il pulsante rende voce e analisi accessibili agli agenti collegati a questa scheda per 10 minuti.':
   file?'Scegli ChatGPT o il tuo agente nel menu di condivisione.':'Qui il pulsante scarica la voce da allegare alla chat.';
 const copy=el.querySelector('.copyVoice');
 copy.onclick=async()=>{
  const prompt=info.riferimento?'Ascolta il mio canto se hai accesso al WAV. Indica dove si sentono meglio attacchi, vocali e dinamica. Suggerisci un esercizio originale e una direzione vocale per Suno che conservi il mio fraseggio. Distingui le stime dall’ascolto. ':'Aiutami a migliorare questa presa mantenendo timbro e fraseggio. '+info.bpm+' BPM · ';
  const text=prompt+info.durata+' s. Stime locali. '+details.textContent+'. '+report.consiglio;
  try{await navigator.clipboard.writeText(text);copy.textContent='Copiato';setTimeout(()=>copy.textContent='Copia analisi',2500)}
  catch{const box=el.querySelector('.copyFallback');box.value=text;box.hidden=false;box.focus();box.select()}
 }
}
function clearWhole(){
 if(whole){whole.discard();whole=null}
 $('compilation').replaceChildren()
}
function selectedLayout(){
 const rate=ctx.sampleRate;
 return Music.layout(clips.filter(c=>c.box.checked),rate,Math.round(track.duration*rate))
}
function updateWhole(){
 clearWhole();
 $('fullSong').hidden=!clips.length;
 const {clips:selected,merged,covered,rate,length}=selectedLayout();
 $('listenMix').disabled=!covered||busy||!!source?.rec||!!staging;
 $('coverage').textContent=!covered?'Spunta almeno una presa di questo brano.':
  selected.length+(selected.length===1?' presa':' prese')+' · '+(covered===length?'Brano completo':clock(covered/rate,true)+' su '+clock(track.duration,true)+' registrati');
 $('ranges').textContent=merged.map(([a,b])=>clock(a/rate,true)+' – '+clock(b/rate,true)).join('  ·  ');
 $('parts').hidden=!covered
}
$('listenMix').onclick=()=>{
 if(source?.rec||busy||staging)return;
 stop('pause');quiet();
 const plan=selectedLayout();if(!plan.covered)return;
 try{
  const selected=clips.filter(c=>c.box.checked);
  const one=selected.length===1&&plan.covered===plan.length&&selected[0].volume===track.base/100&&selected[0].mixURL;
  if(!one&&!whole){
   const raw=Music.assemble(plan);
   whole=createTake({composite:true,ranges:plan.merged,raw,start:0,title:track.title,back:track.tracks[0],guide:track.tracks[1],volume:track.base/100},track.duration);
  }
  const current=one?selected[0]:whole;
  if(!current?.mixURL){clearWhole();tell('Mix intero non disponibile. Riascolta le singole prese.');return}
  const player=current.el.querySelector('audio');
  current.el.querySelector('.blend').click();player.currentTime=0;
  player.play().catch(()=>tell('Premi Play sul lettore del mix.'));
  tell('Ascolti la tua voce sulla base intera, senza la guida.')
 }catch{clearWhole();tell('Memoria insufficiente per il mix intero. Salva i WAV delle singole prese.')}
};
function createTake(s,t){
 const rate=ctx.sampleRate,n=Math.min(s.raw.length,Math.round(t*rate));
 const dry=s.composite?s.raw:s.raw.slice(0,n);let peak=0;for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(dry[i]));
 if(!n||peak<.00005){
  tell('Non sento il microfono. Controlla la sorgente audio e riprova.');
  if(s.solo)$('refInfo').textContent=$('status').textContent;
  return
 }
 const id=s.reference?'memo-'+(++referenceCount):s.composite?'intero':++number,name=nameOf(s.title)+'-'+id;
 const el=document.createElement('article');el.className='take';
 el.innerHTML=`<h3></h3><small class="takeSpan"></small>
 <label class="check useTake" hidden><input type="checkbox" class="composeCheck"> Usa nel brano</label>
 <div class="row switches"><button class="small blend" aria-pressed="true">Con la base</button><button class="small dry" aria-pressed="false">Solo voce</button></div>
 <audio controls preload="metadata" aria-label="Riascolta la presa"></audio>
 <button class="blue agentTake" aria-pressed="false"><svg aria-hidden="true"><use href="#i-talk"/></svg>Voce per ChatGPT</button>
 <small class="grantHint"></small><p class="takeStatus" role="status"></p>
 <details class="voiceStats"><summary class="takeSummary"></summary><p class="voiceData"></p>
 <small>Stime indicative. Il centro spettrale descrive la distribuzione del suono e dipende anche dal microfono. Lo scarto può includere la latenza.</small>
 <button class="small copyVoice">Copia analisi</button><textarea hidden readonly class="copyFallback" aria-label="Analisi da copiare"></textarea></details>
 <p class="voiceTip"></p>
 <div class="row takeFiles"><a class="download dryFile">Voce WAV</a><a class="download mixFile">Mix WAV</a><button class="small nativeTake" hidden>Condividi WAV</button><button class="quiet small remove">Rimuovi</button></div>`;
 el.querySelector('h3').textContent=s.reference?'Riferimento '+referenceCount+' · '+clock(t,true):s.composite?'Mix intero · '+s.title:(s.imported?'Voce importata ':s.demoTake?'Esempio ':'Presa ')+id+' · '+s.title;
 el.querySelector('.takeSpan').textContent=s.reference?(s.starts?.length>1?'Inizi dei memo · '+s.starts.map(v=>clock(v,true)).join(' · '):s.imported?'Memo importato':'Canto a cappella'):clock(s.start,true)+' – '+clock(s.start+t,true)+(s.demoTake?' · Melodia sintetica':'');
 const raw=wav(dry,rate),voice=url(raw),a=el.querySelector('.dryFile');
 a.href=voice;a.download=name+'-voce.wav';
 if(!s.imported&&!s.demoTake&&!s.composite)saved.add(id);
 a.onclick=()=>saved.delete(id);
 const report=Music.analyzeVoice(dry,rate,s.guide,s.start);
 if(s.reference&&report.consiglio.startsWith('Confronta il mix'))report.consiglio='Ascolta il riferimento. Condividi solo materiale tuo o autorizzato.';
 let mixURL;
 if(!s.reference)try{mixURL=url(Music.voiceMix(dry,rate,s.back,s.start,s.volume,report))}catch{mixURL=null}
 const mixLink=el.querySelector('.mixFile');
 mixLink.hidden=!mixURL;mixLink.href=mixURL||'';mixLink.download=name+'-mix.wav';
 const audio=el.querySelector('audio'),mixButton=el.querySelector('.blend'),dryButton=el.querySelector('.dry');
 mixButton.disabled=!mixURL;
 const switchTo=mix=>{
  if(source?.rec||staging)return;
  const wasPlaying=!!audio.src&&!audio.paused,time=audio.currentTime||0;
  audio.src=mix&&mixURL?mixURL:voice;
  if(time>0&&time<t-.05)audio.currentTime=time;
  mixButton.setAttribute('aria-pressed',String(mix));dryButton.setAttribute('aria-pressed',String(!mix));
  if(wasPlaying)audio.play().catch(()=>{})
 };
 audio.src=mixURL||voice;
 if(!mixURL){mixButton.setAttribute('aria-pressed','false');dryButton.setAttribute('aria-pressed','true')}
 mixButton.onclick=()=>switchTo(true);dryButton.onclick=()=>switchTo(false);
 const metadata=s.reference?{riferimento:true,iniziMemo:s.starts||[0]}:{bpm:s.demoTake?120:Number(track.bpm),inizio:s.start};
 voiceCard(el,raw,report,{...report,...metadata,campionamento:rate,esempio:!!s.demoTake},a.download);
 let entry;
 if(!s.demoTake&&!s.composite){
  const ref=!!s.reference,asset=s.asset;
  const title=bookEntries.find(b=>b.asset===asset&&b.ref===ref)?.title||
   (ref?'Riferimento '+referenceCount:'Presa '+id);
  entry={el,voice,dry,asset,ref,title,start:ref?null:s.start,duration:dry.length/rate};
  liveEntries.unshift(entry);
  el.querySelector('h3').textContent=title+' · '+clock(entry.duration,true);
  renderCollection()
 }
 if(!s.demoTake)window.DgrmBook?.take(el,dry,rate,name,s.reference?undefined:s.start,s.fromBook,s.ranges,entry);
 const discard=()=>{
  if(activeTake?.owner===el)revokeTake();
  el.querySelectorAll('audio').forEach(p=>p.pause());release(voice);release(mixURL);
  el.dispatchEvent?.(new Event('discard'));saved.delete(id);el.remove()
 };
 const remove=el.querySelector('.remove');
 if(s.composite){
  remove.hidden=true;
  mixLink.textContent='Mix intero WAV';a.textContent='Voce intera WAV';
  $('compilation').append(el);
  return {el,mixURL,discard}
 }
 if(s.reference){
  el.querySelector('.switches').hidden=true;
  el.querySelector('.copyVoice').textContent='Copia richiesta per ChatGPT';
 }else if(!s.demoTake){
  const box=el.querySelector('.composeCheck');
  el.querySelector('.useTake').hidden=false;
  box.checked=!s.preview;box.onchange=updateWhole;
  clips.push({el,box,dry,start:s.start,volume:s.volume,mixURL});
  updateWhole()
 }
 remove.onclick=()=>{
  if(remove.textContent!=='Conferma'){remove.textContent='Conferma';setTimeout(()=>{remove.textContent='Rimuovi'},4500);return}
  if(clips.some(c=>c.el===el)){clips=clips.filter(c=>c.el!==el);updateWhole()}
  discard();
  liveEntries=liveEntries.filter(item=>item.el!==el);renderCollection();
  $('otherSessions').hidden=!$('oldCards').childElementCount;
  if(s.reference)$('refInfo').textContent='Riferimento rimosso dalla sessione.'
 };
 expand(false);
 if(s.reference){
  $('refView').prepend(el);show('voiceRoom');$('voiceRoom').scrollTop=0;
  $('refInfo').textContent='Riascolta la voce. Il brano e le prese restano separati.';
  tell(s.fromBook?'Voce aperta dal Quaderno. La base e il mix restano invariati.':'Riferimento pronto. Per conservarlo scegli Voce WAV o Nel quaderno.');
  el.scrollIntoView?.({block:'nearest',behavior:'smooth'});return
 }
 $('list').prepend(el);$('list').scrollTop=0;$('takes').scrollTop=0;
 show('takes');tell(s.preview?'Solo anteprima. Spunta Usa nel brano per aggiungere la presa al mix.':!mixURL?'Mix non disponibile. Salva la voce WAV.':s.demoTake?'Esempio strumentale. Il microfono è spento.':'Mix pronto. Puoi passare alla voce sola mentre ascolti.');$('takes').scrollIntoView?.({block:'nearest',behavior:'smooth'})
}
function stop(reason='stop'){
 const s=source;if(!s)return;source=null;clearTimeout(s.timer);cancelAnimationFrame(s.animation);
 stopMic(s.stream);if(s.proc)s.proc.onaudioprocess=null;
 for(const n of s.nodes){try{n.stop?.()}catch{}try{n.disconnect()}catch{}}
 const t=s.at===undefined?0:reason==='end'?s.length:clamp(ctx.currentTime-s.at,0,s.length);
 if(reason==='end'&&staging){staging=null;renderLines();tell('Mancava qualche verso. Riprova da Segna a tempo.')}
 draw(s.solo?s.previous:reason==='end'||s.rec?from:s.start+t);syncControls();
 if(s.solo)$('refInfo').textContent='Microfono spento. Premi Registra a cappella per riprovare.';
 if(reason==='abort')return;
 if(s.rec){
   if(s.raw&&t>.35)createTake(s,t);else tell('Prova interrotta. Premi Registra quando sei pronto.')
 }else if(reason==='end'&&!s.sync&&repeat)play(false);
 else if(reason==='end'&&!s.sync)tell('Fine della parte. Puoi registrare o riascoltare.')
}
function setupMic(s){
 const rate=ctx.sampleRate,input=ctx.createMediaStreamSource(s.stream),node=s.proc=ctx.createScriptProcessor(1024,1,1);
 s.raw=new Float32Array(Math.ceil(s.length*rate));s.nodes.push(input,node);
 const mic=s.stream.getAudioTracks()[0];
 const lag=clamp((ctx.baseLatency||0)+(ctx.outputLatency||0)+(mic?.getSettings?.().latency||0),0,.22);
 node.onaudioprocess=e=>{
  e.outputBuffer.getChannelData(0).fill(0);
  if(source!==s||s.at===undefined)return;
  const x=e.inputBuffer.getChannelData(0),block=x.length/rate;
  const time=Number.isFinite(e.playbackTime)&&e.playbackTime>0?e.playbackTime-2*block:ctx.currentTime-block;
  const offset=Math.round((time-s.at-lag)*rate);
  let pk=0;for(let i=0;i<x.length;i++){if(offset+i>=0&&offset+i<s.raw.length)s.raw[offset+i]=x[i];pk=Math.max(pk,Math.abs(x[i]))}
  const signal=$('level').firstElementChild;signal.style.width=Math.min(100,148*Math.sqrt(pk))+'%';signal.style.background=pk>.975?'#fa5143':'#abdf9c';
 };
 input.connect(node);node.connect(ctx.destination);
 mic.onended=()=>{if(source===s)stop()}
}
function countIn(s,beat){
 for(let k=4;k>0;k--){
  const begin=s.at-k*beat,o=ctx.createOscillator(),g=ctx.createGain();s.nodes.push(o,g);o.frequency.value=k===4?1150:800;
  g.gain.setValueAtTime(.0001,begin);g.gain.linearRampToValueAtTime(.13,begin+.002);g.gain.exponentialRampToValueAtTime(.0001,begin+.084);
  o.connect(g);g.connect(ctx.destination);o.start(begin);o.stop(begin+.09)
 }
}
async function play(rec,lesson=false,solo=false){
 if(solo&&(!rec||lesson))return;
 if(source||busy||rec&&staging)return;
 if(rec)revokeTake('Nuova registrazione. Accesso revocato.');
 const part=lesson&&!rec&&!staging?Music.example(track.cues,from,to):null;
 if(lesson&&!part)return;
 quiet();const start=part?part.first:rec||position>=to-.025?from:position;
 const s=source={rec,lesson,start,length:to-start,sync:!!staging,gain:{},nodes:[],title:track.title,volume:track.base/100};
 if(solo)Object.assign(s,{solo:true,reference:true,previous:position,start:0,length:120,title:'Voce'});
 syncControls();tell(rec?'Autorizza il microfono per registrare.':'Preparo la musica…');
 try{
  await audioContext().resume();if(source!==s)return;
  if(!solo){
   if(!track.tracks){track.tracks=Music.demo(ctx);waveform()}
   s.back=track.tracks[0];s.guide=track.tracks[1];
  }
  if(rec){
   if(!navigator.mediaDevices?.getUserMedia||!ctx.createScriptProcessor)throw Error('mic');
   s.stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:1}});
   if(source!==s){stopMic(s.stream);return}
   setupMic(s)
  }
  if(solo){
   s.at=ctx.currentTime+3;syncControls();
   let last='';
   const pulse=()=>{
    if(source!==s)return;
    const time=ctx.currentTime-s.at;
    if(time>=s.length+.29){stop('end');return}
    const label=time<0?'Entra tra '+Math.ceil(-time)+' s':'Stop · '+clock(Math.min(s.length,time))+' / 2:00';
    if(last!==label){
     last=label;$('soloText').textContent=label;
     $('refInfo').textContent=time<0?'Preparati in silenzio. Solo microfono.':time<15?'Canta liberamente. Per Voices servono almeno 15 secondi.':'Premi Stop quando vuoi finire.';
     tell('A cappella · '+label)
    }
    s.animation=requestAnimationFrame(pulse)
   };
   s.timer=setTimeout(()=>{if(source===s)stop('end')},(s.length+3.68)*1000);pulse();return
  }
  const beat=60/track.bpm,pre=part||rec&&$('ticks').checked?4*beat:0;
  const firstAt=ctx.currentTime+.12,exampleLength=part?Math.min(part.until,track.tracks[1]?.duration||0)-start:0;
  if(part&&exampleLength<.1)throw Error('guide');
  s.at=firstAt+exampleLength+pre;
  track.tracks.forEach((buffer,i)=>{
   if(!buffer||s.start>=buffer.duration)return;
   if(part){
    const cue=ctx.createBufferSource(),level=ctx.createGain();
    s.nodes.push(cue,level);cue.buffer=buffer;
    const volume=i ? .86 : Math.min(.36,track.base/100);
    level.gain.setValueAtTime(volume,firstAt);
    level.gain.setValueAtTime(volume,firstAt+exampleLength-.06);
    level.gain.linearRampToValueAtTime(0,firstAt+exampleLength);
    cue.connect(level);level.connect(ctx.destination);cue.start(firstAt,start,exampleLength)
   }
   const channel=i?'lead':'base',a=ctx.createBufferSource(),g=s.gain[channel]=ctx.createGain();
   s.nodes.push(a,g);a.buffer=buffer;g.gain.value=track[channel]/100;
   a.connect(g);g.connect(ctx.destination);a.start(s.at,start,Math.min(s.length,buffer.duration-start));
  });
  if(pre)countIn(s,beat);
  syncControls();
  tell(part?'Ascolta la guida. Dopo quattro battiti canta sulla base. Il microfono è spento.':rec?'Canta in cuffia. Stop salva la prova nella scheda Prese.':staging?'Premi Segna il verso quando entra la frase.':'Puoi regolare il mixer mentre ascolti. Registra riparte dall’inizio della selezione.');
  let phase='';
  const tick=()=>{
   if(source!==s)return;
   const t=ctx.currentTime-s.at;
   if(part){
    const step=t< -pre?'Esempio':t<0?'Preparati':'Tocca a te';
    if(step!==phase){phase=step;$('state').textContent=step}
   }
   if(part&&t< -pre)draw(start+Math.max(0,ctx.currentTime-firstAt));
   else draw(start+Math.max(0,t),Math.min(pre,Math.max(0,-t)));
   if(t>=s.length+(rec ? .29 : .01))stop('end');else s.animation=requestAnimationFrame(tick)
  };
  s.timer=setTimeout(()=>{if(source===s)stop('end')},(exampleLength+pre+s.length+.68)*1000);tick()
 }catch(err){
  if(source!==s)return;
  if(staging){staging=null;renderLines()}
  stop('abort');tell(rec?'Microfono non disponibile. Apri la pagina in Safari o Chrome, consenti il microfono e riprova.':'Non riesco ad avviare l’audio. Riprova nel browser aggiornato.');
  if(solo)$('refInfo').textContent=$('status').textContent
 }
}
$('example').onclick=()=>{const was=source?.lesson;if(source?.rec||busy||staging)return;stop('pause');if(was){draw(from);syncControls();tell('Prova interrotta.')}else play(false,true)};
$('play').onclick=()=>source?stop('pause'):play(false);
$('rec').onclick=()=>{if(source?.rec)stop();else{stop('pause');play(true)}};
$('soloRec').onclick=()=>{
 if(source?.solo){stop();return}
 if(source?.rec||busy||staging)return;
 stop('pause');$('refInfo').textContent='Attendo il microfono. Ferma eventuale musica esterna.';
 return play(true,false,true)
};
document.addEventListener('play',e=>{
 if(e.target.tagName!=='AUDIO')return;
 if(source?.rec||staging){e.target.pause();return}
 stop('pause');document.querySelectorAll('audio').forEach(x=>{if(x!==e.target)x.pause()})
},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&source?.rec)stop()});
window.addEventListener('beforeunload',event=>{if(saved.size||source?.rec){event.preventDefault();event.returnValue=''}});
window.addEventListener('pagehide',()=>{stop('abort');quiet()});
mount(demo());

// Il link può contenere solo una proposta dello studio e numeri del mixer.
// Il testo libero passa solo dagli appunti, mai dall'indirizzo della pagina.
(()=>{
 const modal=$('coach'),field=$('request'),link=$('chatGo'),home='https://chatgpt.com/';
 const goals={
  natural:{level:20,text:'Voglio cantare con la mia voce. Come passo dal parlato al canto senza imitare la guida?'},
  timing:{level:55,text:'Voglio entrare a tempo. Dammi un esercizio sulla base con quattro battiti di preparazione.'},
  suno:{level:0,text:'Voglio usare la mia voce in Suno. Come registro in cuffia e controllo il WAV della sola voce?'}
 };
 let plan,customDraft='';
 const message=text=>$('coachMessage').textContent=text;
 function render(){
  const ready=!!field.value.trim(),preset=!!plan&&field.value===plan.text;
  for(const id of Object.keys(goals))$(id).setAttribute('aria-pressed',String(preset&&plan.id===id));
  $('coachCopy').disabled=!ready;
  link.setAttribute('aria-disabled',String(!ready));
  if(ready)link.href=preset?home+'?q='+encodeURIComponent(plan.text):home;
  else link.removeAttribute('href');
  $('chatLabel').textContent=preset?'Apri in ChatGPT':'Copia e apri ChatGPT';
  $('coachPrivacy').textContent=preset?
   'Il link invia a ChatGPT solo la richiesta visibile e può avviare la chat. Audio e Quaderno restano qui. Per la chat già aperta usa Copia.':
   'Incolla la richiesta in ChatGPT quando sei pronto. Il tuo testo resta fuori dal link. Audio e Quaderno restano qui.';
  $('localPlan').hidden=!preset;
  message('')
 }
 function selectGoal(id){
  const goal=goals[id],hasGuide=!$('lead').disabled;
  const span=id==='suno'?Math.min(track.duration,clamp(to-from,15,240)):to-from;
  const start=Math.min(from,track.duration-span),end=Math.min(track.duration,start+span);
  const range=clock(start,true)+' – '+clock(end,true);
  const guide=!hasGuide?'senza guida separata':goal.level===0?'guida spenta':'guida al '+goal.level+'%';
  const context='DGRM Karaoke · '+range+' · '+Number(track.bpm)+' BPM · '+guide;
  const short=id==='suno'&&span<15;
  plan={id,start,end,level:goal.level,text:goal.text+'\n'+context+(short?'\nLa base dura meno di 15 secondi.':'')};
  field.value=plan.text;
  $('planInfo').textContent=short?'Per Voce per Suno serve una base di almeno 15 secondi.':range+' · '+guide+' · 4 battiti';
  $('prepareHere').disabled=short;
  render()
 }
 function openCoach(){
  if(source?.rec||busy||staging||document.querySelector('dialog[open]'))return;
  expand(false);stop('pause');quiet();customDraft='';selectGoal('natural');modal.showModal()
 }
 $('ask').onclick=openCoach;
 $('ownMemo').onclick=()=>{
  if(source||busy||staging)return;
  modal.close();show('voiceRoom');$('references').scrollIntoView?.({block:'nearest'});$('memoFiles').focus()
 };
 for(const id of Object.keys(goals))$(id).onclick=()=>selectGoal(id);
 $('speakOwn').onclick=()=>{
  plan=null;field.value=customDraft;render();field.focus();field.select()
 };
 field.oninput=()=>{if(field.value!==plan?.text)customDraft=field.value;render()};
 modal.addEventListener('close',()=>{plan=null;customDraft='';field.value='';link.removeAttribute('href');message('')});
 async function copyRequest(){
  const text=field.value;if(!text.trim())return;
  try{
   await navigator.clipboard.writeText(text);
   if(modal.open&&field.value===text)message('Copiato. Incolla la richiesta nella chat che preferisci.')
  }catch{
   if(!modal.open||field.value!==text)return;
   field.focus();field.select();message('Copia il testo selezionato e incollalo nella chat.')
  }
 }
 $('coachCopy').onclick=copyRequest;
 link.onclick=e=>{
  if(!field.value.trim()){e.preventDefault();return}
  if(field.value!==plan?.text){
   link.href=home;
   if(!navigator.clipboard?.writeText){e.preventDefault();copyRequest();return}
   copyRequest()
  }else message('Se la chat si apre vuota, usa Copia e incolla la richiesta.')
 };
 $('prepareHere').onclick=()=>{
  if(!plan||field.value!==plan.text||$('prepareHere').disabled||source||staging||busy)return;
  const {start,end,level,id}=plan;
  choose(start,end);$('ticks').checked=true;
  if(!$('lead').disabled){$('lead').value=level;sliders()}
  modal.close();show('mix');
  tell(id==='suno'?'Metti le cuffie e premi Registra. Poi scegli Prese → Voce per Suno.':
    'Prova pronta. Premi Registra e segui i quattro battiti prima di cantare.');
  $('rec').focus()
 };
 function openFromLink(){
  if(source||busy||staging)return;
  const hash=window.location?.hash||'';
  if(hash==='#chatgpt'){openCoach();return}
  if(!/^#voce(?:\?|$)/.test(hash)||document.querySelector('dialog[open]'))return;
  const fields=new URLSearchParams(hash.slice(6)),term=(fields.get('brano')||'').trim().slice(0,160);
  expand(false);show('voiceRoom');
  if(term&&listeningURL(term)){
   $('listenTitle').value=term;$('listenTitle').oninput();$('inspiration').open=true
  }
  const id={ritmo:'attack',vocali:'sustain',dinamica:'soft'}[fields.get('prova')];
  if(typeof id==='string'){$('inspiration').open=true;$(id).click()}
  $('references').scrollIntoView?.({block:'nearest'})
 }
 window.addEventListener('hashchange',openFromLink);
 if(document.readyState==='loading'||document.readyState==='interactive'){
  document.addEventListener('DOMContentLoaded',()=>Promise.resolve(window.DgrmBook?.ready).then(openFromLink),{once:true})
 }else if(window.location?.hash?.startsWith('#voce'))Promise.resolve().then(openFromLink);
 else openFromLink()
})();

// Lo strumento di preparazione è separato dalla condivisione temporanea di una presa.
let toolsLife;
function register(){
 if(typeof document.modelContext?.registerTool!=='function'||toolsLife)return;
 toolsLife=new AbortController();
 const tool={
  name:'dgrm_prepara_prova',title:'Prepara una parte da cantare',
  description:'Seleziona in secondi un tratto del brano aperto e imposta il volume della guida, senza riprodurre o registrare.',
  inputSchema:{type:'object',properties:{inizio:{type:'number',minimum:0},fine:{type:'number',exclusiveMinimum:0},guida:{type:'integer',minimum:0,maximum:100}},required:['inizio','fine'],additionalProperties:false},
  execute(input){
   const {inizio,fine,guida}=input||{};
   if(source||busy||staging||document.querySelector('dialog[open]'))throw Error('Termina prima l’operazione corrente.');
   if(!input||Object.keys(input).some(k=>!['inizio','fine','guida'].includes(k))||![inizio,fine].every(Number.isFinite)||inizio<0||fine>track.duration||fine-inizio<.25)throw Error('Intervallo non valido.');
   if(guida!==undefined&&(!Number.isInteger(guida)||guida<0||guida>100))throw Error('Volume non valido.');
   choose(inizio,fine);show('mix');
   if(guida!==undefined&&!$('lead').disabled){$('lead').value=guida;sliders()}
   return {inizio:from,fine:to,guida:track.lead}
  }
 };
 try{Promise.resolve(document.modelContext.registerTool(tool,{signal:toolsLife.signal})).catch(()=>{})}catch{}
}
window.addEventListener('pagehide',()=>{toolsLife?.abort();toolsLife=null});window.addEventListener('pageshow',register);register();

// Solo un link esterno. Il titolo non entra nel progetto, nelle analisi o nei dati per gli agenti.
function listeningURL(text){
 const term=text.trim();
 if(!term)return 'https://open.spotify.com/search';
 const match=/^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]{22})\/?(?:[?#].*)?$/.exec(term);
 if(match)return 'https://open.spotify.com/track/'+match[1];
 if(/^[a-z][a-z\d+.-]*:|^\/\//i.test(term))return '';
 return 'https://open.spotify.com/search/'+encodeURIComponent(term)
}
$('listenTitle').oninput=()=>{
 const a=$('openListening'),dest=listeningURL($('listenTitle').value);
 if(dest)a.href=dest;else a.removeAttribute('href');
 a.textContent=!dest?'Usa un titolo o un link Spotify valido':dest.includes('/track/')?'Apri brano su Spotify':'Cerca su Spotify'
};
$('openListening').onclick=e=>{
 if(source?.rec||busy||staging||!listeningURL($('listenTitle').value)){e.preventDefault();return}
 stop('pause');quiet()
};
const practices={
 attack:$('exercise').textContent,
 sustain:'Canta una frase tua con una melodia nuova. Allunga una vocale e lascia cadere la parola finale verso il parlato. Ripeti tre volte.',
 soft:'Canta una frase tua piano. Ripetila con più energia, poi torna al volume iniziale senza forzare.'
};
for(const id of Object.keys(practices))$(id).onclick=()=>{
 $('exercise').textContent=practices[id];
 for(const key of Object.keys(practices))$(key).setAttribute('aria-pressed',String(key===id))
};
function mono(input,count=input.length){
 const raw=input.getChannelData(0).slice(0,count);
 if(input.numberOfChannels>1){
  const right=input.getChannelData(1);
  for(let i=0;i<raw.length;i++)raw[i]=(raw[i]+right[i])*.5
 }
 return raw
}
async function useMemos(files,fromBook=false,asset){
 if(source?.rec||busy||staging||!files.length)return;
 stop('pause');quiet();busy=true;syncControls();show('voiceRoom');
 try{
  if(files.length>8||files.reduce((sum,f)=>sum+f.size,0)>Music.maxBytes)throw Error('Scegli al massimo 8 memo e 120 MB in totale.');
  const parts=[],rate=audioContext().sampleRate;
  let length=0;
  for(const file of files){
   $('refInfo').textContent='Preparo il memo '+(parts.length+1)+' di '+files.length+'…';
   const input=await decode(file);
   length+=input.duration+(parts.length ? .35 : 0);
   if(length>900)throw Error('Scegli fino a 15 minuti di memo complessivi.');
   parts.push(mono(input))
  }
  const {samples,starts}=Music.joinMemos(parts,rate);
  createTake({reference:true,imported:true,fromBook,asset,raw:samples,starts,title:'Voce',start:0},samples.length/rate)
 }catch(err){$('refInfo').textContent=err.message||'Riprova con un memo WAV.'}
 finally{busy=false;syncControls()}
}
$('memoFiles').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';return useMemos(files)};
// Importazione locale di un canto già registrato. La demo non utilizza il brano dell’utente.
async function useExistingVoice(file,storedStart,asset,preview=false){
 if(source?.rec||busy||staging)return;
 stop('pause');quiet();busy=true;syncControls();tell('Preparo l’ascolto…');
 try{
  const c=audioContext();
  if(!file){
   const [back,melody]=Music.demo(c);
   const raw=melody.getChannelData(0).slice(4*c.sampleRate,12*c.sampleRate);
   createTake({raw,start:4,back,title:'Fuori orario',volume:.7,demoTake:true},8);
   return
  }
  const input=await decode(file),rate=c.sampleRate;
  if(!track.tracks)track.tracks=Music.demo(c);
  const fromBook=Number.isFinite(storedStart),start=fromBook?storedStart:from;
  if(start<0||start>=track.duration)throw Error('Punto di partenza fuori dal brano.');
  const duration=Math.min(input.duration,(fromBook?track.duration:to)-start);
  if(duration<.35)throw Error('Scegli una parte di almeno mezzo secondo.');
  const raw=mono(input,Math.round(duration*rate));
  createTake({raw,start,back:track.tracks[0],guide:track.tracks[1],title:track.title,volume:track.base/100,imported:true,fromBook,asset,preview},duration);
  if(input.duration>duration+.02)tell('Ho usato i primi '+clock(duration,true)+' della voce. Il file originale resta intatto.')
 }catch(err){tell(err.message||'Audio non disponibile. Riprova con un WAV.')}
 finally{busy=false;syncControls()}
}
$('voiceImport').onchange=e=>{const f=e.target.files[0];e.target.value='';if(f)useExistingVoice(f)};
$('hearDemo').onclick=()=>useExistingVoice(null);

// Il quaderno elenca le registrazioni salvate senza aggiungerle al mix.
function collection(){
 return liveEntries.concat(bookEntries.filter(b=>!liveEntries.some(e=>e.asset===b.asset&&e.ref===b.ref)))
}
function renderCollection(){
 const pool=collection(),refs=pool.filter(e=>e.ref),takes=pool.filter(e=>!e.ref);
 $('voiceCount').textContent=String(refs.length);$('count').textContent=String(takes.length);
 $('aboutTakes').textContent=takes.length?'Spunta le prese da usare nel mix. Salva quelle da tenere nel Quaderno.':
  'Premi Registra per cantare sulla base. Trovi i memo e le prove a cappella in Voce.';
 for(const id of ['sessionCompare','compareTake','compareVoice'])$(id).hidden=pool.length<2;
 const quick=refs[0]||takes[0];
 $('quickVoice').hidden=!quick;
 if(quick){
  $('quickName').textContent=quick.ref?'La mia voce':'Ultima presa';
  $('quickInfo').textContent=[quick.title,quick.duration?clock(quick.duration,true):'',quick.asset?'Quaderno':'Sessione'].filter(Boolean).join(' · ');
  $('quickVoice').onclick=()=>openEntry(quick)
 }
 for(const [id,items] of [['savedVoices',refs],['savedTakes',takes]]){
  const box=$(id);box.replaceChildren();
  for(const item of items.filter(e=>!e.el)){
   const btn=document.createElement('button'),label=document.createElement('span'),more=document.createElement('small');
   label.textContent=item.title;
   more.textContent=(item.ref?'Quaderno':'Da '+clock(item.start,true))+' · Apri';
   btn.append(label,more);btn.onclick=()=>openEntry(item);
   btn.disabled=!!source?.rec||busy||!!staging;box.append(btn)
  }
  box.hidden=!box.childElementCount
 }
}
$('openVoice').onclick=()=>show('voiceRoom');
function openEntry(item,preview=true){
 if(!item||source?.rec||busy||staging)return;
 const e=liveEntries.find(x=>x===item||item.asset&&x.asset===item.asset&&x.ref===item.ref);
 if(e){
  if(!preview&&!e.ref){
   const clip=clips.find(c=>c.el===e.el);
   if(clip&&!clip.box.checked){clip.box.checked=true;updateWhole()}
  }
  show(e.ref?'voiceRoom':'takes');
  e.el.scrollIntoView?.({block:'nearest'});e.el.querySelector('audio').focus();
  return
 }
 const f=item.asset;
 if(f)return item.ref?useMemos([f.data],true,f):useExistingVoice(f.data,f.takeStart,f,preview)
}

// Due anteprime di sola voce. Per gli allegati chiusi si usano URL temporanei.
function resetAB(){
 round++;
 const audio=$('compareAudio');
 audio.pause();audio.removeAttribute('src');audio.load?.();
 for(const side of Object.values(sides))if(side.temporary)release(side.address);
 sides={};
 for(const id of ['listenA','listenB','replayAB','chooseAB'])$(id).disabled=true
}
function switchAB(key,start=true,restart=false){
 const audio=$('compareAudio'),side=sides[key],prev=sides[activeSide];
 if(!side)return;
 const elapsed=restart||!prev||audio.ended?0:Math.max(0,(audio.currentTime||0)-prev.offset);
 audio.pause();activeSide=key;
 if(audio.src!==side.address)audio.src=side.address;
 audio.currentTime=side.offset+(elapsed<side.duration-side.offset-.05?elapsed:0);
 for(const k of ['A','B'])$('listen'+k).setAttribute('aria-pressed',String(key===k));
 $('chooseAB').textContent='Vai alla voce '+key;
 $('compareStatus').textContent='Voce '+key+' · '+side.item.title+' · '+clock(side.duration,true);
 if(start)audio.play().catch(err=>{
  if(err.name!=='AbortError'&&sides[key]===side&&activeSide===key)$('compareStatus').textContent='Premi play sul lettore per ascoltare.'
 })
}
async function prepareAB(){
 resetAB();const turn=round;
 $('compareHint').textContent='Preparo le voci sul dispositivo…';$('compareStatus').textContent='';
 for(const k of ['A','B'])$('details'+k).textContent='';
 try{
  for(const key of ['A','B']){
   const item=comparePool[+$('side'+key).value];
   const dry=item.dry||mono(await decode(item.asset.data));
   if(turn!==round)return;
   const rate=ctx.sampleRate,offset=Music.firstSound(dry,rate);
   sides[key]={item,offset,duration:dry.length/rate,temporary:!item.voice,address:item.voice||url(item.asset.data)}
  }
  const {A,B}=sides;
  let aligned=false;
  if(!A.item.ref&&!B.item.ref){
   const start=Math.max(A.item.start+A.offset,B.item.start+B.offset);
   if(Math.min(A.item.start+A.duration,B.item.start+B.duration)-start>=.5){
    aligned=true;A.offset=start-A.item.start;B.offset=start-B.item.start
   }
  }
  $('compareHint').textContent=aligned?'Stesso punto del brano, senza base. Passa da A a B mentre ascolti.':
   'Solo voce, dal primo suono rilevato. Passa da A a B per confrontare timbro e fraseggio.';
  for(const [key,side] of Object.entries(sides)){
   $('details'+key).textContent=(side.item.ref?'Memo':'Presa da '+clock(side.item.start,true))+' · '+clock(side.duration,true)
  }
  for(const id of ['listenA','listenB','replayAB','chooseAB'])$(id).disabled=false;
  switchAB('A',false,true)
 }catch{
  if(turn===round){resetAB();$('compareHint').textContent='Non riesco ad aprire una delle voci. Scegli un’altra registrazione.'}
 }
}
function openAB(){
 if(source?.rec||busy||staging)return;
 const pool=collection();if(pool.length<2)return;
 stop('pause');quiet();comparePool=pool;
 const a=pool.find(e=>e.ref)||pool[1],b=pool.find(e=>!e.ref&&e!==a)||pool.find(e=>e!==a);
 for(const [key,item] of [['A',a],['B',b]]){
  const select=$('side'+key);select.replaceChildren();
  pool.forEach((entry,i)=>{
   const option=document.createElement('option');
   option.textContent=entry.title+(entry.asset?' · Quaderno':'');option.value=String(i);select.append(option)
  });
  select.value=String(pool.indexOf(item));
  let last=select.value;
  select.onchange=()=>{
   const other=$('side'+(key==='A'?'B':'A'));
   if(select.value===other.value)other.value=last!==select.value?last:select.value==='0'?'1':'0';
   last=select.value;return prepareAB()
  };
  $('listen'+key).onclick=()=>switchAB(key)
 }
 $('audition').showModal();return prepareAB()
}
for(const id of ['sessionCompare','compareTake','compareVoice'])$(id).onclick=openAB;
$('replayAB').onclick=()=>switchAB(activeSide,true,true);
$('chooseAB').onclick=()=>{
 const item=sides[activeSide]?.item;
 $('audition').close();return openEntry(item,true)
};
$('audition').addEventListener('close',()=>{
 resetAB();comparePool=[];for(const k of ['A','B']){$('side'+k).onchange=null;$('side'+k).replaceChildren()}
});
