import {useState,type CSSProperties} from 'react'
import {Icon,Rarity} from './Icon.tsx'
import {clock,order,pct,speed,day,dayStreak,filled,goal,learned,seenAt,type Profile,type Result} from './engine.ts'
import {download} from './storage.ts'
import {fill,vocabulary,type Word} from './book.ts'
import {Goal} from './Practice.tsx'

const date=(ms:number)=>new Date(ms).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
function Chart({history}:{history:Result[]}){
 const [metric,set]=useState<'wpm'|'accuracy'|'score'>('wpm'),[hover,point]=useState<number|null>(null)
 const values=history.slice(-40),max=metric==='accuracy'?100:Math.max(10,...values.map(v=>Math.ceil(v[metric]/10)*10))
 const x=(i:number)=>values.length===1?365:44+i*650/(values.length-1),y=(i:number)=>152-132*values[i][metric]/max
 const h=hover!==null&&values[hover]?hover:null
 return <><div className="flex items-center flex-wrap gap-3"><h3 className="mr-auto">Last {values.length} {values.length===1?'result':'results'}</h3>{(['wpm','accuracy','score'] as const).map((m,i)=><button key={m} aria-pressed={metric===m} onClick={()=>set(m)}>{['Speed (wpm)','Accuracy (%)','Score'][i]}</button>)}</div>
 <div className="plot" style={{'--chart':`var(--chart-${metric})`} as CSSProperties} onMouseLeave={()=>point(null)}><svg viewBox="0 0 720 176" role="img" aria-label={`Recent ${metric} by lesson, oldest first`}>
 {[0,.5,1].map(n=><g key={n}><text x={36} y={156-132*n} textAnchor="end">{n*max}</text><path d={`M44 ${152-n*132}H700`} stroke="var(--line)"/></g>)}
 <polyline points={values.map((_,i)=>`${x(i)},${y(i)}`).join(' ')} fill="none" stroke="var(--chart)" strokeWidth="2"/>
 {values.map((v,i)=><g key={i} onMouseEnter={()=>point(i)} onFocus={()=>point(i)} onBlur={()=>point(null)} tabIndex={0} aria-label={`${date(v.at)}: ${v[metric].toFixed(1)} ${metric}`}>
 {i===h&&<path d={`M${x(i)} 12V152`} stroke="currentColor" opacity=".5" strokeDasharray="3 3"/>}
 <circle cx={x(i)} cy={y(i)} r={i===h?6:4} stroke="var(--bg)" strokeWidth={2} fill="var(--chart)"/><rect x={x(i)-325/Math.max(1,values.length-1)} y={8} width={650/Math.max(1,values.length-1)} height={152} fill="transparent"/>
 </g>)}<text x={44} y={172}>{date(values[0].at)}</text>{values.length>1&&<text x={694} y={172} textAnchor="end">{date(values.at(-1)!.at)}</text>}</svg>
 {h!==null&&<div className="tip" style={{left:`${Math.min(75,Math.max(1,x(h)/7.2-12))}%`}}>{date(values[h].at)}<br/>{values[h][metric].toFixed(1)} {metric==='accuracy'?'%':metric}</div>}</div></>
}
export function ProfilePage({p,ms,logout}:{p:Profile;ms:number;logout:()=>void}){
 const [filter,set]=useState('All'),[tab,show]=useState('History'),[page,turn]=useState(0)
 const history=p.history.filter(v=>filter==='All'||(v.mode==='Test')===(filter==='Tests'))
 const avg=(m:'accuracy'|'wpm')=>history.length?(history.reduce((a,v)=>a+v[m],0)/history.length).toFixed(1):'—'
 const best=history.reduce((a,v)=>Math.max(a,v.wpm),0)
 const total=Object.values(p.days).reduce((a,b)=>a+b,0)
 const days=Object.keys(p.days).sort().reverse()
 return <section className="page"><div className="page-head"><div className="flex items-center justify-between"><h2>Profile</h2><div className="flex gap-2"><button className="inline-flex items-center gap-2" onClick={()=>download(p)}><Icon name="export"/>Export data</button><button className="danger inline-flex items-center gap-2" onClick={logout}><Icon name="signout"/>Log out</button></div></div></div>
 <div className="statistics compact"><Goal ms={ms} p={p}/><span className="label">All time:</span><div> <code>{Math.floor(total/3600000)}h {Math.floor(total/60000)%60}m</code> typing, <code>{days.filter(d=>p.days[d]>=goal).length}</code> {days.filter(d=>p.days[d]>=goal).length===1?"daily goal":"daily goals"} reached, <code>{dayStreak(p.days,day(p.settings.zone))}</code>-day streak</div><span className="label">Vocabulary:</span><div><Filled p={p}/></div><span className="label">Keys:</span><div><code>{p.unlocked}/26</code> unlocked, best streak <code>{p.bestStreak}</code> characters</div></div>
 <div className="tabs">{['History','Key statistics','Daily activity'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{show(t);turn(0)}}>{t}</button>)}</div>
 {tab==='History'?<><div className="flex items-center gap-4 flex-wrap mb-5"><select aria-label="Results" value={filter} onChange={e=>{set(e.target.value);turn(0)}}>{['All','Practice','Tests'].map(f=><option key={f}>{f}</option>)}</select>{history.length>0&&<span>Average: <code>{avg('wpm')} wpm</code> at <code>{avg('accuracy')}%</code>　 Best: <code>{best.toFixed(1)} wpm</code></span>}</div>
 {!history.length?<p>Finish {filter==='Tests'?'a typing test':'a lesson'} to see your results here.</p>:<><Chart history={history}/><div className="overflow-auto"><table><thead><tr>{['Date','Mode','Time','WPM','Accuracy','Errors','Score'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{history.slice().reverse().slice(page*12,page*12+12).map(v=><tr key={v.at}><td>{date(v.at)}</td><td>{v.mode}{v.mode==='Guided'?` (${v.focus.toUpperCase()})`:''}</td><td>{clock(v.ms)}</td><td>{v.wpm.toFixed(1)}</td><td>{v.accuracy.toFixed(2)}%</td><td>{v.errors}</td><td>{v.score}</td></tr>)}</tbody></table></div>
 {history.length>12&&<div className="actions"><button disabled={!page} onClick={()=>turn(page-1)}>Newer</button><button disabled={(page+1)*12>=history.length} onClick={()=>turn(page+1)}>Older</button></div>}</>}
 </>:tab==='Key statistics'?<div className="overflow-auto"><table><thead><tr>{['Key','Hits','Errors','Accuracy','Mean wpm','Last wpm','Best wpm'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{[...new Set([...order,...Object.keys(p.keys)])].map(c=>{const k=p.keys[c];return <tr key={c}><td>{c===' '?'Space':c.toUpperCase()}</td><td>{k?.n??0}</td><td>{k?.bad??0}</td><td>{k?pct(k.n,k.bad).toFixed(1)+'%':'—'}</td><td>{k?.samples?speed(k.ms,k.samples).toFixed(1):'—'}</td><td>{k?.last?.toFixed(1)??'—'}</td><td>{k?.best?.toFixed(1)??'—'}</td></tr>})}</tbody></table></div>:<><p>Midnight in {p.settings.zone.replaceAll('_',' ')} starts a new day.</p><table><thead><tr><th>Day</th><th>Active time</th><th>Goal</th></tr></thead><tbody>{days.map(d=><tr key={d}><td>{d===day(p.settings.zone)?'Today':new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</td><td>{clock(p.days[d])}</td><td>{p.days[d]>=goal?'Reached':`${Math.floor(p.days[d]/goal*100)}%`}</td></tr>)}</tbody></table></>}
 </section>
}
// "12 of 340 learned (3.5%)": how much of the whole vocabulary is filled in.
function Filled({p}:{p:Profile}){
 const {done,total,percent}=filled(p.reviews,vocabulary)
 return <><code>{done.toLocaleString('en-US')}</code> of <code>{total.toLocaleString('en-US')}</code> words learned (<code>{percent<10?percent.toFixed(1):Math.round(percent)}%</code>)</>
}
export function Wordbook({p,review}:{p:Profile;review:(list:string[])=>void}){
 // Two choices: the order (most recently seen first, or rarest first) and whether to show only today's words.
 const [byRarity,sortRare]=useState(false),[onlyToday,filterToday]=useState(false),[failed,fail]=useState(''),[,redraw]=useState(0)
 // A word's meaning is fetched when its row is opened.
 const open=(v:Word)=>{fail('');fill([v]).then(()=>redraw(n=>n+1),()=>fail(v.word))}
 const list=vocabulary.filter(v=>p.reviews[v.word]),due=list.filter(v=>!learned(p.reviews[v.word])&&p.reviews[v.word].due<=Date.now())
 const today=day(p.settings.zone),recent=list.filter(v=>{const at=seenAt(p.reviews[v.word]);return at>0&&day(p.settings.zone,at)===today})
 // Normal: the word that came up last is on top. By rarity: rarest first, most recent first within a rarity.
 const last=(word:string)=>seenAt(p.reviews[word])
 const shown=(onlyToday?recent:list).slice().sort((x,y)=>(byRarity?y.rarity-x.rarity:0)||last(y.word)-last(x.word)||x.word.localeCompare(y.word))
 const count=(n:number)=>`${n} ${n===1?'word':'words'}`
 return <section className="page"><div className="page-head"><div className="flex items-center justify-between"><h2>Vocabulary</h2>{list.length>0&&<button className="primary" onClick={()=>review((due.length?due:list).map(v=>v.word))}>{due.length?`Review ${due.length} due`:'Review all'}</button>}</div>
 <p>{!list.length?'New words appear in your lessons. Finish one to start your word list.':onlyToday?`${count(recent.length)} today, of ${list.length} practiced.`:`${count(list.length)} practiced. Open a word for its meaning and an example.`}{list.length>0&&<><br/><Filled p={p}/></>}</p>
 {list.length>0&&<div className="segments views"><button aria-pressed={!byRarity} onClick={()=>sortRare(false)}>Normal</button><button aria-pressed={byRarity} onClick={()=>sortRare(true)}>By rarity</button><span className="gap"/><button aria-pressed={onlyToday} onClick={()=>filterToday(!onlyToday)}>Today</button></div>}</div>
 {onlyToday&&!shown.length&&list.length>0&&<p className="soft">No words have come up yet today.</p>}
 {shown.map(v=>{const stats=p.reviews[v.word];return <details key={v.word} onToggle={e=>{if(e.currentTarget.open&&!v.meaning)open(v)}}><summary><span className="word-name"><code>{v.word}</code><Rarity tier={v.rarity} archaic={v.archaic}/></span><span className="float-right label">{stats.right}/{stats.attempts} correct　{learned(stats)?'Learned':stats.due<=Date.now()?'Due now':`Back at ${date(stats.due)}`}</span></summary><p>{v.meaning??(failed===v.word?'The meaning could not be loaded. Close and open the word to try again.':'Loading…')}</p>{v.example&&<p><i>{v.example}</i></p>}<button onClick={()=>review([v.word])}>Quiz me</button></details>})}</section>
}
