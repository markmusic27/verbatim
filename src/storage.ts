import {recallVocabulary} from './book.ts'
import {initial,paced,prepare,type Lesson,type Profile} from './engine.ts'

export async function api(path:string,method='GET',body?:unknown){
 const res=await fetch(`/api/${path}`,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined})
 if(!res.ok){const e=await res.json().catch(()=>({}));throw new Error(res.status===409?'Another tab has saved changes. Reload to use its profile.':res.status===401&&path==='state'?'Your session ended. Sign in again to save.':e.error||'Server unavailable.')}
 return res.json()
}
// What the server holds for whoever is signed in: one profile and the version it was saved as.
export type Saved={version:number;profile:Profile;local:boolean}
// A session is a saved profile on screen: its first lesson, and whether its version is still the
// server's (confirmed), which the first save waits for.
export type Session=Saved&{first:Lesson;stamp:number;confirmed:Promise<boolean>}
// The profile as last saved is kept in this browser too. Opening the page shows it at once and asks
// the server in the background; signing out, or a server that says signed out, clears it.
const kept='verbatim-profile'
export function remembered():Saved|null{
 try{const saved=JSON.parse(localStorage.getItem(kept)??'null');return saved&&Number.isSafeInteger(saved.version)&&saved.profile?saved:null}catch{return null}
}
export function remember(saved:Saved|null){
 try{if(saved)localStorage.setItem(kept,JSON.stringify({version:saved.version,profile:saved.profile,local:saved.local}));else localStorage.removeItem(kept)}catch{/* No room, or no storage: the server is asked instead. */}
}
// Resolves to null when nobody is signed in.
export async function fetchState():Promise<Saved|null>{
 const res=await fetch('/api/state')
 if(res.status===401)return null
 if(!res.ok)throw new Error((await res.json().catch(()=>({}))).error||'Server unavailable.')
 const state=await res.json()
 return {version:state.version,profile:paced((state.data??initial()) as Profile),local:!!state.local}
}
let stamps=0
// The session to show before the server has answered: the remembered profile, if its vocabulary is
// here as well and its first lesson needs nothing fetched.
export function instant(server:Promise<Saved|null>):Session|null{
 const saved=remembered();if(!saved||!recallVocabulary())return null
 const profile=paced(saved.profile),first=prepare(profile);if(first instanceof Promise)return null
 // If the server can't be reached, saving goes ahead and reports its own failure.
 return {...saved,profile,first,stamp:++stamps,confirmed:server.then(now=>!!now&&now.version===saved.version,()=>true)}
}
export async function open(saved:Saved):Promise<Session>{
 remember(saved)
 return {...saved,first:await prepare(saved.profile),stamp:++stamps,confirmed:Promise.resolve(true)}
}
// Collapse intermediate snapshots while a write is in flight, without racing versions.
export function writer(session:Pick<Session,'version'|'local'|'confirmed'>,report:(error:string)=>void){
 let version=session.version,pending:Profile|null=null,active:Promise<void>|null=null,timer:number|undefined
 function flush():Promise<void>{
  clearTimeout(timer);timer=undefined
  if(active)return active
  if(!pending)return Promise.resolve()
  const send=async()=>{
   // A profile shown from this browser's copy is saved only once the server has confirmed that copy
   // is current; if it wasn't, the page is already switching to the server's.
   if(!await session.confirmed){pending=null;return}
   while(pending){
    const p=pending;pending=null
    try{const result=await api('state','PUT',{version,data:p});version=result.version;remember({version,profile:p,local:session.local});report('')}
    catch(e){pending??=p;report((e as Error).message);throw e}
   }
  }
  active=send().finally(()=>{active=null});return active
 }
 function queue(p:Profile,now=true){pending=p;if(now)void flush().catch(()=>{});else timer??=window.setTimeout(()=>{timer=undefined;void flush().catch(()=>{})},4000)}
 return {queue,flush,dirty:()=>!!pending||!!active}
}
export function download(profile:Profile){
 const url=URL.createObjectURL(new Blob([JSON.stringify(profile)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='typing-profile.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
