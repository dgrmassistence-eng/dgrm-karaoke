/* Studio DGRM · MIT. Raccolta locale facoltativa. Nessuna lettura da parte degli strumenti per agenti. */
'use strict';
window.DgrmBook=(()=>{
 let notebook,saving=Promise.resolve(),dbPromise,visible=[],version=0;
 const info=t=>$('bookState').textContent=t;
 const error=()=>info('Salvataggio locale non riuscito. Controlla lo spazio e scarica le copie prima di uscire.');
 const reset=()=>({id:null,notes:'',chats:'',assets:[]});
 function database(){
  if(!dbPromise)dbPromise=new Promise((yes,no)=>{
   const open=indexedDB.open('dgrm-karaoke-v1',1);
   open.onupgradeneeded=()=>{for(const s of ['music','pages','titles'])open.result.createObjectStore(s)};
   open.onsuccess=()=>yes(open.result);open.onerror=()=>no(open.error);open.onblocked=()=>no(Error('blocked'))
  }).catch(e=>{dbPromise=null;throw e});
  return dbPromise
 }
 async function transaction(stores,mode,apply){
  const db=await database();
  return new Promise((resolve,reject)=>{
   const tx=db.transaction(stores,mode);
   const request=apply(name=>tx.objectStore(name));
   tx.oncomplete=()=>resolve(request?.result);tx.onabort=()=>reject(tx.error)
  })
 }
 function read(store,id){return transaction([store],'readonly',db=>id?db(store).get(id):db(store).getAll())}
 function songData(){
  const {title,bpm,base,lead,demo,estimated,cues,back,guide}=track;
  return pack({title,keyName:track.keyName,bpm,base,lead,demo,estimated,lyrics:lrc(cues),from,to,ticks:$('ticks').checked},back,guide)
 }
 function store(withAudio=false){
  if(!notebook.id){info('Bozza in memoria. Scegli Conserva qui per tenerla in questo browser.');return}
  const book=notebook,id=book.id,copy={...book,assets:book.assets.slice()},title=track.title,when=Date.now();
  const data=withAudio?songData():null,rev=++version;
  info('Salvo sul dispositivo…');
  saving=saving.then(()=>transaction(['music','pages','titles'],'readwrite',db=>{
   if(data)db('music').put(data,id);
   db('titles').put({id,title,when},id);
   db('pages').put(copy,id)
  })).then(()=>{if(book===notebook&&rev===version){$('bookSave').textContent='Aggiorna';info('Salvato su questo dispositivo. Appunti, chat e allegati si aggiornano qui in automatico.')}})
  .catch(()=>{if(book===notebook){error();$('bookSave').textContent='Riprova'}});
  return saving
 }
 const button=(label,action)=>{const b=document.createElement('button');b.textContent=label;b.className='small';b.onclick=action;return b};
 function confirmRemoval(btn,fn){
  if(btn.textContent==='Conferma'){fn();return}
  btn.textContent='Conferma';setTimeout(()=>btn.textContent='Rimuovi',4000)
 }
 function refreshAudio(){
  let refs=0,takes=0;bookEntries=[];
  for(const f of notebook.assets){
   const ref=!Number.isFinite(f.takeStart);
   // Vecchi memo generati dallo studio, prima dell'aggiunta del campo kind.
   if(ref&&f.kind!=='reference'&&!/^Voce-memo-\d+-voce\.wav$/i.test(f.name))continue;
   const title=ref?'Riferimento '+(++refs):'Presa '+(++takes);
   bookEntries.unshift({asset:f,ref,title,start:ref?null:f.takeStart,duration:f.duration})
  }
  for(const entry of liveEntries)if(entry.asset&&!notebook.assets.includes(entry.asset))entry.asset=null;
  referenceCount=Math.max(referenceCount,refs);number=Math.max(number,takes);
  renderCollection()
 }
 function assets(){
  for(const u of visible)release(u);visible=[];
  $('assetList').replaceChildren();
  notebook.assets.forEach((f,i)=>{
   const row=document.createElement('div'),a=document.createElement('a'),address=url(f.data);
   visible.push(address);a.href=address;a.textContent=f.name;a.download=f.name;row.append(a);
   if(/\.(wav|mp3|m4a|ogg|flac|webm)$/i.test(f.name)){
    const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=address;row.append(player);
    row.append(button('Usa come riferimento',()=>{
     if(source?.rec||busy||staging)return;
     $('book').close();openEntry({asset:f,ref:true})
    }))
   }
   if(Number.isFinite(f.takeStart)){
    row.append(button('Usa nel brano · '+clock(f.takeStart,true),()=>{
     if(source?.rec||busy||staging)return;
     $('book').close();openEntry({asset:f,ref:false},false)
    }))
   }
   const drop=button('Rimuovi',()=>confirmRemoval(drop,()=>{notebook.assets.splice(i,1);refreshAudio();assets();store()}));
   row.append(drop);$('assetList').append(row)
  })
 }
 function unsaved(){return !!(notebook&&!notebook.id&&(notebook.notes||notebook.chats||notebook.assets.length))}
 function display(){
  pinStatus();
  $('notes').value=notebook.notes;$('chats').value=notebook.chats;
  $('bookTrack').textContent=track.title;$('bookSave').textContent=notebook.id?'Aggiorna':'Conserva qui';
  for(const k of ['withWords','withNotes','withChats'])$(k).checked=false;
  info(notebook.id?'Salvato in questo browser. Aggiorna per conservare le regolazioni del mixer.':'Scegli Conserva qui per salvare il brano e il quaderno in questo browser.');
  assets()
 }
 const resumeKey='dgrm-karaoke-start-v1';
 function pinned(){try{return localStorage.getItem(resumeKey)}catch{return null}}
 function pinStatus(){
  $('resumeSong').disabled=!notebook.id;
  $('resumeSong').checked=!!notebook.id&&notebook.id===pinned();
  $('resumeInfo').textContent=!notebook.id?'Prima scegli Conserva qui.':$('resumeSong').checked?'Attivo su questo browser. Se lo condividi con altri, disattiva la riapertura.':'Il brano si riaprirà solo se attivi questa opzione.'
 }
 $('resumeSong').onchange=async()=>{
  if(!notebook.id)return;
  const on=$('resumeSong').checked,book=notebook;
  try{
   if(on){
    await store(true);
    if(book!==notebook||!$('resumeSong').checked)return;
    if($('bookSave').textContent==='Riprova')throw Error('save');
    localStorage.setItem(resumeKey,book.id)
   }else if(pinned()===book.id)localStorage.removeItem(resumeKey);
   pinStatus()
  }catch{pinStatus();$('resumeInfo').textContent='Il browser non ha salvato la preferenza. Usa Brani per riaprire il progetto.'}
 };
 async function restore(id,auto=false){
  if(busy||source?.rec||staging)return;
  if(!auto&&unsaved()&&!confirm('Aprire questo brano e lasciare gli appunti non salvati?'))return;
  busy=true;syncControls();
  if(auto)tell('Apro il tuo brano dal dispositivo…');
  try{
   await saving;
   const [audio,page]=await Promise.all([read('music',id),read('pages',id)]);
   if(!audio||!page)throw Error('missing');
   const {meta,back,lead}=await unpack(audio),tracks=meta.demo?null:[await decode(back),lead?await decode(lead):null];
   const duration=meta.demo?36:tracks[0].duration;
   const parsed=parse(meta.lyrics,duration);quiet();
   mount({...meta,back,guide:lead,tracks,duration,cues:parsed.cues});
   notebook=page;refreshAudio();
   if(!auto){display();$('book').close()}
   tell(tracks?.[1]&&!$('example').hidden?'Ascolta e canta per sentire l’esempio. Dopo quattro battiti tocca a te.':'Progetto riaperto dal dispositivo. Premi Ascolta o Registra.')
  }catch{
   (auto?tell:info)('Non riesco ad aprire il progetto locale. Riprova da Quaderno o con il file .dgrm.')
  }finally{busy=false;syncControls()}
 }
 async function archive(){
  const box=$('books');box.replaceChildren();await saving;
  try{
   const items=await read('titles');
   if(!items.length){box.textContent='Ancora vuoto. Scegli Conserva qui sul brano aperto.';return}
   for(const item of items.sort((a,b)=>b.when-a.when)){
    const el=document.createElement('div'),b=document.createElement('b'),row=document.createElement('div');row.className='row';b.textContent=item.title;
    const open=button('Apri e canta',()=>restore(item.id));
    const drop=button('Rimuovi',()=>confirmRemoval(drop,async()=>{
     try{
      await saving;await transaction(['titles','music','pages'],'readwrite',db=>{for(const k of ['titles','music','pages'])db(k).delete(item.id)});
      if(pinned()===item.id)localStorage.removeItem(resumeKey);
      if(notebook.id===item.id){notebook.id=null;display()}
      await archive();info('Copia rimossa dal browser. I file scaricati restano sul dispositivo.')
     }catch{error()}
    }));
    row.append(open,drop);el.append(b,row);box.append(el)
   }
  }catch{error()}
 }
 function promptText(){
  let txt='Aiutami a preparare una prova di canto da '+clock(from,true)+' a '+clock(to,true)+'. Il conteggio è a '+track.bpm+' BPM. Suggerisci dove respirare e come mantenere il mio timbro naturale. Usa solo il materiale incluso. Se ti mancano i tempi non inventarli.';
  if($('withWords').checked)txt+='\n\n'+(track.estimated?'Versi con tempi provvisori':'Testo a tempo')+'\n'+lrc(track.cues);
  if($('withNotes').checked)txt+='\n\nAppunti\n'+notebook.notes;
  if($('withChats').checked)txt+='\n\nConversazione di riferimento\n'+notebook.chats;
  $('prompt').value=txt
 }
 function pane(id){
  document.querySelectorAll('[data-book]').forEach(b=>{const on=b.dataset.book===id;b.setAttribute('aria-pressed',String(on));$(b.dataset.book).hidden=!on});
  if(id==='archive')archive();
  if(id==='transfer')promptText()
 }
 $('bookOpen').onclick=()=>{
  if(source?.rec||busy||staging)return;
  stop('pause');quiet();display();pane('pages');$('book').showModal()
 };
 $('book').addEventListener('close',()=>{document.querySelectorAll('#assetList audio').forEach(p=>p.pause());$('prompt').value=''});
 document.querySelectorAll('[data-book]').forEach(b=>b.onclick=()=>pane(b.dataset.book));
 $('bookSave').onclick=()=>{
  if(!notebook.id)notebook.id=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  store(true).then(pinStatus)
 };
 for(const k of ['notes','chats'])$(k).oninput=()=>{notebook[k]=$(k).value;store()};
 $('addTime').onclick=()=>{const t=$('notes');t.setRangeText('['+clock(position,true)+'] ',t.selectionStart,t.selectionEnd,'end');t.oninput();t.focus()};
 $('exportNotes').onclick=()=>save(new Blob([track.title+'\n\n'+notebook.notes+'\n\nChat\n'+notebook.chats],{type:'text/plain;charset=utf-8'}),nameOf(track.title)+'-appunti.txt');
 $('importChat').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  const book=notebook;
  if(f.size>800000||!/[.](md|txt)$/i.test(f.name)){info('Scegli una chat TXT o MD fino a 800 kB.');return}
  const text=await f.text();if(book!==notebook)return;
  const next=book.chats+'\n'+text;
  if(next.length>240000){info('La chat supera 240.000 caratteri. Incolla un estratto.');return}
  $('chats').value=next.trim();$('chats').oninput()
 };
 $('assets').onchange=e=>{
  const files=Array.from(e.target.files);e.target.value='';
  if(files.some(f=>!/[.](pdf|jpe?g|png|midi?|musicxml|mxl|mp3|m4a|wav|ogg|flac|webm)$/i.test(f.name))||
    files.reduce((a,f)=>a+f.size,0)+notebook.assets.reduce((a,f)=>a+f.data.size,0)>120*1024*1024){
    info('Scegli immagini, PDF, MIDI, MusicXML o audio. Massimo 120 MiB per quaderno.');return
  }
  for(const f of files)notebook.assets.push({name:f.name,data:f});
  refreshAudio();assets();store()
 };
 for(const k of ['withWords','withNotes','withChats'])$(k).onchange=promptText;
 $('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('prompt').value);info('Richiesta copiata. Incollala solo nella chat che scegli tu.')}
  catch{$('prompt').focus();$('prompt').select();info('Testo selezionato. Usa Copia per portarlo nella chat.')}
 };
 function take(el,dry,rate,name,takeStart,fromBook,ranges,entry){
  // I silenzi aggiunti per completare il brano non contano come tempo di registrazione.
  const [offset,stop]=ranges?ranges.reduce((a,b)=>a[1]-a[0]>=b[1]-b[0]?a:b):[0,dry.length];
  const selected=voiceWindow(dry.subarray(offset,stop),rate);
  const links=el.querySelector('.takeFiles');
  if(!selected){
   const hint=document.createElement('small');hint.textContent='Per Voices in Suno registra almeno 15 secondi di seguito.';el.append(hint)
  }else{
   const cut=button('Voce per Suno',()=>{
    if(source?.rec)return;
    const start=offset+selected.start,end=offset+selected.end,clip=wav(dry.subarray(start,end),rate),href=url(clip);
    const div=document.createElement('div');div.className='voiceSample';
    div.innerHTML='<small></small><audio controls aria-label="Anteprima voce per Suno"></audio><div class="row"><a class="download">Salva WAV</a><a href="https://suno.com/create" target="_blank" rel="noopener noreferrer">Apri Suno</a></div>';
    div.querySelector('small').textContent=(end-start===dry.length?'Voce intera':'Estratto da '+clock(start/rate,true))+' · '+clock((end-start)/rate,true)+'. Ascolta prima di importare in Voices.';
    const a=div.querySelector('.download');a.href=href;a.download=name+'-Suno.wav';div.querySelector('audio').src=href;
    el.append(div);cut.hidden=true;el.addEventListener('discard',()=>release(href),{once:true})
   });links.append(cut)
  }
  if(fromBook)return;
  const owner=notebook;
  const keep=button('Nel quaderno',()=>{
   if(source?.rec||busy||staging)return;
   if(owner!==notebook){tell('La presa appartiene a un altro brano. Salva il WAV e allegalo al suo quaderno.');return}
   const data=wav(dry,rate);
   if(data.size+owner.assets.reduce((a,f)=>a+f.data.size,0)>120*1024*1024){tell('Quaderno pieno. Scarica il WAV della voce.');return}
   const asset={name:name+'-voce.wav',data,takeStart,duration:dry.length/rate,kind:entry?.ref?'reference':'take'};
   owner.assets.push(asset);
   if(entry)entry.asset=asset;
   refreshAudio();keep.hidden=true;$('bookOpen').click();store()
  });links.append(keep)
 }
 window.addEventListener('beforeunload',event=>{if(unsaved()){event.preventDefault();event.returnValue=''}});
 const startup=pinned();
 notebook=reset();
 return {ready:startup?restore(startup,true):Promise.resolve(),unsaved,mount(){notebook=reset()},updated(){if(notebook?.id)store(true)},take}
})();

