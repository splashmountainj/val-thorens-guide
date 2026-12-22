// Only for the online copy. GitHub Pages can show files, but it cannot run server.mjs or a database.
// This file answers the same requests inside the visitor's browser. Nothing a visitor types is sent anywhere.
// data.json is a copy of the snow report, the slopes and the invented sample bookings, written by export.mjs.
import {shape,url} from './weather.mjs'
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})
const file=f=>fetch(new URL(f,import.meta.url)).then(r=>{if(!r.ok)throw Error(f);return r.json()})
const keepFor=36e5
let data,forecast,tried=0
try{const x=JSON.parse(sessionStorage.t3forecast);if(Date.now()-x.at<keepFor)forecast=x}catch{}
async function refresh(){
 if(Date.now()-tried<15000)return false
 tried=Date.now()
 try{
  const r=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!r.ok)return false
  const x=await r.json();shape(x,0);forecast={at:Date.now(),x}
  try{sessionStorage.t3forecast=JSON.stringify(forecast)}catch{}
  return true
 }catch{return false}
}
const now=()=>{const x=forecast&&Date.now()-forecast.at<3*keepFor?shape(forecast.x,forecast.at):{daily:[],weekly:[],forecast:[]};return x}
async function plan({number,surname},pdf){
 const {same}=await import('./match.mjs'),b=data.bookings.find(b=>same(b,number,surname))
 if(!b)return json(404,{error:'not-found'})
 // plan.mjs and pdf.mjs are the files the server uses. This small stand-in hands them the copied tables.
 globalThis.process??={env:{}}
 const {answer}=await import('./plan.mjs'),places=await file('places.json')
 const notes=Object.entries(places.slopes).map(([name,n])=>({name,note:n.en,note_de:n.de})),activities=places.activities.map(({id,...facts})=>({id,facts:JSON.stringify(facts)}))
 const db={prepare:sql=>({all:()=>sql.includes('slope_notes')?notes:sql.includes('activities')?activities:data.report.items,get:()=>undefined,run(){}})}
 const {number:booking_number,surname:_,...rest}=b,x=await answer(db,{booking_number,...rest,confirmed_ms:Date.now()},now())
 if(!pdf)return json(200,x)
 if(!x.plan)return json(404,x)
 const {weekPdf}=await import('./pdf.mjs')
 return new Response(weekPdf(x,pdf,new Map(data.report.items.map(p=>[p.id,p]))),{headers:{'Content-Type':'application/pdf'}})
}
export async function api(path,{body}={}){
 data??=await file('data.json')
 const ask=body?JSON.parse(body):{}
 if(path==='/api/forecast-refresh')return new Response(null,{status:await refresh()?204:503})
 if(path==='/api/plan')return plan(ask)
 if(path==='/api/plan.pdf')return plan(ask,ask.lang==='de'?'de':'en')
 if(!forecast||Date.now()-forecast.at>keepFor)await refresh()
 return json(200,{refreshing:false,...now(),snow:data.snow,report:data.report})
}
