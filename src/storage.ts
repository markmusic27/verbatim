import {loadVocabulary} from './book.ts'
import {initial,paced,prepare,type Profile} from './engine.ts'

export async function api(path:string,method='GET',body?:unknown){
 const res=await fetch(`/api/${path}`,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined})
 if(!res.ok){const e=await res.json().catch(()=>({}));throw new Error(res.status===409?'Another tab has saved changes. Reload to use its profile.':res.status===401&&path==='state'?'Your session ended. Sign in again to save.':e.error||'Server unavailable.')}
 return res.json()
}
export async function load(){
 const session=await api('session');if(!session.authenticated)return null
 const [state]=await Promise.all([api('state'),loadVocabulary()]),profile=paced((state.data??initial()) as Profile)
 return {local:session.local as boolean,profile,version:state.version as number,first:await prepare(profile)}
}
// Collapse intermediate snapshots while a write is in flight, without racing versions.
export function writer(version:number,report:(error:string)=>void){
 let pending:Profile|null=null,active:Promise<void>|null=null,timer:number|undefined
 function flush():Promise<void>{
  clearTimeout(timer);timer=undefined
  if(active)return active
  if(!pending)return Promise.resolve()
  const send=async()=>{
   while(pending){
    const p=pending;pending=null
    try{const result=await api('state','PUT',{version,data:p});version=result.version;report('')}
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
