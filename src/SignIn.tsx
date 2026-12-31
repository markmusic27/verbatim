import {useEffect,useRef,useState} from 'react'
import {passages} from './content.ts'
import {shuffled} from './engine.ts'

const failures:Record<string,string>={denied:"That Google account can't open this site.",failed:"Google sign-in didn't finish. Try again."}
// A page of practice text: the sentence passages, shuffled and run together, enough to fill any window.
// Words are joined by keybr's dot in place of a space; the zero-width space after each lets lines wrap.
const dot='·',gap=dot+'\u200b'
const page=()=>shuffled(passages).join(' ').replaceAll(' ',gap)
// The backdrop is the practice text itself, filling the window, with a cursor typing its way through it.
function Words(){
 const [text,write]=useState(page),[at,move]=useState(()=>{const from=260+Math.floor(Math.random()*320),stop=text.indexOf('.'+gap,from);return stop<0?0:stop+1+gap.length}),tempo=useRef(1)
 useEffect(()=>{
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
  // Typed the way a person types: the pace drifts between quick runs and slower stretches, each key
  // lands a little early or late, words and sentences get a breath, and now and then there is a hesitation.
  tempo.current=Math.min(2.1,Math.max(.5,tempo.current*(.86+Math.random()*.3)))
  const key=62*tempo.current*(.55+Math.random()*.9)
  const breath=text[at]!==dot?0:/[.?!]/.test(text[at-1]??'')?320+Math.random()*520:40+Math.random()*130
  const pause=key+breath+(Math.random()<.025?260+Math.random()*520:0)
  const timer=setTimeout(()=>{if(at>=text.length-1){write(page());move(0)}else move(at+(text[at+1]==='\u200b'?2:1))},pause)
  return()=>clearTimeout(timer)
 },[at,text])
 return <div className="backdrop" aria-hidden="true"><span className="typed">{text.slice(0,at)}</span><span className={`next ${text[at]===dot?'':'letter'}`}>{text[at]}</span>{text.slice(at+1)}</div>
}
export function SignIn(){
 const [problem]=useState(()=>{const code=new URLSearchParams(location.search).get('signin');if(code)history.replaceState(null,'','/');return code?failures[code]??failures.failed:''})
 return <><Words/><main className="banner"><img src="/mascot.png" alt=""/><h1 className="wordmark">Verbatim</h1>
 <a className="google" href="/api/auth/google" onClick={()=>sessionStorage.removeItem('logged-out')}>Continue with Google</a>
 {problem&&<span role="alert">{problem}</span>}</main></>
}
