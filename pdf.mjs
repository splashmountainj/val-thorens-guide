// Writes the week as a real PDF file (A4), without any extra program. Only the standard PDF letters are used.
import fs from 'node:fs'
const photo=fs.readFileSync(new URL('pdf-header.jpg',import.meta.url))
// Letter widths of Helvetica and Helvetica-Bold, from space to ~, in thousandths of the letter size.
const W=['278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
 '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'].map(s=>s.split(' ').map(Number))
const SPECIAL={'€':128,'„':132,'…':133,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'−':150}
const bytes=s=>[...String(s)].map(c=>SPECIAL[c]??(c.charCodeAt(0)<256?c.charCodeAt(0):c.normalize('NFD').charCodeAt(0)<127?c.normalize('NFD').charCodeAt(0):63))
const width=(s,size,bold)=>[...String(s)].reduce((n,c)=>{const k=c.normalize('NFD').charCodeAt(0);return n+(W[bold?1:0][k-32]??(c==='ß'?611:c==='’'||c==='‘'?278:c==='°'?400:556))},0)*size/1000
const hex=s=>'<'+bytes(s).map(b=>b.toString(16).padStart(2,'0')).join('')+'>'
const rgb=c=>[1,3,5].map(i=>(parseInt(c.slice(i,i+2),16)/255).toFixed(3)).join(' ')
const INK='#0c2340',MID='#40586f',BLUE='#0b5cab',ICE='#e6f1fa',RED='#d42e1a',RULE='#cfdde9',SLOPE={green:'#16803f',blue:'#0a6fc2',red:'#d42e1a',black:'#1b1b1b'}
const T={
 en:{locale:'en-GB',week:'Your week in Val Thorens',guests:n=>n+(n>1?' guests':' guest'),booking:'Booking',weather:'Weather for your stay',usual:'Usual values of the last ten winters, with how often it snowed. The forecast starts on ',usualShort:'* Usual value, not a forecast.',plan:'Day by day',book:'Book early',snowy:n=>`${n*10}% snow`,cm:n=>n>0&&n<.5?'<1 cm':Math.round(n)+' cm',foot:'Check the open slopes on the day. Thesis prototype with an invented booking.',page:(a,b)=>`Page ${a} of ${b}`,sky:['Sunny','Partly sunny','Cloudy','Fog','Snow','Storm','Rain']},
 de:{locale:'de-DE',week:'Ihre Woche in Val Thorens',guests:n=>n+(n>1?' Gäste':' Gast'),booking:'Buchung',weather:'Wetter für Ihren Aufenthalt',usual:'Übliche Werte der letzten zehn Winter und wie oft es schneite. Die Vorhersage beginnt am ',usualShort:'* Üblicher Wert, keine Vorhersage.',plan:'Tag für Tag',book:'Früh buchen',snowy:n=>`${n*10} % Schnee`,cm:n=>n>0&&n<.5?'<1 cm':Math.round(n)+' cm',foot:'Prüfen Sie am selben Tag, welche Pisten offen sind. Prototyp einer Bachelorarbeit mit erfundener Buchung.',page:(a,b)=>`Seite ${a} von ${b}`,sky:['Sonnig','Teils sonnig','Bewölkt','Nebel','Schnee','Gewitter','Regen']}}
