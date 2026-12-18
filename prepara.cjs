#!/usr/bin/env node
// Uso locale. Richiede solo Node 18 o successivo. Nessuna richiesta HTTP.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const M=require('./musica.js');
async function run(args) {
  const keys=['--base','--testo','--guida','--titolo','--bpm','--out','--inizio','--fine'];
  const help='node prepara.cjs --base base.mp3 --testo brano.lrc --out prova.dgrm [--guida voce.wav] [--bpm 120] [--titolo Brano] [--inizio 10 --fine 30]';
  if(!args.length||args.includes('--help'))return console.log(help);
  const a={};
  while(args.length){
    const key=args.shift(),value=args.shift();
    if(!keys.includes(key)||a[key]||!value||value.startsWith('--')) throw Error(help);
    a[key]=value;
  }
  if(!a['--base']||!a['--out']?.toLowerCase().endsWith('.dgrm'))throw Error(help);
  function local(file,max,ext){
    if(!ext.test(file))throw Error('Formato file non previsto.');
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.size>max||stat.size===0)throw Error('File vuoto, troppo grande o non regolare.');
    return fs.readFileSync(file);
  }
  const music=f=>new Blob([local(f,M.maxBytes,/\.(wav|mp3|m4a|aac|ogg|flac|webm)$/i)]);
  const back=music(a['--base']),lead=a['--guida']?music(a['--guida']):null;
  const lyrics=a['--testo']?local(a['--testo'],320000,/\.(txt|lrc)$/i).toString('utf8'):'';
  const bpm=Number(a['--bpm']||120);
  if(!Number.isFinite(bpm)||bpm<40||bpm>240)throw Error('BPM fuori intervallo.');
  const title=(a['--titolo']||path.parse(a['--base']).name).slice(0,180);
  const meta={title,lyrics,bpm,base:75,lead:lead?56:0,demo:false,ticks:true,estimated:M.parse(lyrics,900).estimated};
  if(a['--inizio']||a['--fine']){
    const start=M.seconds(a['--inizio']),end=M.seconds(a['--fine']);
    if(!(start>=0&&end-start>=.25&&end<=900))throw Error('Selezione non valida.');
    meta.from=start;meta.to=end;
  }
  const out=M.pack(meta,back,lead);
  fs.writeFileSync(a['--out'],new Uint8Array(await out.arrayBuffer()),{flag:'wx',mode:0o600});
  console.log('Progetto creato. Scegli Apri brano nello studio e seleziona il file .dgrm.');
}
run(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1});
