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
 const panels=['mix','lyrics','takes'].map(panel=>{let b=new Item();b.dataset.panel=panel;return b});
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
 let c={Music:M,document:dom,window:{addEventListener(){},AudioContext:Context},navigator:{mediaDevices:{async getUserMedia(){stats.mic++;if(stats.denied)throw Error('denied');return{getTracks:()=>[{stop(){stats.stopped++}}],getAudioTracks:()=>[{}]}}}},URL:{createObjectURL(blob){stats.blobs.push(blob);return 'blob:demo'},revokeObjectURL(){}},AbortController,console,Blob,clearTimeout(){},cancelAnimationFrame(){},requestAnimationFrame(){},setTimeout(){}};
 c.window.location={hash};vm.createContext(c);const run=code=>vm.runInContext(code,c);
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
test('L’estratto per Suno usa fra 15 e 60 secondi del solo microfono',()=>{
 const x=new Float32Array(160000);
 assert.equal(M.voiceWindow(x,1000),null);
 assert.equal(M.voiceWindow(new Float32Array(14999).fill(.1),1000),null);
 x.fill(.3,34000,54000);
 const a=M.voiceWindow(x,1000);assert(a.start<=34000&&a.end>=54000&&a.end-a.start<=60000);
 x.fill(.3,34000,137000);
 const b=M.voiceWindow(x,1000);assert.equal(b.end-b.start,60000);assert(b.start>=34000);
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
