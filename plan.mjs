// Turns a Ski-France booking and the guide's own database into a day-by-day plan.
// 1. Normal code gets the facts from guide.sqlite: open slopes, activities that suit the passes, and texts found by a search,
//    such as a place for lunch or for the evening.
// 2. One AI call picks from them and writes the text.  3. Normal code checks the answer.
// Every text is written in English and German at once, so a change of language never changes the plan.
// If the AI is not set up, not reachable or keeps breaking a rule, the guest gets a standard plan built by code.
import {createHash} from 'node:crypto'
import {current} from './places.mjs'
import {rows,find} from './content.mjs'
// The booking does not say how well anyone skis, so every ski day gets an easier slope and usually a harder one.
export const easy=s=>s.colour==='green'||s.colour==='blue'
const ORDER=['green','blue','red','black']
const DAY=864e5
const model=process.env.OPENAI_MODEL||'gpt-6-luna',base=process.env.OPENAI_BASE_URL||'https://api.openai.com/v1'
const paris=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris'}),weekday=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'long'})
export const today=()=>paris.format(Date.now())

export function facts(db,booking,weekly,now=today()){
 const {arrival,departure,guests}=booking.stay,passes=booking.ski_passes,sum=c=>passes.filter(p=>!c||p.category===c).reduce((n,p)=>n+p.people,0)
 const group={guests,adult_passes:sum('adult'),child_passes:sum('child'),people_on_family_passes:sum('family'),guests_without_pass:Math.max(0,guests-sum())}
 const staying=arrival<=now&&now<=departure,full=passes.some(p=>p.area==='Les 3 Vallées')
 const passDays=passes.length?Math.max(...passes.map(p=>p.days)):6
 const dates=[];for(let t=Date.parse(arrival);t<=Date.parse(departure);t+=DAY)dates.push(new Date(t).toISOString().slice(0,10))
 const inside=dates.slice(1,-1),rest=inside.length-passDays
 // A pass with fewer days than the stay leaves days without skiing. They go in the middle of the week.
 const off=new Set(rest>0?inside.slice(Math.ceil((inside.length-rest)/2),Math.ceil((inside.length-rest)/2)+rest):[])
 const sky=Object.fromEntries((weekly||[]).map(d=>[paris.format(d.t),d]))
 const all=dates.map(date=>{
  const w=sky[date],kind=date===arrival?'arrival':date===departure?'departure':off.has(date)?'rest':'ski'
  return {date,weekday:weekday.format(Date.parse(date)),kind,...w?{forecast:{high_c:Math.round(w.high),low_c:Math.round(w.low),new_snow_cm:Math.round(w.snow),sky:w.code>=95?'storm':[71,73,75,77,85,86].includes(w.code)?'snow':w.code>=51?'rain':w.code>=45?'fog':w.code===3?'overcast':'sunny or partly sunny'}}:{}}
 })
 // Days that are already over are not planned any more, but the standard plan counts them so that it does not start again.
 const days=all.filter(d=>d.date>=now),past=all.filter(d=>d.date<now&&(d.kind==='ski'||d.kind==='rest')),started=past.some(d=>d.kind==='ski')
 const places=current(db),notes=Object.fromEntries(rows(db,'slope_notes').map(r=>[r.name,{en:r.note_en,de:r.note_de}]))
 // Closed is never recommended. Before the trip, a place that opens later in the season may be.
 const allowed=s=>s==='open'||s==='later'&&!staying
 const slopes=places.filter(p=>p.kind==='slope'&&p.sector!=='Fun zone'&&allowed(p.state)&&!/^(stade|accès|traversée|bd) ?/i.test(p.name))
  .map(p=>({id:p.id,name:p.name,colour:p.colour,sector:p.sector,...notes[p.name]?{note:notes[p.name]}:{}}))
 const children=group.child_passes+group.people_on_family_passes>0
 // The passes show whether children come along, so their activities go first, or the ones for adults do.
 const suits=a=>a.pass==='full'?2:a.group===(children?'children':'adults')?1:a.group==='adults'?-1:0
 const closes=rows(db,'ski_areas').find(a=>a.id==='full').closes,two=(r,k)=>({en:r[k+'_en'],de:r[k+'_de']})
 const activities=rows(db,'activities').map(r=>({id:r.id,name:two(r,'name'),about:two(r,'about'),check:two(r,'check'),book:r.book,skis:!!r.needs_skis,indoor:!!r.indoor,pass:r.needs_pass,group:r.suits,track:r.track_kind&&[r.track_kind,r.track_name],url:r.url})).filter(a=>{
  if(a.pass==='full'&&!(full&&departure<=closes))return false
  if(a.group==='children'&&!children||a.id==='lesson'&&started)return false
  if(!a.track)return true
  const p=places.find(p=>p.kind===a.track[0]&&p.name===a.track[1]);return !p||p.state==='unknown'||allowed(p.state)
 }).toSorted((a,b)=>suits(b)-suits(a))
 const f={staying,group,children,days,past,slopes,activities,passes:{bought:passes.length>0,full}}
 return {...f,knowledge:search(db,f,started,Date.parse(closes)-Date.parse(departure)<14*DAY)}
}
// Questions that follow from the booking. Each one is a search in guide.sqlite, and the AI gets the best rows.
function search(db,f,started,late){
 const ask=[
  [f.children,'Children in the group','children childcare kindergarten',['school','village']],
  [!started,'First days on skis','beginners lessons',['fact']],
  [f.days.some(d=>d.kind==='rest'),'A day without skis','cable car peaks village shuttles',['fact']],
  [f.passes.full,'Pass for all three valleys','Méribel',['village']],
  [late,'End of the season','season snow May',['area','fact']],
  [true,'Lunch on the slopes',f.children?'home-cooked green lunch':'lunch',['lunch']],
  [true,'Dinner',f.children?'pizza Savoy terrace':'evening fondue Michelin',['restaurant']],
  [!f.children&&f.passes.bought,'An evening out','live music DJ party',['bar','club']]]
 const found=new Map(),spots=Object.fromEntries(rows(db,'spots').map(s=>[s.kind+':'+s.id,s])),not=f.passes.full?['village:les-menuires','village:courchevel-1850']:['village:les-menuires','village:meribel','village:courchevel-1850']
 for(const [yes,why,words,kinds] of ask)if(yes)for(const r of find(db,words,{kinds,not}))if(!found.has(r.id))found.set(r.id,{...r,why,...['restaurant','lunch','bar','club'].includes(r.id.split(':')[0])?{place:r.en.split(' (')[0],...spots[r.id]?.sector?{sector:spots[r.id].sector}:{}}:{}})
 return [...found.values()]
}

