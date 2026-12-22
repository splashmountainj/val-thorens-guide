// Runs on GitHub, see .github/workflows/ai-plans.yml. It writes the AI plans for the invented sample bookings into plans.json.
// The key is a secret of the repository. It is only used here and never becomes part of the page.
import fs from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {copyDb} from './copy-db.mjs'
if(!process.env.OPENAI_API_KEY){console.log('There is no secret OPENAI_API_KEY in this repository yet. The page keeps the standard plans.');process.exit(0)}
process.env.AI_TRIES??='4' // Nobody waits for these plans, so the AI may try more often than on the page.
const {answer,facts}=await import('./plan.mjs')
const data=JSON.parse(fs.readFileSync('data.json','utf8')),old=JSON.parse(fs.readFileSync('plans.json','utf8')),plans={}
const search=new DatabaseSync(':memory:');search.exec("CREATE VIRTUAL TABLE search USING fts5(id UNINDEXED,kind UNINDEXED,title,en,de,tokenize='unicode61 remove_diacritics 2')")
for(const r of data.tables.search)search.prepare('INSERT INTO search VALUES(?,?,?,?,?)').run(r.id,r.kind,r.title,r.en,r.de)
let wanted=0,problem=''
for(const {number,surname,...rest} of data.bookings){
 const b={booking_number:number,...rest},last=old[number],saved=last&&{facts_key:last.key,model:last.model,plan:JSON.stringify(last.plan)};let made=last
 const db=copyDb(data,{saved,search,save:(_,ms,model,key,plan)=>{made={made_ms:ms,model,key,plan:JSON.parse(plan)}}})
 // No forecast: these plans stay online for longer than a forecast is right.
 const {plan}=await answer(db,b,{daily:[],weekly:[]},m=>{problem=m;console.log(number+': '+m)})
 if(!plan)continue
 wanted++;console.log(number+': '+(plan.by==='ai'?made===last?'the saved AI plan still fits':'new AI plan':'standard plan'))
 if(plan.by==='ai')plans[number]={...made,knowledge:facts(db,b,[]).knowledge.map(({id,en,de})=>({id,en,de}))}
}
const text=JSON.stringify(plans)
if(text!==JSON.stringify(old))fs.writeFileSync('plans.json',text)
console.log(`${Object.keys(plans).length} of ${wanted} plans are written by AI.`)
if(!Object.keys(plans).length){console.log('The AI did not write any plan. Last problem: '+problem);process.exitCode=1}
