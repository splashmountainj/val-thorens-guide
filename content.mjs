// Everything the guide knows that is not live: villages, ski schools, webcams, map numbers, restaurants and bars, facts, usual weather.
// Pass prices and the number of places to stay come from the Ski-France system, see backend.mjs.
// guide-data.json is only the import file. It is loaded into guide.sqlite once, and again after it was changed.
// The page and the AI read the tables, never the file.
import fs from 'node:fs'
import {createHash} from 'node:crypto'
const FROM='source TEXT NOT NULL REFERENCES sources(id)',two=k=>`${k}_en TEXT NOT NULL,${k}_de TEXT NOT NULL`
const TABLES={
 sources:'id TEXT PRIMARY KEY,topic_en TEXT NOT NULL,topic_de TEXT NOT NULL,name_en TEXT NOT NULL,name_de TEXT NOT NULL,url TEXT NOT NULL,note_en TEXT,note_de TEXT,checked_on TEXT',
 ski_areas:'id TEXT PRIMARY KEY,name TEXT NOT NULL,km INTEGER NOT NULL,opens TEXT,closes TEXT NOT NULL,'+FROM,
 villages:`id TEXT PRIMARY KEY,name TEXT NOT NULL,height_m INTEGER NOT NULL,${two('mood')},${two('slopes')},${two('beginners')},${two('childcare')},url TEXT NOT NULL,${FROM}`,
 ski_schools:`id TEXT PRIMARY KEY,name TEXT NOT NULL,${two('note')},${two('children')},${two('group_size')},${two('languages')},url TEXT NOT NULL,${FROM}`,
 webcams:`id TEXT PRIMARY KEY,${two('name')},player_url TEXT NOT NULL,picture_url TEXT NOT NULL,${FROM}`,
 map_runs:`number INTEGER PRIMARY KEY,${two('name')},${two('about')},mark TEXT NOT NULL,x INTEGER NOT NULL,y INTEGER NOT NULL,slopes TEXT NOT NULL,${FROM}`,
 slope_notes:`name TEXT PRIMARY KEY,${two('note')},${FROM}`,
 activities:`id TEXT PRIMARY KEY,${two('name')},${two('about')},${two('check')},book TEXT NOT NULL,needs_skis INTEGER NOT NULL,indoor INTEGER NOT NULL,needs_pass TEXT REFERENCES ski_areas(id),suits TEXT CHECK(suits IN('children','adults')),track_kind TEXT,track_name TEXT,url TEXT NOT NULL,card TEXT CHECK(card IN('children','relax')),${FROM}`,
 activity_cards:`number INTEGER PRIMARY KEY,${two('title')},${two('text')},${two('link')},url TEXT NOT NULL,${FROM}`,
 spots:`id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('restaurant','lunch','bar','club')),name TEXT NOT NULL,sector TEXT,${two('about')},url TEXT NOT NULL,${FROM}`,
 facts:`id TEXT PRIMARY KEY,topic TEXT NOT NULL,title_en TEXT,title_de TEXT,${two('text')},url TEXT,${FROM}`,
 usual_days:'day TEXT PRIMARY KEY,high_c INTEGER NOT NULL,low_c INTEGER NOT NULL,snow_winters INTEGER NOT NULL',
 usual_months:'month INTEGER PRIMARY KEY,high_c INTEGER NOT NULL,low_c INTEGER NOT NULL'
}
// These two are filled by the Ski-France system, so they are not part of the import.
const PRICES=`CREATE TABLE IF NOT EXISTS pass_prices(area TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN('adult','child','family')),people INTEGER NOT NULL,days INTEGER NOT NULL,price_eur REAL NOT NULL CHECK(price_eur>0),discount_eur REAL NOT NULL,age_from INTEGER,age_to INTEGER,max_adults INTEGER,week_from TEXT NOT NULL,as_of TEXT NOT NULL,PRIMARY KEY(area,category,people,days));
 CREATE TABLE IF NOT EXISTS places_to_stay(village TEXT PRIMARY KEY,n INTEGER NOT NULL)`
