import {useEffect,useLayoutEffect,useRef,useState,type CSSProperties} from 'react'
import {Icon,Digits} from './Icon.tsx'
import {clock,day,fit,goal,streakState,order,skipped,trend,type Lesson,type Profile,type Run,type Settings} from './engine.ts'
import {Keyboard} from './Keyboard.tsx'

export function Goal({ms,p}:{ms:number;p:Profile}){
 const {n,freeze,frozen}=streakState(p.days,day(p.settings.zone)),lit=ms>=goal
 const note=lit?`${n}-day streak. Today's goal is done.`
  :frozen?`${n}-day streak, frozen: yesterday was missed. Reach 10 minutes today or it ends.`
  :`${n}-day streak. Reach 10 minutes today to keep it. ${freeze?'One missed day would be covered by your freeze.':'Your freeze is used; it returns after seven goal days.'}`
 return <><span className="label">Daily goal:</span><div className="flex items-center gap-4" title={`${clock(ms)} of active typing today`}>
 <code>{Math.floor(ms/goal*100)}%/10 minutes</code><span className="goal-bar" role="progressbar" aria-label="Daily practice" aria-valuenow={Math.floor(ms/goal*100)}><span className="fill" style={{width:`${Math.min(1,ms/goal)*100}%`}}/></span>
 {n>0&&<span className={frozen?'streak frozen':'streak'} title={note}><Icon name="flame"/><Digits n={n}/></span>}</div></>}