const planned=f=>f.days.filter(d=>d.kind==='ski'||d.kind==='rest')
const RULES=`You write a ski week in Val Thorens for a Ski-France guest. Use only the JSON you are given.
- Return one entry for every item in "days", in the same order and with the same date.
- You do not know how well anyone skis. On a "ski" day pick two or three slopes that all have the same "sector": always at least one green or blue slope, and a harder one if the sector has it. In "text", say which slope to start on and which one is harder, in different words each day. No more than two texts may begin with the same two words. Call a slope harder only if its colour is harder: green, then blue, red and black. If you write a slope's colour, copy it from the JSON. Do not compare slopes of the same colour with each other, and never call slopes equally hard.
- Some slopes have a "note". Use it where it helps the guest. Say something special about a slope, such as the best time of day, only if its own note says so, in your own words. Never write about the note itself.
- Use each slope once in the week if you can, and give every day a different title.
- All slopes on the list are in Val Thorens. Never write about another valley or village, unless you picked skiing to the next valley that day.
- Pick at most one black slope a day, and none on the first two ski days. On that day, and only on that day, say that the black slope is for advanced skiers only. Never say that about a green, blue or red slope.
- Use as many different slopes over the week as you can.
- On a "rest" day pick no slopes and one activity that needs no skis.
- If skiing to the next valley is on the list, the guest paid for it. Always give it a day of its own in the second half of the week, with one or two green or blue slopes to warm up and nothing harder. On that day, and only on that day, the title and the text are about going there. The next valley is Méribel. Les Menuires is in the same valley as Val Thorens, so do not name it.
- Pick at most one activity a day, or "none". Use each activity once. Besides the ski lesson, give at least two ski days an activity, because the week should be more than skiing. Name it in the text and say what it is like in a few words. Prefer the activities at the top of the list, they suit the group better.
- If the ski lesson is on the list, put it on the first ski day, for anyone in the group who wants one.
- If a day has a forecast with snow, rain, fog or storm, prefer an indoor activity. Never mention the weather on a day without a forecast.
- "knowledge" has facts from the guide's own database that fit this booking. Use one where it helps the guest that day, in your own words, and add nothing to it. In "facts", list the ids of the ones you used that day, or "none".
- Some of the "knowledge" is about restaurants, bars and clubs. Suggest one on two or three days of the week, each only once, by its exact name. Say in a few words what it is like, and list its id in "facts" that day. If it has a "sector", it is on the slopes there: suggest it only on a day with slopes in that sector. Do not suggest any other place to eat or go out.
- "title" is two to five words and fits all slopes of the day: no slope colours, and never "easy" or "gentle" on a day with a red or black slope. Do not invent a ridge, a summit, a view or an outing that the JSON does not have for that day. "text" is one or two short sentences to the guest, using "you". "intro" is one short sentence about the week.
- Write "title", "text" and "intro" twice, in English ("en") and in German ("de"), with the same meaning: the German text leaves nothing out. In German use "Sie", and treat slope names as feminine ("die Dalles", "an der Dalles"). Keep "text" under 300 characters in both languages.
- In "text", name only the slopes, the activity and the place to eat or go out that you picked for that day, exactly as written in the JSON. Activities have an English and a German name. Use the German name in German texts. "ski lesson" is in lower case inside an English sentence.
- Never use digits. Never mention prices, times, distances or ages. Never say that something will be open or is safe.
- You do not know who in the group skis or how old anyone is, so do not guess.
- Write plainly and kindly, without exclamation marks.`
const both={type:'object',additionalProperties:false,required:['en','de'],properties:{en:{type:'string'},de:{type:'string'}}}
const schema=f=>({type:'object',additionalProperties:false,required:['intro','days'],properties:{intro:both,days:{type:'array',items:{type:'object',additionalProperties:false,required:['date','title','slopes','activity','facts','text'],properties:{
 date:{type:'string',enum:planned(f).map(d=>d.date)},title:both,slopes:{type:'array',items:{type:'string',enum:f.slopes.map(s=>s.id)}},activity:{type:'string',enum:['none',...f.activities.map(a=>a.id)]},facts:{type:'array',items:{type:'string',enum:['none',...f.knowledge.map(k=>k.id)]}},text:both}}}}})