export const rows=(db,table)=>db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
export function fill(db){
 const text=fs.readFileSync(new URL('guide-data.json',import.meta.url),'utf8'),hash=createHash('sha256').update(text+JSON.stringify(TABLES)+index).digest('hex')
 if(db.prepare("SELECT 1 FROM pragma_table_info('pass_prices') WHERE name='source'").get())db.exec('DROP TABLE pass_prices') // from before the prices came from Ski-France
 db.exec(PRICES)
 db.exec('CREATE TABLE IF NOT EXISTS imports(file TEXT PRIMARY KEY,hash TEXT NOT NULL,loaded_ms INTEGER NOT NULL)')
 const same=db.prepare("SELECT hash FROM imports WHERE file='guide-data.json'").get()?.hash===hash,names=Object.keys(TABLES),data=same||JSON.parse(text)
 db.exec('BEGIN IMMEDIATE')
 try{
  // The search index is made new at every start, so it also knows a text that was changed in the database.
  if(same){index(db);db.exec('COMMIT');return false}
  for(const n of names.toReversed())db.exec('DROP TABLE IF EXISTS '+n)
  for(const n of names){
   db.exec(`CREATE TABLE ${n}(${TABLES[n]})`)
   if(!data[n]?.length)throw Error('guide-data.json has no '+n)
   for(const r of data[n]){const k=Object.keys(r);db.prepare(`INSERT INTO ${n}(${k.map(c=>`"${c}"`)}) VALUES(${k.map(()=>'?')})`).run(...Object.values(r))}
  }
  index(db)
  db.prepare('INSERT OR REPLACE INTO imports VALUES(?,?,?)').run('guide-data.json',hash,Date.now())
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 return true
}
// ---- Search for the AI -----------------------------------------------------
// One line of text per row, in both languages, in a full-text index inside guide.sqlite.
export function index(db){
 db.exec('DROP TABLE IF EXISTS search')
 db.exec("CREATE VIRTUAL TABLE search USING fts5(id UNINDEXED,kind UNINDEXED,title,en,de,tokenize='unicode61 remove_diacritics 2')")
 const put=(kind,ref,title,en,de)=>db.prepare('INSERT INTO search VALUES(?,?,?,?,?)').run(kind+':'+ref,kind,title,en,de),dot=s=>/[.!?]$/.test(s)?s:s+'.'
 for(const f of rows(db,'facts'))put('fact',f.id,[f.title_en,f.title_de].filter(Boolean).join(' / '),dot(f.text_en),dot(f.text_de))
 for(const v of rows(db,'villages'))put('village',v.id,v.name,`${v.name}, ${v.height_m} m. ${v.mood_en}. Local slopes: ${v.slopes_en}. First days on skis: ${v.beginners_en}. Childcare: ${v.childcare_en}.`,`${v.name}, ${v.height_m} m. ${v.mood_de}. Pisten im Ort: ${v.slopes_de}. Erste Tage auf Ski: ${v.beginners_de}. Kinderbetreuung: ${v.childcare_de}.`)
 for(const s of rows(db,'ski_schools'))put('school',s.id,s.name,`${s.name}, ski school (${s.note_en}). Children: ${s.children_en}. Group size: ${s.group_size_en}. Languages: ${s.languages_en}.`,`${s.name}, Skischule (${s.note_de}). Kinder: ${s.children_de}. Gruppengröße: ${s.group_size_de}. Sprachen: ${s.languages_de}.`)
 for(const a of rows(db,'ski_areas'))put('area',a.id,a.name,`${a.name}: about ${a.km} km of slopes. Season ends on ${a.closes}.`,`${a.name}: rund ${a.km} km Pisten. Die Saison endet am ${a.closes}.`)
 for(const p of rows(db,'pass_prices'))put('pass',[p.area,p.category,p.people].join('-'),'Ski pass / Skipass',`Ski pass ${p.area==='full'?'Les 3 Vallées':'Val Thorens-Orelle'}, ${p.category}, ${p.people} people, ${p.days} days: €${p.price_eur}.`,`Skipass ${p.area==='full'?'Les 3 Vallées':'Val Thorens-Orelle'}, ${{adult:'Erwachsene',child:'Kind',family:'Familie'}[p.category]}, ${p.people} Personen, ${p.days} Tage: ${p.price_eur} €.`)
 for(const r of rows(db,'map_runs'))put('run',r.number,`${r.name_en} / ${r.name_de}`,`${r.name_en}: ${r.about_en}`,`${r.name_de}: ${r.about_de}`)
 for(const a of rows(db,'activities'))put('activity',a.id,`${a.name_en} / ${a.name_de}`,`${a.name_en}: ${a.about_en} ${a.check_en}`,`${a.name_de}: ${a.about_de} ${a.check_de}`)
 for(const s of rows(db,'spots')){const [en,de]={restaurant:['restaurant','Restaurant'],lunch:['restaurant on the slopes, lunch','Restaurant an der Piste, Mittagessen'],bar:['bar, après-ski','Bar, Après-Ski'],club:['nightclub','Nachtclub']}[s.kind];put(s.kind,s.id,s.name,`${s.name} (${en}): ${s.about_en}`,`${s.name} (${de}): ${s.about_de}`)}
}
// Finds the rows that fit a few words best. Word beginnings count, so "beginner" also finds "beginners".
export function find(db,words,{kinds,limit=2,not=[]}){
 const ask=[...words.matchAll(/[\p{L}\d]+/gu)].map(m=>`"${m[0]}"*`).join(' OR ')
 return db.prepare(`SELECT id,en,de FROM search WHERE search MATCH ? AND kind IN(${kinds.map(()=>'?')}) AND id NOT IN(${not.map(()=>'?')}) ORDER BY bm25(search,0,0,3,1,1),rowid LIMIT ?`).all(ask,...kinds,...not,limit)
}
export const lookUp=(db,id)=>db.prepare('SELECT en FROM search WHERE id=?').get(id)?.en
// ---- For the page ----------------------------------------------------------
// The server writes these tables into the page each time it is opened.
const SHOWN=['sources','ski_areas','pass_prices','places_to_stay','villages','ski_schools','webcams','map_runs','activity_cards','activities','spots','facts','usual_months']
export const pageData=db=>JSON.stringify(Object.fromEntries(SHOWN.map(t=>[t,rows(db,t)]))).replaceAll('<','\\u003c')