function Metric({name,value,prev,unit='',places=0}:{name:string;value?:number;prev?:number;unit?:string;places?:number}){
 const d=value!==undefined&&prev!==undefined?value-prev:0
 const fmt=(n:number)=>n.toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places})+unit
 return <span><span className="label">{name}: </span><code>{value===undefined?'—':fmt(value)}{d!==0&&<> (<span className={d>0?'positive':'negative'}>{d>0?'↑+':'↓'}{fmt(d)}</span>)</>}</code></span>
}
export function Statistics({p,l,r,ms,test,remaining}:{p:Profile;l:Lesson;r:Run;ms:number;test:boolean;remaining:number}){
 // As on keybr, these numbers are the last finished round, with the change from the one before; they
 // stay put while you type and move when the round ends. Tests and lessons are compared with their own kind.
 const rounds=p.history.filter(h=>(h.mode==='Test')===test),rates=rounds.at(-1),prev=rounds.at(-2)
 const key=p.keys[l.focus],target=p.settings.target
 // The accuracy streak, like the numbers above it, changes only when a round ends.
 const streak=p.streak
 // Hovering a key shows its card; typing puts it away.
 const [card,show]=useState<{c:string;row:number}|null>(null)
 useEffect(()=>show(null),[r.attempts])
 return <div className="statistics">
 <span className="label">Metrics:</span><div className="metric-row"><Metric name="Speed" value={rates?.wpm} prev={prev?.wpm} places={1} unit="wpm"/><Metric name="Accuracy" value={rates?.accuracy} prev={prev?.accuracy} places={2} unit="%"/><Metric name="Score" value={rates?.score} prev={prev?.score}/></div>
 {test?<><span className="label">Time left:</span><code>{clock(Math.ceil(remaining/1000)*1000)}</code></>:<>
 <span className="label">All keys:</span><div className="key-strip" onMouseLeave={()=>show(null)}>{[...order].map((c,i)=>{
 const k=p.keys[c], locked=p.settings.mode==='Guided'&&i>=p.unlocked
 return <Tile key={c} c={c} state={locked?'locked':''} current={c===l.focus} confidence={k?.samples?k.recent/target:undefined} onHover={()=>show({c,row:0})}/>})}
 {card?.row===0&&<KeyCard c={card.c} p={p} focus={l.focus}/>}</div>
 <span className="label">Current key:</span><div className="metric-row key-strip" onMouseLeave={()=>show(null)}><Tile c={l.focus} current confidence={key?.samples?key.recent/target:undefined} onHover={()=>show({c:l.focus,row:1})}/><KeyRates c={l.focus} p={p}/>
 {card?.row===1&&<KeyCard c={card.c} p={p} focus={l.focus}/>}</div></>}
 <span className="label">Accuracy:</span><span>{streak?`${streak} correct in a row. Best: ${p.bestStreak}.`:'No accuracy streaks.'}</span>
 <Goal ms={ms} p={p}/></div>
}
function Tile({c,state='',current=false,confidence,onHover}:{c:string;state?:string;current?:boolean;confidence?:number;onHover?:()=>void}){
 const calibrated=!state&&confidence!==undefined
 return <span className={`tile ${state} ${current?'current':''} ${calibrated?'calibrated':''}`} style={calibrated?{'--c':`${Math.round(Math.min(1,confidence)*100)}%`} as CSSProperties:undefined} onMouseEnter={onHover}>{c.toUpperCase()}</span>
}
// A key's last and best speed against the target, and how fast it is improving.
function KeyRates({c,p}:{c:string;p:Profile}){
 const key=p.keys[c],target=p.settings.target,slope=trend(p.trails?.[c]??[])
 const rate=(x?:number)=>x?`${x.toFixed(1)}wpm (${Math.round(x/target*100)}%)`:'—'
 return <><MetricText title="Last speed" value={rate(key?.last)}/><MetricText title="Top speed" value={rate(key?.best)}/>
 <span><span className="label">Learning rate: </span><code className={slope===null?'':slope<0?'negative':'positive'}>{slope===null?'Uncertain':`${slope>=0?'+':''}${slope.toFixed(1)}wpm/lesson`}</code></span></>
}
// The card under a hovered key, as on keybr: its numbers, where it stands, and its speed lesson by lesson.
function KeyCard({c,p,focus}:{c:string;p:Profile;focus:string}){
 const key=p.keys[c],target=p.settings.target,guided=p.settings.mode==='Guided',locked=guided&&order.indexOf(c)>=p.unlocked
 const values=(p.trails?.[c]??[]).slice(-30)
 const note=locked?'This letter is still locked.':!guided?'':c===focus?`Practice is on this letter until it holds ${target} wpm at 95% accuracy over 10 timed hits.`:'This letter is already unlocked.'
 return <div className="key-card" role="tooltip">
 <div className="metric-row"><Tile c={c} state={locked?'locked':''} confidence={key?.samples?key.recent/target:undefined}/><KeyRates c={c} p={p}/></div>
 {note&&<p>{note}</p>}
 {values.length>1?<Trail values={values} target={target}/>:!locked&&<p className="soft">Its speed will be charted here after a couple of lessons.</p>}
 </div>
}
function Trail({values,target}:{values:number[];target:number}){
 // The fitted curve is drawn through the scatter, as on keybr.
 const curve=fit(values),steps=Array.from({length:61},(_,i)=>i/60),fitted=steps.map(curve.at)
 const W=640,H=200,L=60,R=64,T=10,B=24,low=Math.min(target,...values,...fitted),high=Math.max(target,...values,...fitted),pad=Math.max(2,(high-low)*.12)
 const x=(i:number)=>L+i/(values.length-1)*(W-L-R),y=(v:number)=>T+(high+pad-v)/(high-low+2*pad)*(H-T-B)
 return <svg className="trail" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Speed over the last ${values.length} lessons with this letter`}>
 {[low,(low+high)/2,high].map((v,i)=><g key={i}><path className="grid" d={`M${L} ${y(v)}H${W-R}`}/><text x={L-8} y={y(v)+3.5} textAnchor="end">{v.toFixed(1)}wpm</text></g>)}
 <path className="axis" d={`M${L} ${T}V${H-B}`}/>
 <path className="threshold" d={`M${L} ${y(target)}H${W-R+10}`}/><text className="threshold-label" x={W-R+14} y={y(target)+3.5}>{target.toFixed(1)}wpm</text>
 <polyline className="line" points={steps.map((t,i)=>`${L+t*(W-L-R)},${y(fitted[i])}`).join(' ')}/>
 {values.map((v,i)=><circle key={i} cx={x(i)} cy={y(v)} r="4.5"/>)}
 <text x={x(0)} y={H-6} textAnchor="middle">1</text><text x={x(values.length-1)} y={H-6} textAnchor="middle">{values.length}</text>
 </svg>
}
function MetricText({title,value}:{title:string;value:string}){return <span><span className="label">{title}: </span><code>{value}</code></span>}
function Lines({l,r,s,test}:{l:Lesson;r:Run;s:Settings;test:boolean}){
 const current=useRef<HTMLSpanElement>(null),viewport=useRef<HTMLDivElement>(null),cursor=useRef<HTMLSpanElement>(null),line=useRef(-1)
 useLayoutEffect(()=>{const el=current.current,box=viewport.current,bar=cursor.current;if(!el||!box||!bar)return
 const align=()=>{
  const height=parseFloat(getComputedStyle(box).lineHeight);box.scrollTop=Math.max(0,Math.floor(el.offsetTop/height)-1)*height
  // The underline glides along a line, as keybr's does, and jumps when the line changes.
  bar.style.transitionDuration=el.offsetTop===line.current?'':'0s';line.current=el.offsetTop
  bar.style.width=el.offsetWidth+'px';bar.style.transform=`translate(${el.offsetLeft}px,${el.offsetTop+el.offsetHeight}px)`
 }
 align();const observer=new ResizeObserver(align);observer.observe(box);return ()=>observer.disconnect()},[r.typed.length,l])
 // In a test a fixed letter is simply right again; a word left with mistakes in it gets underlined.
 const slips=new Set(test?[]:r.slips)
 const flawed=(start:number,length:number)=>test&&r.typed.length>start+length&&(!!r.extras[start+length]||[...r.typed.slice(start,start+length)].some((c,i)=>c!==l.text[start+i]))
 let offset=0
 return <div className={`lines ${test?'timed':''}`} ref={viewport} style={{fontSize:`${s.size}em`}} aria-label={l.text} data-lesson={l.text}>
 {l.text.split(' ').map((word,w)=>{
 const start=offset;offset+=word.length+1
 if(test&&start>r.typed.length+650)return null
 const text=word+(offset<=l.text.length?' ':'')
 return <span className={`word ${flawed(start,word.length)?'flawed':''}`} key={w}>{[...text].map((c,i)=>{const idx=start+i,here=idx===r.typed.length,typed=r.typed[idx],extra=c===' '&&test?r.extras[idx]:''
 return <span key={i}>{extra&&<span className="extra">{extra}</span>}<span ref={here?current:null} className={`${c===' '?'space ':''}${here?'caret ':''}${typed&&typed!==skipped?(typed===c&&!slips.has(idx)?'correct':'wrong'):here&&r.miss?'wrong':c===' '?'dot':''}`}>{c===' '?'\u00a0':c}</span></span>})}</span>})}<span ref={cursor} className={`cursor ${r.miss?'missed':''}`}/></div>
}
type Props={l:Lesson;p:Profile;r:Run;test:boolean;remaining:number;ms:number;full:boolean;sentences:()=>void;reset:(skip:boolean)=>void;fullScreen:()=>void;settings:()=>void;duration:(n:number)=>void}
export function Practice({l,p,r,test,remaining,ms,full,sentences,reset,fullScreen,settings,duration}:Props){
 const s=p.settings
 return <section className="practice">
 <div className="tools flex items-center">
 <button title="Restart (⌥ ←)" onClick={()=>reset(false)}><Icon name="restart"/></button>
 <button title="New text (⌥ →)" onClick={()=>reset(true)}><Icon name="skip"/></button>
 {!test&&<button title={s.mode==='Passages'?'Back to words':'Sentences: capitals and punctuation'} aria-pressed={s.mode==='Passages'} onClick={sentences}><Icon name="sentences"/></button>}
 <button title={full?'Exit full screen':'Full screen'} onClick={fullScreen}><Icon name={full?'shrink':'expand'}/></button>
 <button title="Settings" onClick={settings}><Icon name="settings"/></button></div>
 {test&&<div className="test-options flex items-center"><span>Typing Test</span>{[15,30,60,120].map(n=><button key={n} aria-pressed={s.duration===n} onClick={()=>duration(n)}>{n}s</button>)}</div>}
 <Statistics {...{p,l,r,ms,test,remaining}}/>
 <Lines {...{l,r,s,test}}/>
 {s.keyboard&&<Keyboard next={l.text[r.typed.length]??''} colorsOn={s.colors} guide={s.circle} step={r.typed.length} miss={r.miss}/>}
 </section>
}
export function PracticeSettings({profile,onApply,close}:{profile:Profile;onApply:(s:Settings,n:number)=>void;close:()=>void}){
 const [s,set]=useState(profile.settings),[n,unlock]=useState(profile.unlocked)
 const check=(key:keyof Settings,title:string,disabled=false)=><label className="choice"><input type="checkbox" checked={Boolean(s[key])} disabled={disabled} onChange={e=>set({...s,[key]:e.target.checked})}/>{title}</label>
 const select=(name:keyof Settings,title:string,options:[number,string][])=> <label>{title}<select value={Number(s[name])} onChange={e=>set({...s,[name]:Number(e.target.value)})}>{options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 return <form onSubmit={e=>{e.preventDefault();onApply(s,n)}}><div className="dialog-head"><h2>Settings</h2></div><div className="dialog-body">
 <fieldset><legend>Practice</legend><div className="segments">{(['Guided','All keys','Passages'] as const).map(m=><button type="button" key={m} aria-pressed={s.mode===m} onClick={()=>set({...s,mode:m})}>{m==='Passages'?'Sentences':m}</button>)}</div>
 {s.mode==='Guided'?<><label>Unlocked letters <input type="range" min={6} max={26} value={n} onChange={e=>unlock(+e.target.value)}/><code>{n}/26</code></label><p>The next letter unlocks once every unlocked letter holds {s.target} wpm at 95% recent accuracy over at least 10 timed hits. If an earlier letter slips, practice goes back to it.</p></>:<p>{s.mode==='Passages'?'Whole sentences with capitals and punctuation, and no numbers.':'Use the full alphabet, without waiting for unlocks.'}</p>}
 <label>Target speed <input type="range" min={15} max={150} step={5} value={s.target} onChange={e=>set({...s,target:+e.target.value})}/><code>{s.target} wpm</code></label>
 {select('length','Lesson length',[[80,'Short'],[140,'Standard'],[230,'Long']])}
 {select('quiz','Vocabulary',[[0,'Off'],[1,'A word every lesson'],[2,'Two words every lesson']])}
 </fieldset>
 <fieldset><legend>Text and typing</legend><div className="grid grid-cols-2 gap-2">{check('capitals','Capitals',s.mode==='Passages')}{check('punctuation','Punctuation',s.mode==='Passages')}{check('numbers','Numbers',s.mode==='Passages')}{check('strict','Stop on mistakes')}{check('keyboard','Show keyboard')}{check('colors','Finger colors',!s.keyboard)}{check('circle','Circle the key when I pause',!s.keyboard)}</div>
 {select('size','Text size',[[1.5,'Small'],[2,'Standard'],[2.5,'Large'],[3,'Extra large']])}
 <label>Day resets at midnight<select value={s.zone} onChange={e=>set({...s,zone:e.target.value})}>{[...new Set([s.zone,Intl.DateTimeFormat().resolvedOptions().timeZone,...Intl.supportedValuesOf('timeZone')])].map(z=><option key={z}>{z}</option>)}</select></label>
 </fieldset></div><div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary">Apply and restart</button></div></form>
}
