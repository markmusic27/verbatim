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
 // Meanings already fetched carry over when a newer index replaces the one in use.
 const had=new Map(vocabulary.filter(v=>!v.basic&&v.meaning).map(v=>[v.word,v]))
 vocabulary=[...rows.map(([word,kind,rarity,archaic])=>({...had.get(word),word,kind,rarity,archaic:!!archaic,basic:false})),...own.filter(v=>!names.has(v.word)).map(v=>({...v,basic:true}))]
}
// The index as last fetched is kept in this browser, so the first lesson doesn't wait for the network.
const kept='verbatim-vocabulary'
let inUse=''
export function recallVocabulary(){
 try{const text=localStorage.getItem(kept);if(!text)return false;const rows=JSON.parse(text);useIndex(rows);inUse=JSON.stringify(rows);return true}catch{return false}
}
export async function loadVocabulary(){
 try{
  const res=await fetch('/vocab-index.json');if(!res.ok)return
  const rows=await res.json(),text=JSON.stringify(rows);if(text===inUse)return
  useIndex(rows);inUse=text
  try{localStorage.setItem(kept,text)}catch{/* No room, or no storage: it is fetched again next time. */}
 }catch{/* No files yet, or offline: the list in the app stands. */}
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
// More about a word, for after it has been answered: a few lines and a couple of pictures, kept like the
// meanings in one small file per first two letters, context/go.json: {word: {t, s: [name, address], i: [[picture, what it shows, its page]]}}.
export type Context={text:string;source?:[string,string];images:{src:string;alt:string;page?:string}[]}
type Kept={t:string;s?:[string,string];i?:[string,string,string?][]}
const notes=new Map<string,Promise<Record<string,Kept>>>()
// Resolves to null for a word that has none (yet), or when its file can't be had.
export function context(word:string):Promise<Context|null>{
 const key=word.slice(0,2).toLowerCase()
 let file=notes.get(key)
 if(!file){file=fetch(`/context/${key}.json`).then(res=>res.ok?res.json():{},()=>({}));notes.set(key,file)}
 return file.then(words=>{const kept=words[word];return kept?{text:kept.t,source:kept.s,images:(kept.i??[]).map(([src,alt,page])=>({src,alt,page}))}:null})
}
