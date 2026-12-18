const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const M=require('./musica.js');
test('LRC, ripetizioni, spazi, scarti, decimali e testo normale',()=>{
 const l=M.parse('[ar:Studio]\n[offset:-20]\n[00:04.35][00:12,45]Ciao\n[00:06.60]\n[00:08.90]Resto',25);
 assert.equal(l.estimated,false);assert.equal(l.cues.length,4);assert.equal(l.cues[1].line,'');
 assert.equal(M.lrc(l.cues),'[00:04.33]Ciao\n[00:06.58]\n[00:08.88]Resto\n[00:12.43]Ciao\n');
 assert.equal(M.seconds('0:40,52'),40.52);assert(Number.isNaN(M.seconds('0:71')));
 assert.equal(M.parse('A\nB',21).cues[1].t,10.5);
 assert.throws(()=>M.parse('[00:11.00]Ciao\nDue',21));
 assert.throws(()=>M.parse('[02:11.00]Ciao',21))
});
test('File portabile senza dipendenze, controllo dati corrotti',async()=>{
 const meta={title:'Brano',bpm:110,lyrics:'uno\ndue',demo:false};
 const packed=M.pack(meta,new Blob(['base']),new Blob(['voce']));
 const data=await M.unpack(packed);assert.equal(await data.back.text(),'base');assert.equal(await data.lead.text(),'voce');
 assert.equal(data.meta.lyrics,meta.lyrics);await assert.rejects(M.unpack(packed.slice(0,-1)));
 await assert.rejects(M.unpack(new Blob(['DGRM1xxxxxxxx'])));
 const wav=Buffer.from(await M.wav([.5,2,-2],48000).arrayBuffer());
 assert.equal(wav.readUInt32LE(24),48000);assert.equal(wav.readInt16LE(46),32767);assert.equal(wav.readInt16LE(48),-32767)
});
test('Demo con base e guida separate',()=>{
 const b=M.demo({sampleRate:12000,createBuffer:(c,n)=>{let buf=new Float32Array(n);return{getChannelData:()=>buf}}});
 const [base,guide]=b.map(t=>t.getChannelData(0));assert(base.some(x=>x>.3));assert(guide.some(x=>x>.1));
 assert(!guide.subarray(0,48000).some(x=>x));assert([...base,...guide].every(x=>Number.isFinite(x)&&Math.abs(x)<1));
});
function studio(hash=''){
 class Item{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.value='';this.style={};this.children=[];this.classList={toggle(){},add(){},remove(){}};this.dataset={};this.map={};this.files=[]}
  setAttribute(k,v){this[k]=v}get firstElementChild(){return this.children[0]||new Item()}
  get childElementCount(){return this.children.length}
  append(...v){this.children.push(...v)}prepend(v){this.children.unshift(v)}replaceChildren(){this.children=[]}
  querySelector(k){return this.map[k]??=new Item(k)}querySelectorAll(){return []}pause(){}play(){return Promise.resolve()}
  addEventListener(name,fn){this['on'+name]=fn}removeAttribute(k){delete this[k]}
  focus(){this.focused=true}select(){this.selected=true}
  close(){this.open=false;this.onclose?.()}showModal(){this.open=true}remove(){}click(){this.onclick?.()}
 }
 const root=__dirname+'/',html=fs.readFileSync(root+'index.html','utf8'),ids={};
 for(let [,tag,id] of html.matchAll(/<([^ >]+) [^>]*?id="([^"]+)"[^>]*?>/g)){assert(!ids[id]);ids[id]=new Item(tag)}
 const panels=['mix','lyrics','takes','voiceRoom'].map(panel=>{let b=new Item();b.dataset.panel=panel;return b});
 const dom={getElementById(id){assert(ids[id],id);return ids[id]},createElement:x=>new Item(x),body:new Item(),querySelectorAll:k=>k==='#tabs button'?panels:[],querySelector:()=>null,addEventListener(){},modelContext:{registerTool(tool){dom.tool=tool}}};
 const stats={mic:0,stopped:0,starts:[],blobs:[]};
 const node=()=>({connect(){},disconnect(){},gain:{setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},frequency:{},stop(){},start(){}});
 class Context{
  constructor(){this.sampleRate=12000;this.currentTime=1}
  async resume(){} createGain(){return node()} createOscillator(){return node()}createBuffer(c,n){const b=new Float32Array(n);return{duration:n/12000,sampleRate:12000,numberOfChannels:1,getChannelData:()=>b}}
  createBufferSource(){let out=node();out.start=(...args)=>stats.starts.push(args);return out}
  createMediaStreamSource(){return node()}createScriptProcessor(){return node()}
  async decodeAudioData(){return this.createBuffer(1,12000*70)}
 }
 let c={Music:M,URLSearchParams,document:dom,window:{addEventListener(){},AudioContext:Context},navigator:{mediaDevices:{async getUserMedia(){stats.mic++;if(stats.denied)throw Error('denied');return{getTracks:()=>[{stop(){stats.stopped++}}],getAudioTracks:()=>[{}]}}}},URL:{createObjectURL(blob){stats.blobs.push(blob);return 'blob:demo'},revokeObjectURL(){}},AbortController,console,Blob,clearTimeout(){},cancelAnimationFrame(){},requestAnimationFrame(){},setTimeout(){}};
 c.window.location={hash};c.btoa=btoa;vm.createContext(c);const run=code=>vm.runInContext(code,c);
 run(fs.readFileSync(root+'studio.js','utf8'));return {stats,run,ids,dom}
}
test('Riproduzione, integrazione agente, consenso, revoca, WAV voce e mix',async()=>{
 const {stats,run,ids,dom}=studio();assert.equal(stats.mic,0);
 assert.throws(()=>dom.tool.execute({inizio:2,fine:22,record:true}));assert.throws(()=>dom.tool.execute({inizio:-1,fine:3}));
 assert.equal(dom.tool.execute({inizio:2,fine:22,guida:37}).guida,37);
 await run('play(false)');assert.equal(stats.mic,0);assert.equal(stats.starts[0][1],2);assert.equal(stats.starts[0][2],20);
 assert.throws(()=>dom.tool.execute({inizio:1,fine:7}));run('draw(4.3)');assert.equal(ids.line.textContent,'La città si accende piano');
 run('stop()');await run('play(true)');assert.equal(stats.mic,1);
 run('ctx.currentTime=source.at+1;source.proc.onaudioprocess({inputBuffer:{getChannelData(){return new Float32Array(1024).fill(.25)}},outputBuffer:{getChannelData(){return new Float32Array(1024)}},playbackTime:ctx.currentTime});stop("end")');
 assert.equal(stats.stopped,1);assert.equal(stats.blobs[0].size,44+2*20*12000);
 const voice=Buffer.from(await stats.blobs[0].arrayBuffer());assert.equal(voice.readInt16LE(44+2*10000),8192);assert.equal(voice.readInt16LE(44+2*4500),0);
 ids.list.children[0].querySelector('.blend').click();assert.equal(stats.blobs.length,2);
 const mix=Buffer.from(await stats.blobs[1].arrayBuffer());assert(!voice.equals(mix));
 stats.denied=true;await run('play(true)');assert.match(ids.status.textContent,/Microfono non disponibile/);assert.equal(run('source'),null)
});
test('Importazione, cronologia di un testo e correzione con due tocchi',async()=>{
 const {run,ids,stats}=studio();run("dialog(false);picked({name:'Test.mp3',size:10,arrayBuffer:async()=>new ArrayBuffer(10)})");
 ids.text.value='Uno\nDue';await ids.apply.onclick();assert.equal(run('track.title'),'Test');assert(run('track.estimated'));assert(ids.lead.disabled);
 run('staging={lines:["Uno","Due"],taps:[]}');await run('play(false)');run('ctx.currentTime=source.at+1.5;stamp();ctx.currentTime=source.at+4.6;stamp()');
 assert.equal(run('track.cues[1].t'),4.6);assert.equal(run('track.estimated'),false);assert.equal(stats.mic,0)
});
test('Voices conserva da 15 s a 4 min, compresi attacchi e respiri, e propone 2 min oltre il limite',()=>{
 assert.equal(M.voiceWindow(new Float32Array(15000),1000),null);
 assert.equal(M.voiceWindow(new Float32Array(14999).fill(.1),1000),null);
 for(const length of [15000,151800,240000]){
  const x=new Float32Array(length);x.fill(.3,5000,13500);
  assert.deepEqual(M.voiceWindow(x,1000),{start:0,end:length})
 }
 const x=new Float32Array(280000);x.fill(.3,133000,253000);
 assert.deepEqual(M.voiceWindow(x,1000),{start:133000,end:253000})
});
test('La scorciatoia ChatGPT propone solo parametri musicali e non attiva la voce',()=>{
 const {run,ids,stats}=studio('#chatgpt');
 assert(ids.coach.open);ids.coach.close();
 run("track.title='titolo riservato';track.cues=[{t:0,line:'testo riservato'}];choose(7,25);track.bpm=110");
 ids.ask.click();
 for(const [id,level] of [['timing',55],['suno',0],['natural',20]]){
  ids[id].click();
  const url=new URL(ids.chatGo.href);
  assert.equal(url.origin,'https://chatgpt.com');
  assert.equal(url.searchParams.get('q'),ids.request.value);
  assert.match(ids.request.value,/0:07.*0:25.*110 BPM/);
  assert.match(ids.request.value,level?new RegExp('guida al '+level+'%'):/guida spenta/);
  assert.doesNotMatch(ids.request.value,/riservato/);
  assert.equal(run('track.lead'),52)
 }
 ids.prepareHere.click();
 assert.equal(run('track.lead'),20);assert.equal(run('from'),7);assert.equal(run('to'),25);
 assert(ids.ticks.checked);assert(!ids.coach.open);assert.equal(stats.mic,0);assert.equal(stats.starts.length,0);
 assert.equal(ids.request.value,'');assert(!ids.chatGo.href)
});
test('Testo personale solo negli appunti, selezione manuale se la copia viene bloccata',async()=>{
 const {run,ids,stats}=studio();
 ids.ask.click();ids.speakOwn.click();
 assert.equal(ids.request.value,'');assert(!ids.chatGo.href);assert(ids.coachCopy.disabled);
 const idea='Una frase mia & un link ?q=privato#test';
 ids.request.value=idea;ids.request.oninput();
 assert.equal(ids.chatGo.href,'https://chatgpt.com/');assert(ids.localPlan.hidden);
 assert.equal(run('navigator.clipboard'),undefined);
 let blocked=false;ids.chatGo.onclick({preventDefault(){blocked=true}});
 assert(blocked);assert(ids.request.selected);
 run('navigator.clipboard={writeText:async t=>{window.copied=t}}');
 await ids.coachCopy.onclick();assert.equal(run('window.copied'),idea);
 ids.natural.click();assert(!decodeURIComponent(ids.chatGo.href).includes(idea));
 ids.speakOwn.click();assert.equal(ids.request.value,idea);
 ids.coach.close();ids.ask.click();ids.speakOwn.click();
 assert.equal(ids.request.value,'');assert.equal(stats.mic,0)
});
test('Suno adatta la selezione alla durata, rispetta la guida assente e la registrazione',async()=>{
 const {ids,run,stats}=studio();
 run('choose(31,35)');ids.lead.disabled=true;ids.ask.click();ids.suno.click();
 assert.match(ids.request.value,/senza guida separata/);
 ids.prepareHere.click();assert.equal(run('from'),21);assert.equal(run('to'),36);
 run('track.duration=12;choose(0,12)');ids.ask.click();ids.suno.click();
 assert(ids.prepareHere.disabled);assert.equal(run('to'),12);ids.coach.close();
 await run('play(true)');assert(ids.ask.disabled);ids.ask.click();assert(!ids.coach.open);
 assert.equal(stats.mic,1);run('stop()');assert(!ids.ask.disabled)
});
test('LRC esteso conserva inizio, fine, punteggiatura e scarto delle parole',()=>{
 const body='[00:04.00]Canta <00:04.43>qui.<00:05.87>\n[00:06.00]Ancora\n';
 const {cues}=M.parse(body,12);
 assert.equal(cues[0].line,'Canta qui.');assert.equal(M.lrc(cues),body);
 const shifted=M.parse('[offset:100]\n'+body,12).cues;
 assert(Math.abs(shifted[0].end-5.97)<1e-8);
 assert(Math.abs(shifted[0].words[1].t-4.53)<1e-8);
 assert.throws(()=>M.parse('[00:02.30]No <00:02.20>tempo',8));
 assert.throws(()=>M.parse('[00:02.30]No <00:04.20>tempo\n[00:03.80]Altra',8));
 const fallback=M.phrase({t:0,line:'Uno due'},2,null);
 assert.equal(fallback[1].stop,2);assert.equal(fallback[0].note,'');
});
test('Stima locale di La e Do sulla guida separata, nessuna nota sul silenzio',()=>{
 const r=48000,buf=new Float32Array(3*r);
 for(let i=0;i<2*r;i++)buf[i]=.25*Math.sin(2*Math.PI*(i<r?220:261.63)*i/r);
 const [cue]=M.parse('[00:00.00]La <00:01.00>Do <00:02.00>Pausa<00:03.00>',3).cues;
 assert.deepEqual(M.phrase(cue,3,{getChannelData:()=>buf,sampleRate:r,duration:3}).map(w=>w.note),['La','Do','']);
});
test('Esempio e base partono sullo stesso verso con quattro battiti di distanza, senza microfono',async()=>{
 const {run,ids,stats}=studio();
 run("choose(4,22);$('lead').value=20;sliders()");
 await run('play(false,true)');
 assert.equal(stats.mic,0);assert.equal(stats.starts.length,4);
 const [preview,main,guide,voice]=stats.starts;
 assert.equal(preview[1],4);assert.equal(preview[2],4);
 assert.equal(guide[0],preview[0]);assert.equal(main[0],voice[0]);
 assert.equal(main[0]-preview[0],6);assert.equal(main[1],4);assert.equal(main[2],18);
 assert.equal(run('source.gain.lead.gain.value'),.2);
 assert.equal(ids.state.textContent,'Esempio');ids.example.click();assert.equal(run('source'),null);
 ids.firstVerse.click();assert.equal(run('from'),4);assert.equal(run('to'),36);
 assert.equal(stats.mic,0);
});
test('Profilo della presa, segnale debole e ritardo rispetto alla guida',()=>{
 const r=24000,n=r*4,x=new Float32Array(n),dry=new Float32Array(n);
 for(let i=0;i<n;i++){
  const t=i/r,amp=.02+.21*Math.max(0,Math.sin(2*Math.PI*2.35*t))**2;
  x[i]=amp*Math.sin(2*Math.PI*220*t)
 }
 dry.set(x.subarray(0,n-.12*r),.12*r);
 const report=M.analyzeVoice(dry,r,{sampleRate:r,duration:4,getChannelData:()=>x});
 assert.equal(report.notaCentrale,'La3');assert(Math.abs(report.centroSpettraleHz-220)<6);
 assert.equal(report.scartoMs,120);assert.equal(report.piccoDb,-13);
 const quiet=M.analyzeVoice(new Float32Array(r),r);
 assert.equal(quiet.notaCentrale,null);assert.equal(quiet.centroSpettraleHz,null);assert.equal(quiet.scartoMs,null);
 assert.match(quiet.consiglio,/basso/);
});
test('Mix stereo automatico, attacco e voce originale invariati',async()=>{
 const rate=12000,v=new Float32Array(rate),l=new Float32Array(rate*2),r=l.slice();
 v[1200]=.8;l[rate+450]=.6;r[rate+450]=-.5;const clone=v.slice();
 const mix=M.voiceMix(v,rate,{numberOfChannels:2,getChannelData:i=>i?r:l},1,.8,M.analyzeVoice(v,rate));
 const b=Buffer.from(await mix.arrayBuffer());
 assert.equal(b.readUInt16LE(22),2);assert.equal(b.readUInt32LE(24),rate);assert.equal(b.length,44+rate*4);
 assert(b.readInt16LE(44+450*4)>0&&b.readInt16LE(46+450*4)<0);
 assert(b.readInt16LE(44+1200*4)>0);assert.equal(b.readInt16LE(44+1199*4),0);
 assert.deepEqual(v,clone);
});
test('La presa resta privata fino al clic. L’agente legge solo la voce autorizzata, con scadenza e revoca',async()=>{
 const {run,dom,stats,ids}=studio();
 const initial=dom.tool;
 await run('useExistingVoice(null)');
 assert.equal(dom.tool,initial);assert.equal(stats.mic,0);assert.equal(stats.blobs.length,2);
 const el=ids.list.children[0],button=el.querySelector('.agentTake');
 await button.onclick();
 const grant=dom.tool,meta=await grant.execute({azione:'analisi'});
 assert(meta.esempio);assert.equal(meta.byte,stats.blobs[0].size);
 assert(!JSON.stringify(meta).includes('Fuori orario'));assert(!JSON.stringify(meta).includes('base64'));
 await assert.rejects(grant.execute({azione:'wav',daByte:-1}));
 await assert.rejects(grant.execute({azione:'wav',lunghezza:196609}));
 await assert.rejects(grant.execute({azione:'wav',mix:true}));
 const blocks=[];
 for(let i=0;i<meta.byte;){
  const chunk=await grant.execute({azione:'wav',daByte:i});blocks.push(Buffer.from(chunk.base64,'base64'));i=chunk.prossimo
 }
 assert.deepEqual(Buffer.concat(blocks),Buffer.from(await stats.blobs[0].arrayBuffer()));
 await button.onclick();await assert.rejects(grant.execute({azione:'analisi'}));
 await button.onclick();const renewed=dom.tool;
 run('Date.now=()=>9999999999999');
 await assert.rejects(renewed.execute({azione:'wav'}));
 assert.equal(stats.mic,0)
});
test('Cambio presa, eliminazione e registrazione bloccano gli accessi precedenti',async()=>{
 const {run,dom,ids}=studio();await run('useExistingVoice(null)');
 const first=ids.list.children[0];await first.querySelector('.agentTake').onclick();const initial=dom.tool;
 await run('useExistingVoice(null)');const other=ids.list.children[0];await other.querySelector('.agentTake').onclick();
 await assert.rejects(initial.execute({azione:'wav'}));const token=dom.tool;
 other.querySelector('.remove').click();other.querySelector('.remove').click();
 await assert.rejects(token.execute({azione:'analisi'}));
 await first.querySelector('.agentTake').onclick();const another=dom.tool;
 await run('play(true)');await assert.rejects(another.execute({azione:'analisi'}));run('stop()')
});
test('Montaggio con sostituzione locale, dissolvenza, intervalli sovrapposti, buchi e fine brano',()=>{
 const first={start:0,dry:new Float32Array(2000).fill(.25)},copy=first.dry.slice();
 const other={start:.5,dry:new Float32Array(500).fill(-.5)};
 const last={start:2.5,dry:new Float32Array(1000).fill(.75)};
 const plan=M.layout([first,other,last],1000,3000);
 assert.equal(plan.covered,2500);assert.deepEqual(plan.merged,[[0,2000],[2500,3000]]);
 const out=M.assemble(plan);
 assert.equal(out[499],.25);assert(out[500]<.25&&out[500]>-.5);
 assert.equal(out[506],-.5);assert.equal(out[988],-.5);
 assert(out[999]>.1);assert.equal(out[1000],.25);assert.equal(out[2300],0);
 assert.equal(out[2999],.75);assert.deepEqual(first.dry,copy);
 assert.deepEqual(M.assemble(M.layout([first],1000,2000)),copy);
 assert.equal(M.assemble(M.layout([first,{start:0,dry:new Float32Array(2000)}],1000,2000)).some(Boolean),false)
});
test('Ascolta tutto riparte da zero, mantiene il mixer, disattiva la ripetizione e lascia spento il microfono',async()=>{
 const {run,ids,stats}=studio();
 run("choose(12,21);$('lead').value=20;sliders();$('loop').click()");
 await ids.allSong.onclick();
 assert.equal(run('from'),0);assert.equal(run('to'),36);assert.equal(run('repeat'),false);
 assert.equal(run('source.gain.lead.gain.value'),.2);assert.equal(stats.mic,0);
 assert.equal(stats.starts[0][1],0);assert.equal(stats.starts[0][2],36);run('stop()');
 await run('play(true)');assert(ids.allSong.disabled);ids.allSong.click();assert(run('source.rec'));run('stop()')
});
test('Prese e mix separati, WAV voce mono corretta, base intera stereo, revoca e cambio brano',async()=>{
 const {run,ids,stats,dom}=studio();
 await run('useExistingVoice(null)');assert(ids.fullSong.hidden);
 run(`track.tracks=Music.demo(ctx);
 const insert=(start,t,v)=>createTake({start,raw:new Float32Array(12000*t).fill(v),back:track.tracks[0],volume:.75,title:track.title},t);
 insert(0,36,.25)`);
 assert.equal(ids.coverage.textContent,'1 presa · Brano completo');
 ids.listenMix.click();assert.equal(stats.blobs.length,4);assert.equal(run('whole'),null);
 run('insert(8,3,-.25)');ids.listenMix.click();
 assert.equal(ids.coverage.textContent,'2 prese · Brano completo');
 assert.equal(stats.blobs.length,8);assert.equal(stats.blobs[7].size,44+36*12000*4);
 const dry=Buffer.from(await stats.blobs[6].arrayBuffer());
 assert.equal(dry.length,44+36*12000*2);
 for(const [second,v] of [[5,8192],[9,-8192],[11,8192]])assert.equal(dry.readInt16LE(44+second*12000*2),v);
 const mix=ids.compilation.children[0];await mix.querySelector('.agentTake').onclick();
 const token=dom.tool;assert.equal((await token.execute({azione:'analisi'})).byte,dry.length);
 const check=ids.list.children[0].querySelector('.composeCheck');
 check.checked=false;check.onchange();assert.equal(run('whole'),null);
 await assert.rejects(token.execute({azione:'analisi'}));
 ids.listenMix.click();assert.equal(stats.blobs.length,8);
 check.checked=true;check.onchange();ids.listenMix.click();
 run('mount(demo())');assert(ids.fullSong.hidden);assert.equal(run('clips.length'),0);
 assert.equal(run('whole'),null);assert.equal(stats.mic,0);
 assert(ids.oldCards.children[0].querySelector('.useTake').hidden);
});
test('Una presa del quaderno ritrova il tempo iniziale indipendentemente dalla selezione',async()=>{
 const {run,ids,stats}=studio();
 run(`audioContext();ctx.decodeAudioData=async()=>{const b=ctx.createBuffer(1,60000);b.getChannelData(0).fill(.25);return b};choose(0,2)`);
 await run('useExistingVoice(new Blob(["wav"]),17.35)');
 assert.equal(run('clips[0].start'),17.35);assert.equal(run('clips[0].dry.length'),60000);
 assert.equal(ids.ranges.textContent,'0:17.35 – 0:22.35');
 assert.equal(run('from'),0);assert.equal(run('to'),2);assert.equal(stats.mic,0);
 ids.listenMix.click();assert.equal(stats.blobs[2].size,44+12000*36*2);
 const dry=Buffer.from(await stats.blobs[2].arrayBuffer());
 assert.equal(dry.readInt16LE(44+2*12000*17),0);assert.equal(dry.readInt16LE(44+2*12000*19),8192)
});
test('Il quaderno conserva la posizione. Il silenzio aggiunto al mix non allunga la prova per Voices',async()=>{
 const {run,ids,stats}=studio();
 run('const voiceWindow=Music.voiceWindow');
 run(fs.readFileSync(__dirname+'/quaderno.js','utf8'));
 run(`audioContext();track.tracks=Music.demo(ctx);
 const add=(start,t)=>createTake({start,raw:new Float32Array(t*ctx.sampleRate).fill(.25),title:track.title,back:track.tracks[0],volume:.75},t);
 add(4.5,8)`);
 const fileButtons=el=>el.querySelector('.takeFiles').children;
 const suno=el=>fileButtons(el).find(b=>b.textContent==='Voce per Suno');
 ids.listenMix.click();assert.equal(suno(ids.compilation.children[0]),undefined);
 fileButtons(ids.list.children[0]).find(b=>b.textContent==='Nel quaderno').click();
 assert(ids.book.open);
 assert(ids.assetList.children[0].children.some(b=>b.textContent==='Usa nel brano · 0:04.50'));
 ids.book.close();run('add(12.5,9)');ids.listenMix.click();
 suno(ids.compilation.children[0]).click();assert.equal(stats.blobs.at(-1).size,44+17*12000*2);
 assert.equal(stats.mic,0)
});
test('I memo restano in ordine e separati dalla base, con una pausa breve. Rifiuta memo vuoti o muti',()=>{
 const a=new Float32Array(1500).fill(.25),b=new Float32Array(1500).fill(-.25);
 const {samples,starts}=M.joinMemos([a,b],1000);assert.deepEqual(starts,[0,1.85]);
 assert.equal(samples.length,3350);assert.equal(samples[100],.25);assert.equal(samples[2000],-.25);
 assert.equal(samples[1499],0);assert.equal(Math.abs(samples[1850]),0);
 assert.equal(samples.subarray(1500,1850).some(Boolean),false);assert.equal(a.at(-1),.25);assert.equal(b[0],-.25);
 assert.equal(M.joinMemos([a],1000).samples,a);assert.throws(()=>M.joinMemos([],1000));
 assert.throws(()=>M.joinMemos([a,new Float32Array(1500)],1000));
 assert.throws(()=>M.joinMemos([new Float32Array(900001)],1000))
});
test('Memo multipli, condivisione esplicita, nessun accesso al titolo cercato o al brano',async()=>{
 const {run,ids,stats,dom}=studio();const before=dom.tool;
 run('const voiceWindow=Music.voiceWindow');run(fs.readFileSync(__dirname+'/quaderno.js','utf8'));
 run(`audioContext();ctx.decodeAudioData=async()=>{const b=ctx.createBuffer(1,120000);b.getChannelData(0).fill(.19);return b};choose(12,14)`);
 ids.listenTitle.value='Canzone privata';ids.listenTitle.oninput();
 await run('useMemos([new Blob(["abc"]),new Blob(["abc"])])');
 assert.equal(ids.refView.children.length,1);assert.equal(stats.blobs.length,1);
 assert.equal(stats.blobs[0].size,44+244200*2);
 assert.equal(run('clips.length'),0);assert.equal(run('from'),12);assert.equal(run('to'),14);
 assert.equal(ids.list.children.length,0);assert.equal(dom.tool,before);
 const el=ids.refView.children[0];assert(el.querySelector('.switches').hidden);
 assert(el.querySelector('.takeFiles').children.some(b=>b.textContent==='Voce per Suno'));
 await el.querySelector('.agentTake').onclick();const token=dom.tool;
 const report=await token.execute({azione:'analisi'});
 assert(report.riferimento);assert.equal(report.durata,20.35);assert(!('bpm' in report));assert.equal(report.scartoMs,null);
 assert(!JSON.stringify(report).includes('Canzone privata'));
 assert.equal(stats.mic,0);assert.equal(stats.starts.length,0);
 el.querySelector('.remove').click();el.querySelector('.remove').click();
 await assert.rejects(token.execute({azione:'analisi'}))
});
test('A cappella registra solo il microfono richiesto, lascia le prese, i tempi e il mixer intatti',async()=>{
 const {run,ids,stats}=studio();run('choose(5,15);draw(7)');
 await ids.soloRec.onclick();assert.equal(stats.mic,1);
 assert.equal(stats.starts.length,0);assert.equal(run('source.at-ctx.currentTime'),3);
 assert.equal(run('source.length'),120);assert.equal(run('track.tracks'),undefined);
 let blocked=false;ids.openListening.onclick({preventDefault(){blocked=true}});assert(blocked);
 run('source.raw.fill(.15,0,180000);ctx.currentTime=source.at+15');
 ids.soloRec.click();assert.equal(stats.stopped,1);
 assert.equal(run('position'),7);assert.equal(run('from'),5);assert.equal(run('to'),15);
 assert.equal(ids.refView.children.length,1);assert.equal(run('clips.length'),0);
 assert.equal(stats.blobs.length,1);assert.equal(stats.blobs[0].size,44+2*180000);
 assert.equal(run('saved.size'),1);
 await ids.soloRec.onclick();ids.soloRec.click();assert.equal(stats.stopped,2);assert.equal(ids.refView.children.length,1)
});
test('Dal link dell’assistente si apre solo la proposta. Nessuna chiamata a Spotify e nessun microfono',async()=>{
 const {run,ids,stats}=studio('#voce?brano=Tutto%20%26%20niente&prova=vocali');
 await Promise.resolve();
 assert.equal(ids.listenTitle.value,'Tutto & niente');assert.equal(ids.openListening.href,'https://open.spotify.com/search/Tutto%20%26%20niente');
 assert(ids.inspiration.open);assert.equal(ids.sustain['aria-pressed'],'true');
 assert.equal(run("listeningURL('https://open.spotify.com/intl-it/track/0123456789ABCDEFGHIJKL?si=abc')"),'https://open.spotify.com/track/0123456789ABCDEFGHIJKL');
 assert.equal(run("listeningURL('https://altro.example/track/0123456789ABCDEFGHIJKL')"),'');
 assert.equal(stats.mic,0);assert.equal(stats.starts.length,0);assert.equal(stats.blobs.length,0)
});
test('Ritornello stimato, guida e modalità testo mantengono il microfono spento',()=>{
 const {run,ids,stats}=studio();
 assert.equal(M.chorus([],45),null);
 assert.equal(M.chorus(M.parse('A\nB\nC\nD\nA\nB\nX',30).cues,30),null);
 assert.deepEqual(M.chorus(M.parse(M.demoText,36).cues,36),{from:20,to:28});
 ids.chorus.click();assert.equal(ids.from.value,'0:20');assert.equal(ids.to.value,'0:28');
 assert.equal(ids.chorus['aria-pressed'],'true');assert.equal(ids.partLength.textContent,'0:08');
 ids.lead.value=19;ids.lead.oninput();ids.guideOff.click();assert.equal(run('track.lead'),0);
 ids.guideOff.click();assert.equal(run('track.lead'),19);
 ids.focusMode.click();assert(run('expanded'));
 run('mount(demo())');assert(!run('expanded'));assert.equal(stats.mic,0);assert.equal(stats.starts.length,0)
});
test('Il vecchio memo del Quaderno si apre una sola volta e resta fuori dalle prese',async()=>{
 const {run,ids,stats}=studio();
 run('const voiceWindow=Music.voiceWindow');run(fs.readFileSync(__dirname+'/quaderno.js','utf8'));
 run(`audioContext();ctx.decodeAudioData=async()=>{const b=ctx.createBuffer(1,36000);b.getChannelData(0).fill(.15);return b};
 const demoAsset=name=>Object.assign(new Blob(['file']),{name});
 $('assets').onchange({target:{files:[demoAsset('Voce-memo-1-voce.wav'),demoAsset('altro.mp3')]}})`);
 assert.equal(ids.voiceCount.textContent,'1');assert.equal(ids.count.textContent,'0');
 assert(!ids.quickVoice.hidden);assert(!ids.savedVoices.hidden);assert(ids.sessionCompare.hidden);
 await ids.quickVoice.onclick();await ids.quickVoice.onclick();
 assert.equal(ids.refView.children.length,1);assert(ids.savedVoices.hidden);assert(!ids.voiceRoom.hidden);
 assert.equal(ids.voiceCount.textContent,'1');assert.equal(run('clips.length'),0);
 assert.equal(stats.mic,0);assert.equal(run('activeTake'),null);
 const el=ids.refView.children[0];el.querySelector('.remove').click();el.querySelector('.remove').click();
 assert(!ids.savedVoices.hidden);assert.equal(ids.voiceCount.textContent,'1');
 run('mount(demo())');assert.equal(ids.voiceCount.textContent,'0');assert(ids.quickVoice.hidden)
});
test('Confronto A/B sincronizza due prese e mantiene il tempo senza cambiare il mix',async()=>{
 const {run,ids,stats,dom}=studio(),tool=dom.tool;
 run(`audioContext();track.tracks=Music.demo(ctx);
 const addAB=start=>createTake({start,raw:new Float32Array(7*ctx.sampleRate).fill(.25),title:track.title,back:track.tracks[0],volume:.75},7);
 addAB(3);addAB(5)`);
 assert.equal(ids.count.textContent,'2');assert(!ids.compareTake.hidden);await ids.compareTake.onclick();
 assert(ids.audition.open);assert.equal(run('sides.A.offset'),2);assert.equal(run('sides.B.offset'),0);
 ids.compareAudio.currentTime=3.5;ids.listenB.click();assert.equal(ids.compareAudio.currentTime,1.5);
 ids.replayAB.click();assert.equal(ids.compareAudio.currentTime,0);
 ids.sideB.value=ids.sideA.value;await ids.sideB.onchange();
 assert.notEqual(ids.sideA.value,ids.sideB.value);
 ids.chooseAB.click();assert(!ids.audition.open);assert.equal(run('Object.keys(sides).length'),0);
 assert.equal(run('clips.filter(c=>c.box.checked).length'),2);assert.equal(stats.mic,0);assert.equal(dom.tool,tool)
});
test('Confronto memo e presa, partenza dopo il silenzio e anteprima temporanea',async()=>{
 const {run,ids,stats}=studio();
 assert.equal(M.firstSound(new Float32Array(1000),1000),0);
 assert(Math.abs(M.firstSound(new Float32Array(2000).fill(.4,1000),1000)-.82)<.001);
 run(`audioContext();ctx.decodeAudioData=async()=>{const b=ctx.createBuffer(1,36000);b.getChannelData(0).fill(.15,12000);return b};
 bookEntries=[{asset:{data:new Blob(['demo'])},ref:true,title:'Riferimento 1'}];
 track.tracks=Music.demo(ctx);createTake({start:2,raw:new Float32Array(48000).fill(.15),title:track.title,back:track.tracks[0],volume:.75},4)`);
 await ids.sessionCompare.onclick();assert(run('sides.A.item.ref'));assert(!run('sides.B.item.ref'));
 assert(run('sides.A.temporary'));assert(Math.abs(run('sides.A.offset')-.82)<.001);
 ids.audition.close();assert.equal(run('comparePool.length'),0);
 assert.equal(run('activeTake'),null);assert.equal(ids.refView.children.length,0);assert.equal(stats.mic,0)
});
