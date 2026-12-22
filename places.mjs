// Slopes, lifts, valley links, paths and activities, and whether each one is open. Everything is in guide.sqlite.
// "status" keeps one row per period: a new row starts when a place opens or closes, and the old row gets an end time.
import fs from 'node:fs'
export const STATES=['open','closed','later','unknown']
export const slug=s=>s.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
export function setup(db){
 // Plans saved per ski level come from an older version. They are only copies and are made again when needed.
 if(db.prepare("SELECT 1 FROM pragma_table_info('plans') WHERE name='level'").get())db.exec('DROP TABLE plans')
 db.exec(`CREATE TABLE IF NOT EXISTS report(fetched_ms INTEGER PRIMARY KEY,report_date TEXT NOT NULL,village_cm INTEGER NOT NULL,upper_cm INTEGER NOT NULL,last_snowfall TEXT,quality TEXT,avalanche INTEGER,url TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS places(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('slope','lift','link','sledge','path','activity')),name TEXT NOT NULL,colour TEXT,sector TEXT,pos INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS status(place_id TEXT NOT NULL REFERENCES places(id),state TEXT NOT NULL CHECK(state IN('open','closed','later','unknown')),hours TEXT,groomed INTEGER,since_ms INTEGER NOT NULL,until_ms INTEGER,source TEXT NOT NULL CHECK(source IN('report','staff')),PRIMARY KEY(place_id,since_ms));
 CREATE UNIQUE INDEX IF NOT EXISTS status_now ON status(place_id) WHERE until_ms IS NULL;
 DROP TABLE IF EXISTS slope_notes;
 CREATE TABLE slope_notes(name TEXT PRIMARY KEY,note TEXT NOT NULL,note_de TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS live_runs(fetched_ms INTEGER PRIMARY KEY,url TEXT,status TEXT,expires_ms INTEGER,zone TEXT,units TEXT,credit TEXT,payload TEXT);
 CREATE TABLE IF NOT EXISTS live_hourly(run_ms INTEGER,valid_ms INTEGER,temp_c REAL,wind_kmh REAL,precip_mm REAL,PRIMARY KEY(run_ms,valid_ms));
 CREATE TABLE IF NOT EXISTS new_snow(read_ms INTEGER PRIMARY KEY,cm INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS bookings(number TEXT PRIMARY KEY,confirmed_ms INTEGER NOT NULL,status TEXT NOT NULL,resort TEXT NOT NULL,accommodation TEXT NOT NULL,arrival TEXT NOT NULL,departure TEXT NOT NULL,guests INTEGER NOT NULL,ski_passes TEXT NOT NULL,ski_pass_deadline TEXT);
 CREATE TABLE IF NOT EXISTS activities(id TEXT PRIMARY KEY,facts TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS plans(booking TEXT PRIMARY KEY,made_ms INTEGER NOT NULL,model TEXT NOT NULL,facts_key TEXT NOT NULL,plan TEXT NOT NULL)`)
 const x=JSON.parse(fs.readFileSync(new URL('places.json',import.meta.url),'utf8'))
 db.exec('BEGIN;DELETE FROM activities')
 for(const [name,n] of Object.entries(x.slopes))db.prepare('INSERT INTO slope_notes VALUES(?,?,?)').run(name,n.en,n.de)
 for(const {id,...facts} of x.activities)db.prepare('INSERT INTO activities VALUES(?,?)').run(id,JSON.stringify(facts))
 db.exec('COMMIT')
}
export function setState(db,id,next,source,now=Date.now()){
 const old=db.prepare('SELECT * FROM status WHERE place_id=? AND until_ms IS NULL').get(id)
 if(old?.state===next.state){
  db.prepare('UPDATE status SET hours=?,groomed=? WHERE place_id=? AND until_ms IS NULL').run(next.hours??null,next.groomed??null,id)
  return false
 }
 if(old)db.prepare('UPDATE status SET until_ms=? WHERE place_id=? AND until_ms IS NULL').run(Math.max(now,old.since_ms+1),id)
 db.prepare('INSERT INTO status VALUES(?,?,?,?,?,NULL,?)').run(id,next.state,next.hours??null,next.groomed??null,old?Math.max(now,old.since_ms+1):now,source)
 return true
}
// Everything as it is now. "was" is the state before the last change, or null if it has not changed since tracking began.
export const current=db=>db.prepare(`SELECT p.id,p.kind,p.name,p.colour,p.sector,s.state,s.hours,s.groomed,s.since_ms,s.source,
 (SELECT state FROM status o WHERE o.place_id=p.id AND o.until_ms=s.since_ms) AS was
 FROM places p JOIN status s ON s.place_id=p.id AND s.until_ms IS NULL ORDER BY p.kind,p.pos`).all()