// What the AI sees. There is no name, booking number, country or accommodation in it.
export const forAI=f=>({group:f.group,days:planned(f).map(({kind,...d})=>({...d,kind})),slopes:f.slopes,activities:f.activities.map(({id,name,about,check,indoor,skis})=>({id,name,about,check,indoor,needs_skis:skis})),knowledge:f.knowledge.map(({id,en,de,sector})=>({id,en,de,...sector?{sector}:{}}))})

const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
// Words that are wrong on a day in Val Thorens, or for a day with harder slopes.
const AWAY=/\b(next|other|another|neighbou?ring|across the) valley\b|Nachbartal|(nächst|ander|benachbart)e[nmrs]? Tal(?!\p{L})|Menuires|Méribel|Courchevel/iu
const GENTLE=/\b(easy|gentle|leichte?[nmrs]?|sanfte?[nmrs]?|einfache?[nmrs]?)\b/i
const COLOURS={green:/\bgreen\b|(?<!\p{L})grüne?[nmrs]?(?!\p{L})/iu,blue:/\bblue\b|\bblaue?[nmrs]?\b/i,red:/\bred\b|\brote?[nmrs]?\b/i,black:/\bblack\b|\bschwarze?[nmrs]?\b/i}
const HARDER='(?:harder|more (?:challenging|demanding|difficult)|(?:anspruchsvoller|schwerer|schwieriger)e[nr]?)',MORNING=/\bbest\b[^.;]*\bmorning|(vormittag|morgen)[^.;]*(schön|best)|(schön|best)[^.;]*(vormittag|morgen)/i
// Words that need a reason in the facts of that day.
const REASON=[[/\b(ridge|glacier|forest|couloir|summit|peaks?)\b|(?<!\p{L})(Grat|Gletscher|Wald|Gipfel)/iu,'a summit, ridge, glacier or forest'],[/scenic|\bviews?\b|panoram|aussicht/i,'a view'],[/\bouting\b|\bexcursion\b|Ausflug/i,'an outing'],[/\bvalleys?\b|(?<!\p{L})T(al|äler)(?!\p{L})/iu,'a valley']]
const HOME=/\b(back|down) (to|into|towards?) the village|zurück (zum|in den|ins) (Ort|Dorf)/i
const mentions=(text,name)=>new RegExp('(?<![\\p{L}\\d])'+escape(name)+'(?![\\p{L}\\d])','u').test(text)
export function check(f,p,allNames){
 const want=planned(f),bad=[],spots=f.knowledge.filter(k=>k.place),named=[...spots.map(k=>k.place),...f.activities.flatMap(a=>[a.name.en,a.name.de]),'2 Combes','3 Vallées'],used=new Map(),slopes=Object.fromEntries(f.slopes.map(s=>[s.id,s])),acts=Object.fromEntries(f.activities.map(a=>[a.id,a]))
 const wording=(where,both,max)=>{for(const l of ['en','de']){
  const s=both?.[l],at=`${where} (${l})`
  if(typeof s!=='string'||!s.trim()||s.length>max+(l==='de'&&max>300?60:0)){bad.push(`${at}: missing, or longer than ${max} characters`);continue}
  if(/\d/.test(named.reduce((t,n)=>t.replaceAll(n,''),s)))bad.push(at+': contains a number')
  if(/will be open|is open|are open|guarantee|\bsafe\b|\b(ist|sind|hat|haben) (geöffnet|offen|auf)\b|garantier|\bsicher\b|€/i.test(s))bad.push(at+': makes a promise')
 }}
 if(!Array.isArray(p?.days)||p.days.map(d=>d.date).join()!==want.map(d=>d.date).join())return ['The days do not match the stay']
 wording('intro',p.intro,260)
 const trip=p.days.some(d=>d.activity==='valleys'),said=d=>`${d.title?.en} ${d.text?.en} ${d.title?.de} ${d.text?.de}`
 if(!trip&&acts.valleys&&!f.past.length&&want.filter(d=>d.kind==='ski').length>2)bad.push('No day has the activity "valleys", but the passes cover it')
 if(!trip&&AWAY.test(`${p.intro?.en} ${p.intro?.de}`))bad.push('intro: speaks of another valley, but no day goes there')
 let skiDay=f.past.filter(d=>d.kind==='ski').length
 p.days.forEach((d,i)=>{
  const ski=want[i].kind==='ski',at=d.date
  if(ski&&f.slopes.length?d.slopes.length<1||d.slopes.length>3:d.slopes.length)bad.push(at+': wrong number of slopes')
  if(new Set(d.slopes).size!==d.slopes.length||d.slopes.some(s=>!slopes[s]))bad.push(at+': a slope that is not on the list')
  const picks=d.slopes.map(s=>slopes[s]).filter(Boolean),blacks=picks.filter(s=>s.colour==='black').length
  if(picks.length&&!picks.some(easy)&&f.slopes.some(easy))bad.push(at+': no green or blue slope')
  if(new Set(picks.map(s=>s.sector)).size>1)bad.push(at+': slopes in different sectors, '+picks.map(s=>`${s.name} is in ${s.sector}`).join(', '))
  if(blacks>1||blacks&&skiDay<2)bad.push(at+': too many black slopes, or a black slope too early')
  if(ski)skiDay++
  if(d.activity!=='none'&&!acts[d.activity])bad.push(at+': an activity that is not on the list')
  if((d.facts||[]).some(id=>id!=='none'&&!f.knowledge.some(k=>k.id===id)))bad.push(at+': a fact that is not on the list')
  for(const k of spots)if(!(d.facts||[]).includes(k.id)&&mentions(`${d.text?.en} ${d.text?.de}`,k.place))bad.push(`${at}: names ${k.place} without its id in "facts"`)
  for(const k of spots)if(k.sector&&(d.facts||[]).includes(k.id)&&!picks.some(s=>s.sector===k.sector))bad.push(`${at}: ${k.place} is in the sector ${k.sector}, but the slopes of that day are not`)
  const title=`${d.title?.en} ${d.title?.de}`
  if(!blacks&&/advanced skiers|fortgeschritten|sehr gute[nr]? Skifahr|experts?\b/i.test(said(d)))bad.push(at+': says that a slope is for advanced skiers, but that day has no black slope')
  if(/\bequally\b|\bas (hard|challenging|demanding) as\b|(gleich|ebenso|genauso) (anspruchsvoll|schwer|schwierig)/i.test(said(d)))bad.push(at+': do not write that slopes are equally hard')
  if(/\bnote\b|Beschreibung|Notiz|JSON/i.test(said(d)))bad.push(at+': do not write about the note or the data, only what it says')
  if(/schliess|ausser|gross|\bweiss|strasse/i.test(`${d.title?.de} ${d.text?.de}`))bad.push(at+' (de): write ß where German spelling needs it')
  if(!blacks&&/black (slope|run)s?|schwarze[nr]? (Piste|Abfahrt)/i.test(said(d)))bad.push(at+': writes about black slopes, but that day has none')
  if(d.activity==='valleys'){
   if(picks.length>2||!picks.every(easy))bad.push(at+': the day with the trip to the next valley needs one or two green or blue slopes and nothing harder')
   for(const l of ['en','de'])if(!AWAY.test(`${d.title?.[l]} ${d.text?.[l]}`))bad.push(`${at} (${l}): the text does not speak of the trip to the next valley`)
  }
  if(d.activity!=='valleys'){
   const a=acts[d.activity],why=JSON.stringify([picks.map(s=>s.note),a&&[a.name,a.about],f.knowledge.filter(k=>d.facts?.includes(k.id))])
   for(const [word,what] of REASON)if(word.test(said(d))&&!word.test(why)&&!(what==='an outing'&&a&&!a.indoor))bad.push(`${at}: speaks of ${what}, but the facts of that day do not`)
  }else if(/Menuires|Courchevel/i.test(said(d)))bad.push(at+': the next valley is Méribel, do not name another village')
  if(/morning|vormittag|morgen/i.test(title)&&!picks.some(s=>MORNING.test(s.note?.en||'')))bad.push(at+': the title speaks of the morning, but no slope of that day has a note about it')
  const lowest=Math.min(...picks.map(s=>ORDER.indexOf(s.colour))),noted=picks.filter(s=>MORNING.test(s.note?.en||'')).length
  // Only some slopes lead back to the village. The words belong to the slope that was named last before them.
  for(const l of ['en','de'])for(const part of (d.text?.[l]||'').split(/[.;]\s/)){
   const m=HOME.exec(part);if(!m)continue
   const last=picks.map(s=>[part.slice(0,m.index).lastIndexOf(s.name),s]).filter(([i])=>i>=0).sort((a,b)=>b[0]-a[0])[0]?.[1]
   if(last&&!HOME.test(last.note?.[l]||''))bad.push(`${at} (${l}): says that ${last.name} leads back to the village, but its note does not`)
  }
  // A colour in the text must be the colour of that slope. "Green runs" may also come from a fact, such as the way to a restaurant.
  const facts=JSON.stringify(f.knowledge.filter(k=>d.facts?.includes(k.id)))
  for(const l of ['en','de'])for(const [c,word] of Object.entries(COLOURS)){
   const t=d.text?.[l]||'',n=picks.filter(s=>s.colour===c).length,w=word.source
   if(!n&&word.test(t)&&!word.test(facts))bad.push(`${at} (${l}): writes about a ${c} slope, but none of that day is ${c}`)
   if(n<2&&new RegExp(`(?<!\\p{L})(both|two|beiden?|zwei)(?!\\p{L})[^.;,]{0,25}(?:${w}|\\bblues\\b)`,'iu').test(t)&&(c==='blue'||word.test(t)))bad.push(`${at} (${l}): says that two slopes are ${c}, but only ${n} of that day ${n===1?'is':'are'}`)
   for(const s of picks)if(s.colour!==c&&new RegExp(`(?:${w})\\s+(?:(?:slope|run|piste|abfahrt)\\s+)?${escape(s.name)}(?![\\p{L}\\d])`,'iu').test(t))bad.push(`${at} (${l}): calls ${s.name} ${c}, but it is ${s.colour}`)
  }
  for(const l of ['en','de']){
   const text=`${d.title?.[l]}. ${d.text?.[l]}`,other=l==='en'?'de':'en'
   for(const s of picks)if(ORDER.indexOf(s.colour)===lowest&&new RegExp(HARDER+'\\s+(?:\\p{L}+\\s+){0,2}'+escape(s.name)+'(?![\\p{L}\\d])','iu').test(text))bad.push(`${at} (${l}): calls ${s.name} harder, but no slope of that day is easier`)
   // The same with the name first: "Ours is the harder blue". "Ours, the harder red Asters" is about the other slope.
   for(const s of picks)if(ORDER.indexOf(s.colour)===lowest&&new RegExp(escape(s.name)+'(?:,| is| ist)(?: the| a| die| eine)? '+HARDER+'(?![\\p{L}])(?!(?:\\s+\\p{L}+){0,3}\\s+(?:'+picks.filter(x=>x!==s).map(x=>escape(x.name)).concat('than','als').join('|')+'))','iu').test(text))bad.push(`${at} (${l}): calls ${s.name} harder, but no slope of that day is easier`)
   if(MORNING.test(d.text?.[l]||'')&&noted<(/\b(both|beide)\b/i.test(d.text[l])?2:1))bad.push(`${at} (${l}): says that a slope is best in the morning, but its note does not`)
   if(l==='de'&&/ski lesson/i.test(text))bad.push(`${at} (de): uses "ski lesson", write "Skikurs"`)
   for(const a of f.activities)if(a.id!=='lesson'&&a.name.en.toLowerCase()!==a.name.de.toLowerCase()&&text.toLowerCase().includes(a.name[other].toLowerCase())&&!text.toLowerCase().includes(a.name[l].toLowerCase()))bad.push(`${at} (${l}): uses "${a.name[other]}", write "${a.name[l]}"`)
  }
  if(d.activity!=='valleys'&&AWAY.test(said(d)))bad.push(at+': speaks of another valley, but all slopes of that day are in Val Thorens')
  if(GENTLE.test(title)&&picks.some(s=>!easy(s)))bad.push(at+': the title says easy, but the day has a red or black slope')
  for(const [c,word] of Object.entries(COLOURS))if(word.test(title)&&picks.some(s=>s.colour!==c))bad.push(`${at}: the title says ${c}, but not all slopes of that day are ${c}`)
  if(!ski&&(d.activity==='none'||acts[d.activity]?.skis))bad.push(at+': a day without skis needs an activity without skis')
  if(d.activity!=='none'){if(used.has(d.activity))bad.push(at+': an activity comes twice');used.set(d.activity,1)}
  wording(at+' title',d.title,52);wording(at+' text',d.text,340)
  const mine=[...d.slopes.map(s=>slopes[s]?.name),acts[d.activity]?.name.en,acts[d.activity]?.name.de,...spots.filter(k=>d.facts?.includes(k.id)).map(k=>k.place)].filter(Boolean)
  const rest=mine.reduce((t,n)=>t.replaceAll(n,' '),said(d))
  for(const n of allNames)if(!mine.includes(n)&&mentions(rest,n))bad.push(`${at}: names ${n}, which is not planned that day`)
 })
 return bad
}
// Nothing here is wrong, but it makes a dull week. The AI gets another try, and the best answer without mistakes is used.
export function dull(f,p){
 const out=[],spots=f.knowledge.filter(k=>k.place),ski=p.days.filter(d=>d.slopes.length),had=spots.map(k=>[k,p.days.filter(d=>d.facts?.includes(k.id))])
 for(const [k,days] of had){
  if(days.length>1)out.push(`${k.place} comes on ${days.length} days, suggest it once`)
  for(const d of days)if(!mentions(d.text.en,k.place)||!mentions(d.text.de,k.place))out.push(`${d.date}: ${k.id} is in "facts", but the text does not name ${k.place}`)
 }
 const times={},titles={}
 for(const d of ski){
  for(const t of new Set([d.title.en,d.title.de]))titles[t]=(titles[t]||0)+1
  for(const id of d.slopes){
   const s=f.slopes.find(s=>s.id===id);times[id]=(times[id]||0)+1
   if(!mentions(d.text.en,s.name)||!mentions(d.text.de,s.name))out.push(`${d.date}: the text does not name ${s.name} exactly like this in both languages`)
  }
 }
 for(const d of p.days){
  const a=f.activities.find(a=>a.id===d.activity),areas=new Set(f.slopes.map(s=>s.sector))
  if(a&&a.id!=='valleys')for(const l of ['en','de'])if(!(a.id==='lesson'?/lesson|Skikurs|Skistunde/i.test(d.text[l]):d.text[l].toLowerCase().includes(a.name[l].toLowerCase())))out.push(`${d.date} (${l}): the text does not name the activity "${a.name[l]}"`)
  if(/\bschool\b/i.test(d.text.en)!==/skischule/i.test(d.text.de))out.push(`${d.date}: the English and the German text do not say the same about the ski school`)
  for(const id of d.slopes){const s=f.slopes.find(s=>s.id===id);if(!areas.has(s.name)&&new RegExp('(?<!\\p{L})(am|im|zum|vom|beim|das) '+escape(s.name)+'(?![\\p{L}\\d])','iu').test(d.text.de))out.push(`${d.date} (de): slope names are feminine, write "die ${s.name}" or "an der ${s.name}"`)}
 }
 for(const [t,n] of Object.entries(titles))if(n>1)out.push(`${n} days have the title "${t}"`)
 for(const [id,n] of Object.entries(times)){const s=f.slopes.find(s=>s.id===id),free=f.slopes.filter(x=>x.sector===s.sector&&x.colour===s.colour&&!times[x.id]);if(n>1&&free.length)out.push(`${s.name} comes on ${n} days, use ${free.slice(0,3).map(x=>x.name).join(' or ')} instead once`)}
 const eat=Math.min(2,spots.length,ski.length),out2=had.filter(([,days])=>days.length).length
 if(out2<eat)out.push(`Only ${out2} of the restaurants and bars are suggested, use at least ${eat}`)
 const more=f.activities.filter(a=>!['lesson','valleys'].includes(a.id)).length,want=Math.min(2,more,Math.floor(ski.length/2)),got=ski.filter(d=>!['none','lesson','valleys'].includes(d.activity)).length
 if(got<want)out.push(`Only ${got} ski days have an activity besides the lesson, use at least ${want}`)
 for(const l of ['en','de']){
  const starts={};for(const d of p.days){const s=d.text[l].split(/\s+/).slice(0,2).join(' ');starts[s]=(starts[s]||0)+1}
  for(const [s,n] of Object.entries(starts))if(n>2)out.push(`${n} texts (${l}) begin with "${s}", vary the words`)
 }
 return out
}
async function ask(f,last){
 const r=await fetch(base+'/chat/completions',{method:'POST',signal:AbortSignal.timeout(25000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.OPENAI_API_KEY},
  body:JSON.stringify({model,reasoning_effort:'none',store:false,max_completion_tokens:5000,response_format:{type:'json_schema',json_schema:{name:'ski_week',strict:true,schema:schema(f)}},
   messages:[{role:'system',content:RULES},{role:'user',content:JSON.stringify(forAI(f))},...last?[{role:'assistant',content:JSON.stringify(last.plan)},{role:'user',content:'Your last answer broke these rules. Write the whole week again and fix them:\n'+last.problems.join('\n')}]:[]]})})
 if(!r.ok)throw Error('AI service answered '+r.status)
 const c=(await r.json()).choices?.[0]
 if(c?.finish_reason!=='stop'||!c.message?.content)throw Error('AI service gave no complete answer')
 return JSON.parse(c.message.content)
}

