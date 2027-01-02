import {useEffect,useRef,useState} from 'react'
import {context,type Context} from './book.ts'

// "More context" under an answered word: a couple of pictures and a few lines on it, with where they
// came from. It is there only for words that have some, and stays folded until asked for (or M).
export function More({word}:{word:string}){
 const [found,set]=useState<Context|null>(null),[open,show]=useState(false)
 useEffect(()=>{
  let live=true
  // The pictures are fetched as soon as the word is answered, so opening doesn't wait on them.
  void context(word).then(c=>{if(!live)return;set(c);c?.images.forEach(image=>{new Image().src=image.src})})
  return ()=>{live=false}
 },[word])
 useEffect(()=>{
  if(!found)return
  const handle=(e:KeyboardEvent)=>{if(e.metaKey||e.altKey||e.ctrlKey||e.repeat||e.key.toLowerCase()!=='m')return;e.preventDefault();show(now=>!now)}
  window.addEventListener('keydown',handle);return ()=>window.removeEventListener('keydown',handle)
 },[found])
 // Opened, it is brought into view: in a short window it starts below the answers.
 const box=useRef<HTMLDivElement>(null)
 useEffect(()=>{if(open)box.current?.scrollIntoView({block:'nearest',behavior:'smooth'})},[open])
 if(!found)return null
 return <div className="more">
 <button className="more-toggle" aria-expanded={open} onClick={()=>show(!open)}><code>M</code>{open?'Less context':'More context'}</button>
 {open&&<div className="context" ref={box}>
 {found.images.length>0&&<div className="shots">{found.images.map(image=><a key={image.src} href={image.page??image.src} target="_blank" rel="noreferrer" title={image.alt}><img src={image.src} alt={image.alt}/></a>)}</div>}
 <p>{found.text}</p>
 {found.source&&<a className="source" href={found.source[1]} target="_blank" rel="noreferrer">{found.source[0]} ↗</a>}
 </div>}
 </div>
}
