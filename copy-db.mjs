// The online copy has no database. This stand-in answers what plan.mjs asks, from the tables in data.json.
// found: the search results that belong to a saved plan. search: a real database with the search index, only used on GitHub.
export function copyDb(data,{saved,found=[],search,save}={}){
 const none={all:()=>[],get:()=>undefined,run(){}}
 return {prepare:sql=>{
  if(sql.startsWith('INSERT OR REPLACE INTO plans'))return {...none,run:save||(()=>{})}
  if(sql.includes('JOIN status'))return {...none,all:()=>data.report.items}
  const name=/FROM (\w+)/.exec(sql)?.[1]
  if(name==='search')return search?search.prepare(sql):{...none,all:()=>found}
  if(name==='plans')return {...none,get:()=>saved}
  const table=data.tables[name];return table?{...none,all:()=>table}:none
 }}
}