// Colours on ski day 1, 2, 3 and so on. The last two rows take turns.
const MIX=[['green','blue','red'],['blue','blue','red'],['blue','red'],['blue','red','black']]
const list=(l,and)=>l.map(s=>s.name).join(` ${and} `),lower=t=>t[0].toLowerCase()+t.slice(1),both2=fn=>({en:fn('en'),de:fn('de')})
// Different words for each ski day: (easier slopes, harder slopes)
const WORDS={
 en:[(e,h)=>`Take it slowly and warm up on ${e}. Try ${h} once your legs feel good.`,(e,h)=>`Start on ${e}, then go for ${h} if you want more.`,(e,h)=>`Begin with ${e}. The step up is ${h}.`,(e,h)=>`Warm up on ${e}. After that, ${h} is the harder choice.`],
 de:[(e,h)=>`Fahren Sie sich auf ${e} in Ruhe ein. Wenn es gut läuft, probieren Sie ${h}.`,(e,h)=>`Beginnen Sie auf ${e}. Wer mehr will, fährt danach ${h}.`,(e,h)=>`Starten Sie mit ${e}. Eine Stufe schwerer ist ${h}.`,(e,h)=>`Wärmen Sie sich auf ${e} auf. Danach ist ${h} die schwerere Wahl.`]}
