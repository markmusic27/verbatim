import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {context,type Context} from './book.ts'

// One picture in a fixed frame. It fills the frame, so part of it is cut off; pressing and dragging
// moves the picture under the frame to see the rest.
function Shot({image}:{image:Context['images'][number]}){
 // Where the picture sits, as the share of its hidden part pushed off the left and top (50, 50: centered).
 const [at,move]=useState({x:50,y:50}),[held,hold]=useState(false)
 const from=useRef<{x:number;y:number;at:{x:number;y:number};spare:{x:number;y:number}}|null>(null)
 function press(e:PointerEvent<HTMLDivElement>){
  const img=e.currentTarget.querySelector('img')!,frame=e.currentTarget.getBoundingClientRect()
  if(!img.naturalWidth)return
  // The picture is scaled until it covers the frame; what is left over on each side is what can be dragged through.
  const scale=Math.max(frame.width/img.naturalWidth,frame.height/img.naturalHeight)
  from.current={x:e.clientX,y:e.clientY,at,spare:{x:img.naturalWidth*scale-frame.width,y:img.naturalHeight*scale-frame.height}}
  e.currentTarget.setPointerCapture(e.pointerId);hold(true)
 }
 function drag(e:PointerEvent<HTMLDivElement>){
  const start=from.current;if(!start)return
  const slide=(was:number,moved:number,spare:number)=>spare<1?was:Math.min(100,Math.max(0,was-moved/spare*100))
  move({x:slide(start.at.x,e.clientX-start.x,start.spare.x),y:slide(start.at.y,e.clientY-start.y,start.spare.y)})
 }
 const release=()=>{from.current=null;hold(false)}
 return <div className={held?'shot held':'shot'} title={image.alt} onPointerDown={press} onPointerMove={drag} onPointerUp={release} onPointerCancel={release}>
 <img src={image.src} alt={image.alt} draggable={false} style={{objectPosition:`${at.x}% ${at.y}%`}}/>
 {image.page&&<a href={image.page} target="_blank" rel="noreferrer" title="The picture's page, with its author and license" onPointerDown={e=>e.stopPropagation()}>↗</a>}
 </div>
}

// "More context" under an answered word: its first two pictures and a few lines on it, with where they
// came from. It is there only for words that have some, and stays folded until asked for (or M).
export function More({word}:{word:string}){
 const [found,set]=useState<Context|null>(null),[open,show]=useState(false)
 useEffect(()=>{
  let live=true
  // The pictures are fetched as soon as the word is answered, so opening doesn't wait on them.
  void context(word).then(c=>{if(!live)return;set(c);c?.images.slice(0,2).forEach(image=>{new Image().src=image.src})})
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
 const shots=found.images.slice(0,2)
 return <div className="more">
 <button className="more-toggle" aria-expanded={open} onClick={()=>show(!open)}><code>M</code>{open?'Less context':'More context'}</button>
 {open&&<div className="context" ref={box}>
 {shots.length>0&&<div className="shots">{shots.map(image=><Shot key={image.src} image={image}/>)}</div>}
 <p>{found.text}</p>
 {found.source&&<a className="source" href={found.source[1]} target="_blank" rel="noreferrer">{found.source[0]} ↗</a>}
 </div>}
 </div>
}
