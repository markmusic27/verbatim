import {own} from './content.ts'

// The vocabulary. Until the sourced files exist (scripts/vocab builds them), it is the hand-written list
// in the app itself. Once they load, lessons teach only the sourced words, and the hand-written ones
// stay (basic: true) so that words already practiced keep their place on the Vocabulary page.
export type Word={word:string;kind:string;rarity:number;archaic?:boolean;basic:boolean;meaning?:string;example?:string;wrong?:string[]}
// vocab-index.json: [word, kind, rarity, 1 if archaic], one for every word.
export type Row=[string,string,number,1?]
export let vocabulary:Word[]=own
export function useIndex(rows:Row[]){
 const names=new Set(rows.map(r=>r[0]))
 vocabulary=[...rows.map(([word,kind,rarity,archaic])=>({word,kind,rarity,archaic:!!archaic,basic:false})),...own.filter(v=>!names.has(v.word)).map(v=>({...v,basic:true}))]
}
export async function loadVocabulary(){
 try{const res=await fetch('/vocab-index.json');if(res.ok)useIndex(await res.json())}catch{/* No files yet, or offline: the list in the app stands. */}
}
// Meanings live in one small file per first two letters, vocab/ab.json: {word: [meaning, example, ...wrong]}.
const shards=new Map<string,Promise<Record<string,string[]>>>()
function shard(key:string){
 let file=shards.get(key)
 if(!file){
  file=fetch(`/vocab/${key}.json`).then(res=>{if(!res.ok)throw new Error('Vocabulary unavailable.');return res.json()})
  shards.set(key,file);file.catch(()=>shards.delete(key))
 }
 return file
}
// Gives these words their meaning, example and wrong answers, fetching what isn't here yet.
export async function fill(list:Word[]){
 await Promise.all(list.filter(v=>!v.meaning).map(async v=>{
  const entry=(await shard(v.word.slice(0,2).toLowerCase()))[v.word]
  if(!entry)throw new Error('Vocabulary unavailable.')
  ;[v.meaning,v.example]=entry;v.wrong=entry.slice(2)
 }))
}