const SAY={
 en:{and:'and',only:x=>`Today is about ${x}.`,black:'A black slope.',experts:' For advanced skiers only.',valley:x=>`Warm up on ${x}, then leave early for the other side.`,valleyTitle:'Across to the next valley',first:'Find your ski legs',again:x=>`Back to ${x}`,area:x=>`${x} area`,ski:'A ski day',noList:'Slopes appear here once a snow report is loaded.',rest:'A day without skis',free:'A free day in the village.',
  introNone:'There is no slope list at the moment, so this plan only has things to do.',intro:(n,x)=>`Every ski day${x?' in Val Thorens':''} has an easier and a harder slope${n>1?', so everyone can join in':''}.${x?' One day goes to the next valley, which your passes cover.':''}`},
 de:{and:'und',only:x=>`Heute geht es um ${x}.`,black:'Eine schwarze Piste.',experts:' Nur für sehr gute Skifahrer.',valley:x=>`Fahren Sie sich auf ${x} ein und starten Sie dann früh auf die andere Seite.`,valleyTitle:'Hinüber ins nächste Tal',first:'Zum Einfahren',again:x=>`Noch einmal ${x}`,area:x=>`Rund um ${x}`,ski:'Ein Skitag',noList:'Hier stehen Pisten, sobald ein Schneebericht geladen ist.',rest:'Ein Tag ohne Ski',free:'Ein freier Tag im Ort.',
  introNone:'Im Moment gibt es keine Pistenliste. Der Plan enthält deshalb nur Aktivitäten.',intro:(n,x)=>`Jeder Skitag${x?' in Val Thorens':''} hat eine leichtere und eine schwerere Piste${n>1?', so ist für alle etwas dabei':''}.${x?' An einem Tag geht es ins nächste Tal, Ihre Skipässe gelten auch dort.':''}`}}
