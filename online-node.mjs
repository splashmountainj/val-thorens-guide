// Only for the online copy: the few Node functions that plan.mjs, places.mjs and pdf.mjs use, for a browser.
const names=['usual.json','pdf-header.jpg']
const files=Object.fromEntries(await Promise.all(names.map(async f=>[f,new Uint8Array(await(await fetch(new URL(f,import.meta.url))).arrayBuffer())])))
export default {readFileSync:(url,text)=>{const b=files[String(url).split('/').pop()];return text?new TextDecoder().decode(b):b}}
// The key only matters where plans are saved, and the online copy saves none.
export const createHash=()=>({update(){return this},digest:()=>''})
globalThis.Buffer??={
 from:(x,kind)=>typeof x!=='string'?Uint8Array.from(x):kind==='latin1'?Uint8Array.from(x,c=>c.charCodeAt(0)):new TextEncoder().encode(x),
 concat:list=>{const all=new Uint8Array(list.reduce((n,b)=>n+b.length,0));let at=0;for(const b of list){all.set(b,at);at+=b.length}return all}
}
