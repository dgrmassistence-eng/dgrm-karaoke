/* Studio DGRM · MIT. Audio, testi e formato portabile. Nessun accesso alla rete. */
'use strict';
const Music = (() => {
  const maxBytes = 120 * 1024 * 1024;
  const clamp = (n,lo,hi) => Math.min(hi, Math.max(lo,n));
  function clock(t,precise=false) {
    const n=Math.max(0,precise?Math.round(t*100):Math.floor(t)*100);
    return Math.floor(n/6000)+':'+String(Math.floor(n/100)%60).padStart(2,'0')+
      (precise&&n%100?'.'+String(n%100).padStart(2,'0'):'');
  }
  function seconds(text) {
    const m=/^(?:(\d{1,3}):)?(\d{1,4}(?:\.\d{1,3})?)$/.exec(String(text).trim().replace(',','.'));
    return m && (!m[1]||+m[2]<60) ? Number(m[1]||0)*60+Number(m[2]) : NaN;
  }
  function parse(text,duration) {
    if(typeof text!=='string'||text.length>80000)throw Error('Il testo supera 80.000 caratteri.');
    const timed=[],plain=[];
    let offset=0;
    for(const raw of text.split(/\r?\n/)){
      const s=raw.trim(); if(!s)continue;
      const shift=s.match(/^\[offset:([+-]?\d+)\]$/i);
      if(shift){offset=Number(shift[1])/1000;continue}
      const stamps=[...s.matchAll(/\[(\d{1,3}:[0-5]\d(?:[.,:]\d{1,3})?)\]/g)];
      if(!stamps.length&&/^\[[^\]]+\]$/.test(s))continue;
      const body=s.replace(/^(\s*\[\d+:[^\]]+\])+\s*/,'').trim();
      const tags=/<(\d{1,3}:[0-5]\d(?:[.,]\d{1,3})?)>/g;
      const line=stamps.length?body.replace(tags,'').trim():body;
      if(line.length>320)throw Error('Dividi il testo in versi di massimo 320 caratteri.');
      if(stamps.length)for(const m of stamps){
        const t=seconds(m[1].replace(/:(\d{1,3})$/,(last,f)=>m[1].split(':').length===3?'.'+f:last));
        const cue={t,line};
        if(stamps.length===1&&body!==line){
          const parts=body.split(tags),words=[];
          for(let i=0;i<parts.length;i+=2){
            const at=i?seconds(parts[i-1]):t,word=parts[i].trim();
            if(at<t||at<=(words.at(-1)?.t??-1))throw Error('I tempi delle parole devono essere in ordine.');
            if(word)words.push({t:at,text:word});
            else if(i&&i===parts.length-1)cue.end=at
          }
          if(words.length)cue.words=words
        }
        timed.push(cue)
      }
      else plain.push(line);
    }
    if(timed.length+plain.length>1200)throw Error('Puoi aprire fino a 1.200 versi.');
    if(timed.length&&plain.length)throw Error('Alcuni versi non hanno un tempo. Usa un LRC completo o un testo senza tempi.');
    if(timed.length){
      const shift=t=>Math.max(0,t+offset);
      const cues=timed.filter(c=>c.t+offset<duration).map(c=>{
        c.t=shift(c.t);
        if(c.words)c.words=c.words.map(w=>({...w,t:shift(w.t)}));
        if(c.end!==undefined)c.end=shift(c.end);
        return c
      }).sort((a,b)=>a.t-b.t);
      cues.forEach((c,i)=>{
        if(!c.words)return;
        const limit=cues[i+1]?.t??duration;
        if(c.words.at(-1).t>=limit||c.words.some((w,j)=>j&&w.t<=c.words[j-1].t))
          throw Error('Una parola supera il verso. Verifica i tempi del testo.');
        if(c.end!==undefined)c.end=Math.min(c.end,limit)
      });
      if(!cues.some(c=>c.line))throw Error('Nessun verso rientra nella durata del brano.');
      return {cues,estimated:false};
    }
    return {cues:plain.map((line,i)=>({line,t:i*duration/plain.length})),estimated:plain.length>0};
  }
  function stamp(t){
      const n=Math.round(t*100);
      return String(Math.floor(n/6000)).padStart(2,'0')+':'+String(Math.floor(n/100)%60).padStart(2,'0')+'.'+String(n%100).padStart(2,'0')
  }
  function lrc(cues){
    return cues.map(({line,t,words,end})=>{
      const body=words?words.map(w=>(w.t===t?'':'<'+stamp(w.t)+'>')+w.text).join(' ')+(end?'<'+stamp(end)+'>':''):line;
      return '['+stamp(t)+']'+body;
    }).join('\n')+'\n';
  }
  // Autocorrelazione normalizzata su brevi finestre della sola guida.
  // Non si legge il microfono. In assenza di una nota stabile il campo resta vuoto.
  function pitch(buffer,start,end){
    if(!buffer||end<=start||start>=buffer.duration)return null;
    const data=buffer.getChannelData(0),step=Math.max(1,Math.round(buffer.sampleRate/6000));
    const rate=buffer.sampleRate/step,n=Math.round(rate*.047),x=new Float32Array(n);
    const votes=[];
    for(let k=0;k<6;k++){
      const t=start+Math.min(.46,end-start)*(.12+k*.14);
      const first=Math.round(t*buffer.sampleRate)-Math.floor(n/2)*step;
      if(first<0||first+n*step>=data.length)continue;
      let mean=0,power=0;
      for(let j=0;j<n;j++){
        let value=0;
        for(let l=0;l<step;l++)value+=data[first+j*step+l];
        x[j]=value/step;mean+=x[j]
      }
      for(let j=0;j<n;j++){x[j]-=mean/n;power+=x[j]*x[j]}
      if(power/n<.000012)continue;
      let peak=.61,lag=0,prev=0,older=0;
      for(let d=Math.floor(rate/880)-1;d<=Math.ceil(rate/75)+1;d++){
        let dot=0,sq=0;
        for(let j=d;j<n;j++){const a=x[j],b=x[j-d];dot+=a*b;sq+=a*a+b*b}
        const r=2*dot/(sq+1e-10);
        if(prev>older&&prev>=r&&prev-.0019*d>peak){
          peak=prev-.0019*d;lag=d-1+.5*(r-older)/(2*prev-older-r)
        }
        older=prev;prev=r
      }
      if(lag)votes.push({midi:69+12*Math.log2(rate/lag/440),weight:peak*Math.sqrt(power)})
    }
    if(votes.length<2)return null;
    let best=0,note=null;
    for(const v of votes){
      const near=votes.filter(p=>Math.abs(p.midi-v.midi)<1.15);
      const score=near.reduce((s,p)=>s+p.weight,0);
      if(near.length>=2&&score>best){best=score;note=Math.round(near.reduce((s,p)=>s+p.midi*p.weight,0)/score)}
    }
    return note
  }
  function noteName(note){
    return note==null?'':['Do','Re♭','Re','Mi♭','Mi','Fa','Sol♭','Sol','La♭','La','Si♭','Si'][note%12]
  }
  function phrase(cue,limit,guide){
    if(!cue?.line)return [];
    const end=Math.min(cue.end??limit,limit),tokens=cue.line.trim().split(/\s+/);
    const weights=tokens.map(t=>Math.max(1,(t.match(/[aeiouàèéìòù]+/gi)||[]).length));
    const unit=(end-cue.t)/weights.reduce((a,b)=>a+b,0);
    let cursor=cue.t;
    const words=cue.words||tokens.map((text,i)=>{const t=cursor;cursor+=unit*weights[i];return {t,text}});
    return words.map(({t,text},i)=>{
      const stop=words[i+1]?.t??end;
      return {t,text,stop,note:noteName(pitch(guide,t,stop))}
    })
  }
  // Indizio di ritornello: più versi ripetuti in due sezioni, con piccole variazioni.
  function chorus(cues,duration){
    const lines=cues.map(c=>c.line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim());
    let best=null,score=0;
    for(let i=0;i<lines.length-1;i++){
      if(!lines[i]||!lines[i+1])continue;
      for(let j=i+2;j<lines.length-1;j++){
        if(lines[j]!==lines[i]||lines[j+1]!==lines[i+1]||cues[j].t-cues[i].t<6)continue;
        let last=1,points=2;
        for(let k=2;k<Math.min(16,j-i,lines.length-j);k++){
          if(!lines[i+k]||!lines[j+k]||cues[i+k].t-cues[i].t>42||k-last>2)break;
          if(lines[i+k]===lines[j+k]){last=k;points++}
        }
        const from=cues[i].t,to=cues[i+last+1]?.t??duration;
        if(points>=3&&points>score&&to-from>=5&&to<=duration){
          best={from,to};score=points
        }
      }
    }
    return best
  }
  // Cerca il primo suono sostenuto per non confrontare due introduzioni mute.
  function firstSound(samples,rate){
    const levels=energyFrames(samples,rate);
    let peak=0;for(const value of levels)peak=Math.max(peak,value);
    const floor=Math.max(.0008,peak*.08);
    let run=0;
    for(let i=0;i<levels.length;i++){
      run=levels[i]>=floor?run+1:0;
      if(run===4)return Math.max(0,(i-3)*Math.round(rate*.02)/rate-.18)
    }
    return 0
  }
  function example(cues,start,end){
    const lines=cues.filter(c=>c.line&&c.t>=start-.01&&c.t<end);
    if(!lines.length)return null;
    const first=Math.max(start,lines[0].t),last=lines[1]&&lines[1].t-first<3?1:0;
    const until=Math.min(end,first+8,lines[last].end??lines[last+1]?.t??end);
    return until-first>=.25?{first,until}:null
  }
  // Profilo acustico della presa. Stime descrittive, senza riconoscimento del cantante.
  function energyFrames(x,rate,offset=0,length=x.length-offset){
    const step=Math.round(.02*rate),values=[];
    for(let i=0;i<length;i+=step){
      const end=Math.min(length,i+step);let power=0;
      for(let j=i;j<end;j++)power+=(x[offset+j]||0)**2;
      values.push(Math.sqrt(power/(end-i)))
    }
    return values
  }
  function quantile(sorted,q){return sorted[Math.round(q*(sorted.length-1))]}
  function timing(a,b){
    if(!b||a.length<80)return null;
    // Confronto delle variazioni del livello, entro 220 ms. Nessuna correzione del tempo.
    const normalize=arr=>{
      const top=quantile(arr.slice().sort((x,y)=>x-y),.9);
      return arr.map(v=>Math.log1p(12*v/(top+.00001)))
    };
    const x=normalize(a),y=normalize(b),scores=[];
    for(let d=-11;d<=11;d++){
      let xx=0,yy=0,xy=0,ax=0,ay=0;const len=x.length-22;
      for(let i=11;i<x.length-11;i++){
        const p=x[i+d],q=y[i];xx+=p*p;yy+=q*q;xy+=p*q;ax+=p;ay+=q
      }
      scores.push((xy-ax*ay/len)/Math.sqrt(Math.max(1e-10,(xx-ax*ax/len)*(yy-ay*ay/len))))
    }
    const best=Math.max(...scores),idx=scores.indexOf(best);
    if(best<.42||idx===0||idx===22||best-quantile(scores.slice().sort((x,y)=>x-y),.5)<.065)return null;
    return (idx-11)*20
  }
  // Baricentro dello spettro di potenza, fra 80 Hz e 5 kHz, su finestre sonore.
  function centroid(x,rate,mid){
    const n=1024,real=new Float64Array(n),im=new Float64Array(n);
    for(let j=0;j<n;j++)real[j]=(x[mid+j-n/2]||0)*(.5-.5*Math.cos(2*Math.PI*j/n));
    for(let i=1,j=0;i<n;i++){
      let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
      if(i<j){const tmp=real[i];real[i]=real[j];real[j]=tmp}
    }
    for(let size=2;size<=n;size*=2){
      const h=size/2;
      for(let j=0;j<h;j++){
        const angle=-2*Math.PI*j/size,c=Math.cos(angle),s=Math.sin(angle);
        for(let i=j;i<n;i+=size){
          const k=i+h,a=real[k]*c-im[k]*s,b=real[k]*s+im[k]*c;
          real[k]=real[i]-a;im[k]=im[i]-b;real[i]+=a;im[i]+=b
        }
      }
    }
    let mass=0,moment=0;
    for(let i=Math.ceil(80*n/rate);i<=Math.min(n/2,Math.floor(5000*n/rate));i++){
      const e=real[i]**2+im[i]**2;mass+=e;moment+=e*i*rate/n
    }
    return mass>1e-8?moment/mass:null
  }
  function analyzeVoice(dry,rate,guide,start=0){
    const db=x=>Math.round(20*Math.log10(Math.max(.000001,x)));
    const duration=dry.length/rate,levels=energyFrames(dry,rate),step=Math.round(.02*rate);
    const sorted=levels.slice().sort((a,b)=>a-b),loud=quantile(sorted,.95)||0;
    const floor=Math.max(.0008,loud*.10);
    let peak=0,clipped=0,active=0,power=0;
    for(const sample of dry){const p=Math.abs(sample);peak=Math.max(peak,p);if(p>.998)clipped++}
    for(const energy of levels)if(energy>floor){active++;power+=energy*energy}
    const average=Math.sqrt(power/Math.max(1,active)),notes=[],centers=[];
    const voice={sampleRate:rate,duration,getChannelData:()=>dry};
    const stride=Math.max(4,Math.ceil(levels.length/150));
    for(let i=0;i<levels.length;i+=stride){
      if(levels[i]<floor)continue;
      const t=i*step/rate,note=pitch(voice,t,Math.min(t+.10,duration));
      if(note==null)continue;
      const center=centroid(dry,rate,i*step+Math.round(.04*rate));
      if(center!=null){notes.push(note);centers.push(center)}
    }
    notes.sort((a,b)=>a-b);centers.sort((a,b)=>a-b);
    const enough=notes.length>=4&&active>=16&&peak>.005;
    const reference=guide&&guide.sampleRate===rate&&guide.duration+.01>=start+duration
      ?energyFrames(guide.getChannelData(0),rate,Math.round(start*rate),dry.length):null;
    const lag=enough?timing(levels,reference):null;
    const name=n=>noteName(n)+(Math.floor(n/12)-1);
    const tip=clipped>2||peak>.995?'Il livello sfiora il limite. Allontanati un po’ dal microfono.':
      db(peak)<-26?'Segnale basso. Avvicinati al microfono e riprova con le cuffie.':
      !enough?'Poche note stabili. Riprova con una frase continua e la base in cuffia.':
      lag!=null&&Math.abs(lag)>=80?'Prova il conteggio con cuffie a filo. Una parte dello scarto può dipendere dal dispositivo.':
      'Confronta il mix con la voce sola. Nella prossima presa conserva il tuo modo di pronunciare le parole.';
    return {durata:Math.round(duration*100)/100,piccoDb:db(peak),livelloDb:active?db(average):null,
      notaCentrale:enough?name(quantile(notes,.5)):null,
      zona:enough?[name(quantile(notes,.15)),name(quantile(notes,.85))]:null,
      centroSpettraleHz:enough?Math.round(quantile(centers,.5)):null,scartoMs:lag,consiglio:tip}
  }
  // Memo indipendenti dal brano. Nessuna correzione di intonazione o durata.
  function joinMemos(parts,rate){
    const gap=Math.round(rate*.35);
    if(!parts.length)throw Error('Scegli un memo vocale.');
    const length=parts.reduce((n,x)=>n+x.length,0)+gap*(parts.length-1);
    if(length>900*rate)throw Error('Scegli fino a 15 minuti di memo complessivi.');
    const samples=parts.length===1?parts[0]:new Float32Array(length),starts=[];
    let cursor=0;
    for(const [i,x] of parts.entries()){
      let peak=0;
      for(const value of x)peak=Math.max(peak,Math.abs(value));
      if(!(peak>=.00005))throw Error('Il memo '+(i+1)+' sembra muto. Controlla il file.');
      starts.push(cursor/rate);
      if(parts.length>1){
        samples.set(x,cursor);
        const n=Math.min(Math.floor(x.length/2),Math.round(rate*.005));
        for(let j=0;j<n;j++){
          if(i>0)samples[cursor+j]*=j/n;
          if(i<parts.length-1)samples[cursor+x.length-1-j]*=j/n
        }
      }
      cursor+=x.length+gap
    }
    return {samples,starts}
  }
  // Le prese sono ordinate dall'originale all'ultima correzione.
  function layout(takes,rate,length){
    const clips=[],ranges=[];
    for(const take of takes){
      const start=Math.round(take.start*rate);
      if(!Number.isSafeInteger(start)||start<0||start>=length||!take.dry?.length)continue;
      const end=Math.min(length,start+take.dry.length);
      clips.push({start,end,dry:take.dry});
      ranges.push([start,end])
    }
    const merged=[];
    for(const [a,b] of ranges.sort((x,y)=>x[0]-y[0])){
      const last=merged[merged.length-1];
      if(last&&a<=last[1])last[1]=Math.max(last[1],b);
      else merged.push([a,b])
    }
    return {clips,merged,rate,length,covered:merged.reduce((n,[a,b])=>n+b-a,0)}
  }
  function assemble({clips,length,rate}){
    const voice=new Float32Array(length);
    for(const {start,end,dry} of clips){
      // Solo i bordi interni sfumano per 6 ms. Gli originali rimangono intatti.
      const size=end-start,fade=Math.min(Math.round(rate*.006),Math.floor(size/2));
      const left=start?fade:0,right=end<length?fade:0;
      voice.set(dry.subarray(left,size-right),start+left);
      for(let j=0;j<fade;j++){
        const weight=(j+1)/(fade+1);
        if(left)voice[start+j]+=(dry[j]-voice[start+j])*weight;
        if(right)voice[end-j-1]+=(dry[size-j-1]-voice[end-j-1])*weight
      }
    }
    return voice
  }
  // Mix PCM stereo. Nessun allineamento forzato. Il WAV asciutto rimane separato.
  function voiceMix(dry,rate,base,start,volume,report){
    const offset=Math.round(start*rate),left=base.getChannelData(0),right=base.getChannelData(Math.min(1,base.numberOfChannels-1));
    const gain=clamp(10**((-16-(report.livelloDb??-16))/20),.25,9);
    const n=dry.length,ab=pcmHeader(n,rate,2),view=new DataView(ab);
    const hp=Math.exp(-2*Math.PI*62/rate),attack=Math.exp(-1/(.005*rate)),release=Math.exp(-1/(.13*rate));
    let before=0,filtered=0,envelope=0;
    for(let i=0;i<n;i++){
      filtered=hp*(filtered+dry[i]-before);before=dry[i];
      const strength=Math.abs(filtered)*gain,coeff=strength>envelope?attack:release;
      envelope=strength+(envelope-strength)*coeff;
      const direct=filtered*gain/Math.sqrt(Math.max(1,envelope/.37));
      const bed=volume*(1-.23*clamp(envelope/.18,0,1));
      const a=direct+bed*(left[i+offset]||0),b=direct+bed*(right[i+offset]||0);
      const peak=Math.max(Math.abs(a),Math.abs(b)),factor=peak>.81?(.81+.16*Math.tanh((peak-.81)/.16))/peak:1;
      view.setInt16(44+4*i,Math.round(32767*a*factor),true);
      view.setInt16(46+4*i,Math.round(32767*b*factor),true)
    }
    return new Blob([ab],{type:'audio/wav'})
  }
  function pcmHeader(count,rate,channels){
    const size=count*channels*2,ab=new ArrayBuffer(size+44),view=new DataView(ab);
    const str=(i,s)=>{for(let k=0;k<s.length;k++)view.setUint8(i+k,s.charCodeAt(k))};
    const int=(i,n)=>view.setUint32(i,n,true),short=(i,n)=>view.setUint16(i,n,true);
    str(0,'RIFF');int(4,size+36);str(8,'WAVEfmt ');int(16,16);short(20,1);short(22,channels);
    int(24,rate);int(28,rate*2*channels);short(32,2*channels);short(34,16);str(36,'data');int(40,size);
    return ab
  }
  function wav(samples,rate){
    const ab=pcmHeader(samples.length,rate,1),view=new DataView(ab);
    for(let i=0;i<samples.length;i++)view.setInt16(44+2*i,Math.round(32767*clamp(samples[i],-1,1)),true);
    return new Blob([ab],{type:'audio/wav'});
  }
  // Il file contiene un'intestazione UTF-8 seguita dai byte originali della base e della guida.
  function pack(meta,back,lead) {
    const json=new TextEncoder().encode(JSON.stringify({...meta,baseBytes:back?.size||0,leadBytes:lead?.size||0}));
    if(json.length>500000)throw Error('Testo troppo lungo per il progetto.');
    const n=new DataView(new ArrayBuffer(4));n.setUint32(0,json.length,true);
    return new Blob(['DGRM1',n.buffer,json,back||'',lead||''],{type:'application/octet-stream'});
  }
  async function unpack(file) {
    if(file.size<10||file.size>2*maxBytes+500009||await file.slice(0,5).text()!=='DGRM1')throw Error('Formato progetto non riconosciuto.');
    const len=new DataView(await file.slice(5,9).arrayBuffer()).getUint32(0,true);
    if(len>500000||len+9>file.size)throw Error('Intestazione del progetto non valida.');
    const meta=JSON.parse(await file.slice(9,9+len).text());
    const {baseBytes:a,leadBytes:b,title,lyrics,bpm,demo}=meta||{};
    if(![a,b].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=maxBytes)||a+b+len+9!==file.size||
       typeof title!=='string'||title.length>200||typeof lyrics!=='string'||lyrics.length>80000||
       !Number.isFinite(bpm)||bpm<40||bpm>240||(demo===true?(a||b):!a))throw Error('Progetto non valido o incompleto.');
    return {meta,back:a?file.slice(9+len,9+len+a):null,lead:b?file.slice(9+len+a):null};
  }
  const demoText=`[00:04.00]La città si accende piano
[00:06.00]sotto i passi di chi va.
[00:08.00]Ho una radio nella mano,
[00:10.00]prende solo a metà.
[00:12.00]Il semaforo è arancione,
[00:14.00]non c’è un’auto da un po’.
[00:16.00]Parte la nostra canzone,
[00:18.00]la seconda voce la farò.
[00:20.00]Fuori orario, fuori tempo,
[00:22.00]resta ancora un po’ con me.
[00:24.00]Batti il piede sul cemento,
[00:26.00]il ritornello tocca a te.
[00:28.00]Fuori orario, fuori tempo,
[00:30.00]resta ancora un po’ con me.
[00:32.00]Batti il piede sul cemento,
[00:34.00]il ritornello tocca a te.`;
  // Un piccolo arrangiamento deterministico, con batteria, basso, chitarra e linea guida.
  function demo(ctx) {
    const r=ctx.sampleRate,n=Math.round(36*r),p=2*Math.PI;
    const tracks=[0,1].map(()=>ctx.createBuffer(1,n,r)),[bed,mel]=tracks.map(x=>x.getChannelData(0));
    let seed=73;
    const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648)-1;
    const freq=m=>440*2**((m-69)/12);
    function fill(dest,time,d,fn){
      const start=Math.round(time*r),limit=Math.min(n-start,Math.floor(r*d));
      for(let j=0;j<limit;j++)dest[start+j]+=fn(j/r)*Math.min(1,j/(r*.003),(limit-j)/(r*.018));
    }
    function note(dest,time,d,m,v,type){
      const w=freq(m)*p;
      fill(dest,time,d,t=>{
        const ph=w*t;
        if(type==='bass')return v*(Math.sin(ph)+.25*Math.sin(2*ph))*Math.exp(-2.6*t);
        if(type==='pluck')return v*(Math.sin(ph)+.43*Math.sin(2.004*ph)+.23*Math.sin(3*ph)+.16*Math.sin(4*ph))*Math.exp(-5*t);
        return v*(Math.sin(ph+.033*Math.sin(32*t))+.24*Math.sin(2*ph)+.095*Math.sin(3*ph))*Math.exp(-1.5*t);
      })
    }
    const chords=[[50,54,57,61],[45,52,57,61],[47,54,57,62],[43,50,54,59]];
    const tune=[[66,66,64,62,64,66,69],[69,68,66,64,61],[62,64,66,69,66,64],[62,59,62,64,62],[69,69,71,69,66,64,66],[64,66,69,68,64,61],[66,66,69,71,69,66,64],[62,64,66,64,62,59,62]];
    for(let bar=0;bar<18;bar++){
      const origin=bar*2,chorus=bar>=10,chord=chords[(bar+2)%4];
      for(let k=0;k<8;k++){
        const t=origin+.25*k;
        if(k===0||k===4||k===3&&bar%2||k===7&&chorus)
          fill(bed,t,.28,x=>.58*Math.sin(p*(51*x+2.7*(1-Math.exp(-33*x))))*Math.exp(-13*x));
        if(k===2||k===6)
          fill(bed,t,.18,x=>(.41*noise()+.22*Math.sin(190*p*x))*Math.exp(-19*x));
        let last=0;
        fill(bed,t,k===7?.13:.075,x=>{const a=noise(),b=a-last;last=a;return (k%2?.105:.065)*b*Math.exp(-42*x)});
        if([0,3,4,6].includes(k))note(bed,t,.42,chord[0]-12+(k===6?7:0),.225,'bass');
        if([0,3,6].includes(k)||chorus&&k===4)chord.forEach((v,i)=>note(bed,t+.009*i,.62,v+12,.084,'pluck'));
        if(k%2===1)note(bed,t+.008,.32,chord[(k-1)/2]+12,.069,'pluck');
      }
      if(bar>=2){
        const phrase=tune[(bar>=10?4:0)+(bar-2)%4];
        phrase.forEach((m,j)=>{const a=j/phrase.length*2,b=(j+1)/phrase.length*2;note(mel,origin+a,(b-a)*.94,m,.365,'guide')})
      }
    }
    for(let i=0;i<n;i++){bed[i]=Math.tanh(bed[i]*1.18)*.88;mel[i]+=(i>r*.22?mel[i-Math.floor(r*.22)]*.12:0)}
    return tracks;
  }
  return {clock,seconds,parse,lrc,clamp,wav,pack,unpack,demo,demoText,maxBytes,phrase,noteName,example,analyzeVoice,voiceMix,layout,assemble,joinMemos,chorus,firstSound};
})();
if(typeof module!=='undefined') module.exports=Music;
// Scegli una finestra continua sulla base dell'attività, senza intonare o trasformare la voce.
function voiceWindow(x,rate) {
 const step=Math.round(rate/10),n=Math.ceil(x.length/step);
 if(x.length<rate*15)return null;
 const power=new Float32Array(n);let peak=0;
 for(let j=0;j<n;j++){
  const end=Math.min((j+1)*step,x.length);let sum=0;
  for(let i=j*step;i<end;i+=4)sum+=x[i]*x[i];
  power[j]=Math.sqrt(sum*4/step);peak=Math.max(peak,power[j])
 }
 if(peak<.00005)return null;
 if(x.length<=rate*240)return {start:0,end:x.length};
 const floor=Math.max(.00005,peak*.055),span=rate*120,frames=Math.round(span/step);
 let sum=0,best=-1,start=0;
 for(let i=0;i<n;i++){
  sum+=Math.min(1,power[i]/floor);
  if(i>=frames)sum-=Math.min(1,power[i-frames]/floor);
  if(i>=frames-1&&sum>best){best=sum;start=Math.min(x.length-span,(i-frames+1)*step)}
 }
 return {start,end:start+span}
}
if(typeof module!=='undefined')module.exports.voiceWindow=voiceWindow;