export function standard(f){
 const sectors=[...new Set(f.slopes.map(s=>s.sector))],lesson=f.activities.find(a=>a.id==='lesson')||{id:'lesson'},week=[...f.past,...planned(f)],across=f.activities.find(a=>a.id==='valleys'),rota=f.activities.filter(a=>!a.skis),skiDays=week.filter(d=>d.kind==='ski').length,uses={},visits={};let ski=0,ideas=0
 const take=indoor=>{const i=Math.max(0,rota.findIndex(a=>!!a.indoor===indoor));return rota.splice(i,1)[0]}
 const best=(l,colour)=>l.toSorted((a,b)=>(uses[a.id]||0)-(uses[b.id]||0)||(b.colour===colour)-(a.colour===colour)||!!b.note-!!a.note)[0]
 return {intro:both2(l=>sectors.length?SAY[l].intro(f.group.guests,!!across):SAY[l].introNone),days:week.map(d=>{
  const rough=/snow|rain|fog|storm/.test(d.forecast?.sky||'')
  if(d.kind==='ski'&&!sectors.length){const a=ski++?take(rough):lesson;return {date:d.date,title:both2(l=>SAY[l].ski),slopes:[],activity:a?.id||'none',text:both2(l=>SAY[l].noList)}}
  if(d.kind==='rest'){const a=take(rough);return {date:d.date,title:both2(l=>SAY[l].rest),slopes:[],activity:a?.id||'none',text:a?.about||both2(l=>SAY[l].free)}}
  const trip=across&&ski===Math.min(3,skiDays-1),mix=trip?['blue','green']:MIX[ski<4?ski:2+ski%2],has=n=>f.slopes.filter(s=>s.sector===n)
  const fits=n=>mix.filter(c=>has(n).some(s=>s.colour===c&&!uses[s.id])).length,notes=n=>has(n).filter(s=>s.note&&!uses[s.id]&&mix.includes(s.colour)).length
  const sector=sectors.toSorted((a,b)=>(visits[a]||0)-(visits[b]||0)||fits(b)-fits(a)||notes(b)-notes(a))[0],again=visits[sector];visits[sector]=(again||0)+1
  const picks=[]
  for(const c of mix){
   // Blue may stand in for green and the other way round. Red and black never replace another colour.
   const left=has(sector).filter(s=>!picks.includes(s)&&(easy({colour:c})?easy(s):s.colour===c));if(!left.length)continue
   const s=best(left,c);picks.push(s);uses[s.id]=(uses[s.id]||0)+1
  }
  const of=c=>picks.filter(s=>s.colour===c),black=of('black')[0],noted=black||picks.find(s=>s.note)
  const a=trip?across:!ski?lesson:rough||ski%2?take(rough||ideas++%2>0):null,n=ski%4,first=!ski++
  return {date:d.date,title:both2(l=>trip?SAY[l].valleyTitle:first?SAY[l].first:again?SAY[l].again(sector):SAY[l].area(sector)),slopes:picks.map(s=>s.id),activity:a?.id||'none',
   text:both2(l=>{
    const w=SAY[l],start=list(picks.filter(easy),w.and),red=list(of('red'),w.and)
    if(trip)return w.valley(start||list(picks,w.and))
    const note=noted&&(noted.note?.[l]||w.black)
    return [start&&red?WORDS[l][n](start,red):w.only(start||red||black.name),noted?`${noted.name}: ${l==='en'?lower(note):note}${black&&!/advanced|Skifahrer/i.test(note)?w.experts:''}`:''].filter(Boolean).join(' ')
   })}
 }).slice(f.past.length)}
}
// The weather for each day of the stay. The forecast reaches 16 days. Later days get the usual values of the last ten winters.
export function stayWeather(db,{arrival,departure},daily,now=today()){
 const usual=Object.fromEntries(rows(db,'usual_days').map(u=>[u.day,u])),sky=Object.fromEntries((daily||[]).map(d=>[paris.format(d.t),d])),days=[]
 for(let t=Date.parse(arrival);t<=Date.parse(departure);t+=DAY){
  const date=new Date(t).toISOString().slice(0,10),d=sky[date],u=usual[date.slice(5)];if(date<now)continue
  if(d)days.push({date,real:true,code:d.code,high:Math.round(d.high),low:Math.round(d.low),snow:d.snow});else if(u)days.push({date,real:false,high:u.high_c,low:u.low_c,snowy:u.snow_winters})
 }
 return {days,forecast_from:new Date(Date.parse(arrival)-15*DAY).toISOString().slice(0,10)}
}
// Who still needs a ski pass, and until when can it be added to the booking?
export function passCheck(booking,now=today()){
 const {guests}=booking.stay,have=booking.ski_passes.reduce((n,p)=>n+p.people,0),missing=Math.max(0,guests-have),until=booking.ski_pass_deadline||null
 const left=until?Math.round((Date.parse(until)-Date.parse(now))/DAY):null,by=l=>new Intl.DateTimeFormat(l==='de'?'de-DE':'en-GB',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}).format(Date.parse(until))
 const state=!missing?'done':left===null?'open':left<0?'late':left<=14?'soon':'open'
 const en={title:!missing?'Everyone has a ski pass':have?`${missing} of ${guests} guests ${missing>1?'have':'has'} no ski pass yet`:'You have no ski passes yet',
  text:!missing?(guests>1?'All passes are on your booking. ':'Your pass is on your booking. ')+'You do not need to do anything.':left===null?'Add them to your booking before you travel.':left<0?`The deadline to add them to your booking was ${by('en')}. You can still buy ski passes in Val Thorens.`:`Add ${missing>1?'them':'it'} to your booking by ${by('en')}${left===0?'. That is today.':left===1?'. That is tomorrow.':`. You have ${left} days left.`}`}
 const de={title:!missing?'Alle haben einen Skipass':have?`${missing} von ${guests} Gästen ${missing>1?'haben':'hat'} noch keinen Skipass`:'Sie haben noch keine Skipässe',
  text:!missing?(guests>1?'Alle Skipässe stehen in Ihrer Buchung. ':'Der Skipass steht in Ihrer Buchung. ')+'Sie müssen nichts tun.':left===null?'Bitte fügen Sie die Skipässe vor der Anreise zu Ihrer Buchung hinzu.':left<0?`Die Frist für Ihre Buchung war der ${by('de')}. In Val Thorens können Sie Skipässe weiterhin kaufen.`:`Bitte fügen Sie ${missing>1?'die Skipässe':'den Skipass'} bis zum ${by('de')} zu Ihrer Buchung hinzu.${left===0?' Das ist heute.':left===1?' Das ist morgen.':` Sie haben noch ${left} Tage Zeit.`}`}
 return {guests,missing,state,deadline:until,days_left:left,title:{en:en.title,de:de.title},text:{en:en.text,de:de.text}}
}
// Names the text may not use on the wrong day. Single words such as Plateau and the sector names are too common to compare.
export const nameList=db=>{const all=current(db).filter(p=>p.kind==='slope'),areas=new Set(all.map(p=>p.sector));return all.filter(p=>!areas.has(p.name)&&(/[\s\d]/.test(p.name)||p.state==='closed')).map(p=>p.name)}
export async function makePlan(db,booking,weekly,log=()=>{}){
 const f=facts(db,booking,weekly),names=nameList(db),find=id=>f.slopes.find(s=>s.id===id)
 const saved=db.prepare('SELECT * FROM plans WHERE booking=?').get(booking.booking_number)
 // A saved plan stays the same until something in it closes, the booking changes or, during the stay, a new day starts.
 // New rules for the AI do not change it either, but new checks do if they find a mistake in it.
 const key=createHash('sha256').update(JSON.stringify([f.group,f.days.map(d=>[d.date,d.kind]),f.passes,f.staying?today():0,db.prepare("SELECT hash FROM imports WHERE file='guide-data.json'").get()?.hash,model])).digest('hex')
 let by='ai',plan,closed=[]
 const useAI=process.env.OPENAI_API_KEY&&f.slopes.length,save=(p,who)=>db.prepare('INSERT OR REPLACE INTO plans VALUES(?,?,?,?,?,?)').run(booking.booking_number,Date.now(),who,key,JSON.stringify(p),JSON.stringify({slopes:f.slopes.length,activities:f.activities.length,knowledge:f.knowledge.map(({id,why})=>({id,why}))}))
 if(saved?.facts_key===key){plan=JSON.parse(saved.plan);by=saved.model==='standard'?'standard':'ai';if(check(f,plan,names).length){closed=[...new Set(plan.days.flatMap(d=>d.slopes))].filter(id=>!find(id)).map(id=>current(db).find(p=>p.id===id)?.name).filter(Boolean);plan=null}
  else if(by==='standard'&&useAI)plan=null // The AI is available now, so it gets a new chance.
 }
 if(!plan&&useAI){
  let last,best
  try{
   for(let i=Number(process.env.AI_TRIES)||2;i>0;i--){
    const p=await ask(f,last),wrong=check(f,p,names),weak=wrong.length?[]:dull(f,p)
    if(wrong.length)log('AI answer rejected: '+wrong.join('; '))
    else{if(!best||weak.length<best.weak)best={p,weak:weak.length};if(!weak.length)break;log('AI answer could be better: '+weak.join('; '))}
    last={plan:p,problems:[...wrong,...weak]}
   }
  }catch(e){log((best?'AI stopped early: ':'AI not used: ')+(e.name==='TimeoutError'?'no answer in time':e.message))}
  if(best){plan=best.p;by='ai';save(plan,model)}
 }
 if(!plan){by='standard';plan=standard(f);save(plan,'standard')}
 const act=id=>{const a=f.activities.find(a=>a.id===id);return a?{id,name:a.name,about:a.about,check:a.check,url:a.url,book:a.book}:null}
 const written=Object.fromEntries(plan.days.map(d=>[d.date,d]))
 const days=f.days.map(d=>{const p=written[d.date];return {date:d.date,kind:d.kind,forecast:d.forecast||null,...p?{title:p.title,text:p.text,slopes:p.slopes.toSorted((a,b)=>ORDER.indexOf(find(a).colour)-ORDER.indexOf(find(b).colour)),activity:act(p.activity)}:{slopes:[],activity:null}}})
 const book=[...new Set(days.map(d=>d.activity?.id))].map(act).filter(a=>a?.book==='ahead').map(a=>({name:a.name,why:a.check,href:a.url}))
 // Too late for guests who are already there.
 if(!f.staying)for(const x of rows(db,'facts').filter(x=>x.topic==='book-early'))book.push({name:{en:x.title_en,de:x.title_de},why:{en:x.text_en,de:x.text_de},href:x.url})
 return {by,intro:plan.intro,days,book,closed,staying:f.staying,group:f.group}
}
// Everything the page shows for one confirmed booking.
export async function answer(db,b,{daily,weekly},log){
 const {resort,accommodation,arrival,departure,guests}=b.stay
 const booking={number:b.booking_number,resort,accommodation,arrival,departure,guests,passes:b.ski_passes}
 const stop=b.status!=='confirmed'?'cancelled':resort!=='Val Thorens'?'elsewhere':departure<today()?'over':null
 return {booking,confirmed_ms:b.confirmed_ms,stop,...stop?{plan:null}:{passes:passCheck(b),weather:stayWeather(db,b.stay,daily),plan:await makePlan(db,b,weekly,log)}}
}