const skyWord=c=>c===0?0:c<3?1:c===3?2:c===45||c===48?3:[71,73,75,77,85,86].includes(c)?4:c>=95?5:6
export function weekPdf({booking:b,passes,weather,plan},lang='en',places=new Map()){
 const t=T[lang],day=(d,o)=>new Intl.DateTimeFormat(t.locale,{timeZone:'UTC',...o}).format(Date.parse(d)),L=44,R=551,pages=[]
 let out,y
 const rect=(x,y,w,h,c)=>out.push(`${rgb(c)} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`)
 const text=(s,x,y,size=10,{bold,color=INK}={})=>out.push(`BT ${rgb(color)} rg /F${bold?2:1} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${hex(s)} Tj ET`)
 const mid=(s,x,y,size,o={})=>text(s,x-width(s,size,o.bold)/2,y,size,o)
 const wrap=(s,max,size,bold)=>{const lines=[''];for(const w of String(s).split(' ')){const next=lines.at(-1)?lines.at(-1)+' '+w:w;if(width(next,size,bold)<=max||!lines.at(-1))lines[lines.length-1]=next;else lines.push(w)}return lines}
 const page=()=>{out=[];pages.push(out);y=798}
 const room=h=>{if(y-h<52)page()}
 const head=s=>{room(60);y-=20;text(s,L,y,14,{bold:true,color:BLUE});y-=7}
 page()
 out.push('q 0 762 595 80 re W n 595 0 0 150 0 726 cm /Im1 Do Q');rect(0,757,595,5,RED)
 y=727;text(t.week,L,y,23,{bold:true})
 y-=20;text(`${day(b.arrival,{weekday:'long',day:'numeric',month:'long'})} – ${day(b.departure,{weekday:'long',day:'numeric',month:'long'})} ${b.departure.slice(0,4)}`,L,y,11.5)
 y-=16;text(`${t.booking} ${b.number}, ${b.accommodation}, ${t.guests(b.guests)}`,L,y,10,{color:MID})
 // Ski passes
 const say=wrap(passes.text[lang],R-L-28,10),box=26+say.length*13.5
 y-=box+12;rect(L,y,R-L,box,ICE);text(passes.title[lang],L+14,y+box-17,11.5,{bold:true,color:passes.missing?'#9c2212':SLOPE.green});say.forEach((s,i)=>text(s,L+14,y+box-31-i*13.5,10))
 // Weather
 if(weather.days.length){
  head(t.weather);const n=weather.days.length,rows=Math.ceil(n/9),step=(R-L)/Math.min(n,9),real=weather.days.some(d=>d.real),usual=weather.days.some(d=>!d.real);let i=0
  for(let r=0;r<rows;r++){y-=54;for(const d of weather.days.slice(r*9,r*9+9)){const x=L+step*(i++%9)+step/2
   mid(day(d.date,{weekday:'short',day:'numeric'})+(real&&!d.real?' *':''),x,y+40,9,{bold:true});mid(`${d.high}° / ${d.low}°`.replaceAll('-','–'),x,y+26,10)
   mid(d.real?t.sky[skyWord(d.code)]:t.snowy(d.snowy),x,y+13,7.6,{color:MID});if(d.real)mid(t.cm(d.snow),x,y+2,8,{color:BLUE})}}
  if(usual){y-=10;text(real?t.usualShort:t.usual+day(weather.forecast_from,{day:'numeric',month:'long'})+'.',L,y,8.5,{color:MID})}
 }
 // Days
 head(t.plan)
 for(const d of plan.days.filter(d=>d.kind==='ski'||d.kind==='rest')){
  const x=L+66,max=R-x,title=d.title[lang],body=d.text?wrap(d.text[lang],max,9.5):[],act=d.activity?wrap(`${d.activity.name[lang]}: ${d.activity.check[lang]}`,max,9.5):[],h=24+(d.slopes.length?14:0)+(body.length+act.length)*12
  room(h);out.push(`${rgb(RULE)} RG .6 w ${L} ${y.toFixed(1)} m ${R} ${y.toFixed(1)} l S`)
  let line=y-16;text(day(d.date,{weekday:'short'}),L,line,10,{color:MID});text(day(d.date,{day:'numeric',month:'short'}),L+(lang==='de'?20:24),line,10,{bold:true});text(title,x,line,11,{bold:true})
  if(d.slopes.length){line-=14;let at=x;for(const id of d.slopes){const s=places.get(id);if(!s)continue;rect(at,line-.5,6,8,SLOPE[s.colour]);text(s.name,at+10,line,9.5,{bold:true});at+=width(s.name,9.5,true)+26}}
  for(const s of body){line-=12;text(s,x,line,9.5)}
  for(const s of act){line-=12;text(s,x,line,9.5,{color:BLUE})}
  y-=h
 }
 if(plan.book.length){head(t.book);for(const k of plan.book){const lines=wrap(`${k.name[lang]}: ${k.why[lang]}`,R-L,9.5);room(lines.length*12.5+4);for(const s of lines){y-=12.5;text(s,L,y,9.5)}y-=3}}
 pages.forEach((p,i)=>{out=p;text(t.foot,L,28,8,{color:MID});const n=t.page(i+1,pages.length);text(n,R-width(n,8),28,8,{color:MID})})
 // The file itself: numbered objects, then a table with the position of each one.
 const objects=[Buffer.from('<</Type/Catalog/Pages 2 0 R/Lang('+(lang==='de'?'de-DE':'en-GB')+')>>'),Buffer.from(`<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_,i)=>7+i*2+' 0 R').join(' ')}]>>`),
  ...['Helvetica','Helvetica-Bold'].map(f=>Buffer.from(`<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`)),
  Buffer.concat([Buffer.from(`<</Type/XObject/Subtype/Image/Width 1190/Height 300/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${photo.length}>>\nstream\n`),photo,Buffer.from('\nendstream')]),
  Buffer.concat([Buffer.from('<</Title<feff'),Buffer.from([...`${t.week}, ${b.arrival}`].map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('')),Buffer.from('>>>')])]
 for(const p of pages){const s=Buffer.from(p.join('\n'));objects.push(Buffer.from(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>/XObject<</Im1 5 0 R>>>>/Contents ${objects.length+2} 0 R>>`),Buffer.concat([Buffer.from(`<</Length ${s.length}>>\nstream\n`),s,Buffer.from('\nendstream')]))}
 const parts=[Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n','latin1')],at=[];let size=parts[0].length
 objects.forEach((o,i)=>{const x=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),o,Buffer.from('\nendobj\n')]);at.push(size);size+=x.length;parts.push(x)})
 parts.push(Buffer.from(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${at.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<</Size ${objects.length+1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${size}\n%%EOF\n`))
 return Buffer.concat(parts)
}
