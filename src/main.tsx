import {useState,useEffect,useRef,useLayoutEffect,type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {Icon,Rarity} from './Icon.tsx'
import {SignIn} from './SignIn.tsx'
import {choices,clock,day,emptyRun,finish,goal,nextReview,order,prepare,strike,type Lesson,type Profile,type Settings as Options} from './engine.ts'
import {fill,loadVocabulary,vocabulary,type Word} from './book.ts'
import {More} from './More.tsx'
import {Practice,PracticeSettings} from './Practice.tsx'
import {ProfilePage,Wordbook} from './Profile.tsx'
import {api,fetchState,instant,open,remember,writer,download,type Session} from './storage.ts'
import '@fontsource/ubuntu-mono/latin-400.css'
import '@fontsource/ubuntu-mono/latin-400-italic.css'
import '@fontsource/open-sans/latin-400.css'
import '@fontsource/crimson-pro/latin-400.css'
import './style.css'

const nav={Practice:'practice',Profile:'profile','Typing Test':'test',Vocabulary:'vocabulary'}
type Page=keyof typeof nav
type Modal='settings'|'result'|'quiz'|null

function Dialog({children,close}:{children:ReactNode;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 // Focus the dialog itself, not its Close button, so a stray Enter or Space can't dismiss it.
 useLayoutEffect(()=>{const d=ref.current!;d.showModal();d.focus();return ()=>d.close()},[])
 return <dialog ref={ref} tabIndex={-1} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}><button className="close" title="Close" onClick={close}><Icon name="close"/></button><div className="dialog-inner">{children}</div></dialog>
}
type Asked={word:string;grade:(ok:boolean)=>void;next:()=>void}
// Usually the word's meaning is here already: it was fetched when the lesson began.
function Quiz(props:Asked){
 const item=vocabulary.find(v=>v.word===props.word)!,[state,set]=useState(item.meaning?'ready':'loading')
 useEffect(()=>{if(state==='loading')fill([item]).then(()=>set('ready'),()=>set('failed'))},[state,item])
 if(state==='ready')return <Question {...props} item={item}/>
 return <><div className="dialog-head"><p className="soft">What does this word mean?</p><Rarity tier={item.rarity} archaic={item.archaic}/><h2 className="quiz-word">{item.word}</h2></div><div className="dialog-body"><p className="soft">{state==='failed'?'Its meaning could not be loaded.':'Loading…'}</p></div><div className="actions">{state==='failed'&&<button onClick={()=>set('loading')}>Retry</button>}<button onClick={props.next}>Skip</button></div></>
}
function Question({word,item,grade,next}:Asked&{item:Word}){
 const [options]=useState(()=>choices(item))
 const [answer,choose]=useState<number|null>(null)
 // answer: the option picked, or -1 for "Don't know", which counts as a miss and shows the meaning.
 const right=answer!==null&&answer>=0&&options[answer].right
 function select(i:number){if(answer!==null)return;choose(i);grade(i>=0&&options[i].right)}
 useEffect(()=>{const handle=(e:KeyboardEvent)=>{if(e.metaKey||e.altKey||e.ctrlKey||e.repeat)return;if(/^[0-4]$/.test(e.key)){e.preventDefault();select(+e.key-1)}if(e.key==='Enter'){e.preventDefault();if(answer!==null)next()}};window.addEventListener('keydown',handle);return ()=>window.removeEventListener('keydown',handle)})
 return <><div className="dialog-head"><p className="soft">What does this word mean?</p><Rarity tier={item.rarity} archaic={item.archaic}/><h2 className="quiz-word">{word}</h2></div><div className="dialog-body"><div className="grid gap-2">{options.map((v,i)=><button className={`option ${answer===null?'':v.right?'right':answer===i?'incorrect':''}`} key={v.meaning} disabled={answer!==null} onClick={()=>select(i)}><code>{i+1}</code>{v.meaning}</button>)}
 <button className={`option unsure ${answer===-1?'incorrect':''}`} disabled={answer!==null} onClick={()=>select(-1)}><code>0</code>Don't know</button></div>
 {answer!==null&&<><p className="soft example">{item.example}</p><More word={word}/></>}</div>
 {/* The bottom band is the verdict: green when right, red when wrong, and its button becomes Continue. */}
 <div className={`actions ${answer===null?'':right?'hit':'slip'}`} role="status">{answer!==null&&<span className="verdict">{right?'Correct':answer===-1?'Now you know':'Not quite'}</span>}
 <button className={answer!==null?'primary':''} onClick={next}>{answer===null?'Skip':'Continue'}</button></div></>
}
function App({session}:{session:Session}){
 const [p,setP]=useState(session.profile),[page,setPage]=useState<Page>('Practice'),[l,setLesson]=useState(session.first),[r,setRun]=useState(emptyRun),[modal,setModal]=useState<Modal>(null),[quiz,setQuiz]=useState<string[]>([])
 const [full,setFull]=useState(false),[time,tick]=useState(0),[notice,say]=useState(''),[error,setError]=useState('')
 const [expired,setExpired]=useState(false)
 const [storage]=useState(()=>writer(session,message=>{setError(message);if(!message)setExpired(false);else if(message.includes('session ended'))setExpired(true)}))
 const test=page==='Typing Test',typing=test||page==='Practice',s=p.settings,limit=s.duration*1000,remaining=Math.max(0,limit-time)
 const [today,setToday]=useState(()=>day(s.zone)),ms=p.days[today]??0
 const running=useRef(r),profile=useRef(p),blocked=useRef(false),turn=useRef(0)
 const currentDay=useRef({zone:s.zone,format:new Intl.DateTimeFormat('sv-SE',{timeZone:s.zone,year:'numeric',month:'2-digit',day:'2-digit'})})
 function save(data:Profile,now=true){profile.current=data;setP(data);storage.queue(data,now)}
 function updateRun(run:typeof r){running.current=run;setRun(run)}
 function reset(skip:boolean,pr=profile.current,isTest=test){
  // A lesson that waits for a word's example (Sentences mode) must not land on top of a later reset.
  const mine=++turn.current,show=(made?:Lesson)=>{if(mine!==turn.current)return;if(made)setLesson(made);updateRun(emptyRun());tick(0);blocked.current=false}
  const made=skip?prepare(pr,isTest):undefined
  if(made instanceof Promise){blocked.current=true;void made.then(show)}else show(made)
 }
 function changePage(next:Page){if(next===page)return;setPage(next);if(next==='Practice'||next==='Typing Test')reset(true,profile.current,next==='Typing Test');else reset(false);window.scrollTo(0,0)}
 function apply(settings:Options,n=p.unlocked){const data={...profile.current,settings,unlocked:n};save(data);setToday(day(settings.zone));currentDay.current={zone:settings.zone,format:new Intl.DateTimeFormat('sv-SE',{timeZone:settings.zone,year:'numeric',month:'2-digit',day:'2-digit'})};reset(true,data);setModal(null)}
 function review(list:string[]){setQuiz(list);setModal('quiz')}
 function close(){setModal(null);if(modal==='result'||(modal==='quiz'&&typing))reset(true);else if(typing)updateRun({...running.current,last:null})}
 function done(){
  if(blocked.current)return;blocked.current=true
  const pr=profile.current,data=finish(pr,running.current,l,test);save(data)
  if(data.unlocked>pr.unlocked)say(`You unlocked ${order[data.unlocked-1].toUpperCase()}.`)
  if(test)setModal('result');else if(l.quiz.length)review(l.quiz);else reset(true,data)
 }
 function toggleFull(){
  if(full){setFull(false);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});return}
  setFull(true);document.documentElement.requestFullscreen?.().catch(()=>{})
 }
  useEffect(()=>{const sync=()=>setFull(!!document.fullscreenElement);document.addEventListener('fullscreenchange',sync);return()=>document.removeEventListener('fullscreenchange',sync)},[])
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>say(''),5500);return()=>clearTimeout(t)},[notice])
 useEffect(()=>{
  const pause=()=>{if(running.current.last!==null)updateRun({...running.current,last:null});void storage.flush().catch(()=>{})}
  const blur=()=>{if(document.hidden)pause()}
  const leave=(e:BeforeUnloadEvent)=>{if(storage.dirty()){void storage.flush().catch(()=>{});e.preventDefault();e.returnValue=true}}
  const resume=()=>{if(storage.dirty())void storage.flush().catch(()=>{})}
  // A clicked toolbar or sidebar button gives focus straight back, so no outline lingers while typing.
  const release=(e:MouseEvent)=>{if((e.target as Element).closest('nav button, .tools button, .logout'))(document.activeElement as HTMLElement|null)?.blur()}
  document.addEventListener('click',release)
  window.addEventListener('focus',resume);window.addEventListener('blur',pause);window.addEventListener('beforeunload',leave);document.addEventListener('visibilitychange',blur)
  const t=setInterval(()=>setToday(currentDay.current.format.format()),15000)
  return()=>{clearInterval(t);document.removeEventListener('click',release);window.removeEventListener('focus',resume);window.removeEventListener('blur',pause);window.removeEventListener('beforeunload',leave);document.removeEventListener('visibilitychange',blur)}
 },[storage])
 useEffect(()=>{
  if(!test||r.start===null||modal==='result')return
  const start=r.start
  const t=setInterval(()=>{const elapsed=performance.now()-start;tick(elapsed);if(elapsed>=limit)done()},90)
  return()=>clearInterval(t)
 },[test,r.start,limit,modal,l])
 useLayoutEffect(()=>{
  function handle(e:KeyboardEvent){
   if(modal){if(modal==='result'&&e.key==='Enter'){e.preventDefault();close()}return}
   if(e.key==='Escape'&&full){toggleFull();return}
   if(!typing||blocked.current||e.metaKey||e.isComposing)return
   // Option as well as keybr's Ctrl: macOS takes Ctrl + arrows to switch Spaces.
   if(e.ctrlKey||e.altKey){if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();reset(e.key==='ArrowRight')}return}
   if(e.key.length!==1&&e.key!=='Backspace')return
   if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
   e.preventDefault();if(e.repeat&&e.key!=='Backspace')return
   // A button clicked earlier shouldn't keep focus (and its outline) once typing starts.
   if(document.activeElement instanceof HTMLButtonElement)document.activeElement.blur()
   const prev=running.current,now=performance.now()
   if(prev.start===null&&e.key==='Backspace')return
   if(test&&prev.start!==null&&now-prev.start>=limit){done();return}
   const next=strike(prev,l.text,e.key,s.strict&&!test,now,test);updateRun(next)
   if(test)tick(now-next.start!)
   const delta=next.active-prev.active
   if(delta>0){
    const pr=profile.current,d=currentDay.current.format.format(),before=pr.days[d]??0,value=before+delta,hit=before<goal&&value>=goal
    if(d!==today)setToday(d)
    save({...pr,days:{...pr.days,[d]:value}},hit)
    if(hit)say('Daily goal reached! 10 minutes of active typing.')
   }
   if(next.typed.length>=l.text.length)done()
  }
  window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle)
 })
 const latest=p.history.at(-1)
 return <main className={`layout ${full?'full':''}`}>
 <div className="workspace">
 {typing?<Practice {...{p,l,r,ms,test,remaining,full,reset}} settings={()=>setModal('settings')} sentences={()=>apply(s.mode==='Passages'?{...s,mode:s.back??'Guided'}:{...s,mode:'Passages',back:s.mode})} fullScreen={toggleFull} duration={duration=>apply({...s,duration})}/>:page==='Profile'?<ProfilePage logout={async()=>{try{await storage.flush();await api('logout','POST');remember(null);if(session.local)sessionStorage.setItem('logged-out','1');location.reload()}catch(e){setError((e as Error).message)}}} {...{p,ms}}/>:<Wordbook {...{p,review}}/>}
 </div>
 {!full&&<aside>
 <nav>{(Object.keys(nav) as Page[]).map(name=><button key={name} onClick={()=>changePage(name)} aria-current={page===name?'page':undefined}><Icon name={nav[name]}/>{name}</button>)}</nav>
</aside>}
 {full&&!typing&&<button title="Exit full screen" className="round fixed top-6 right-6" onClick={toggleFull}><Icon name="shrink"/></button>}
 {notice&&<div role="status" className="notice">{notice}</div>}
 {error&&<div role="alert" className="error">Changes not saved. {error}{expired&&<button onClick={()=>window.open('/api/auth/google?return=close','_blank')}>Sign in</button>}<button onClick={()=>void storage.flush().catch(()=>{})}>Retry</button><button onClick={()=>download(p)}>Export</button></div>}
 {modal&&<Dialog close={close}>
 {modal==='settings'?<PracticeSettings profile={p} onApply={apply} close={close}/>:modal==='quiz'?<Quiz key={quiz[0]} word={quiz[0]} grade={ok=>save({...p,reviews:{...p.reviews,[quiz[0]]:nextReview(p.reviews[quiz[0]],ok)}})} next={()=>quiz.length>1?setQuiz(quiz.slice(1)):close()}/>:latest&&<><div className="dialog-head"><h2>Typing Test</h2></div><div className="dialog-body"><p className="text-2xl"><code>{latest.wpm.toFixed(1)} wpm</code> at <code>{latest.accuracy.toFixed(2)}%</code></p><p>{latest.correct} correct characters, {latest.errors} mistakes in {clock(latest.ms)}.</p></div><div className="actions"><button onClick={()=>{close();changePage('Profile')}}>View profile</button><button className="primary" onClick={close}>Try again</button></div></>}
 </Dialog>}
 </main>
}
// Asked as the page's script starts, before anything is drawn: what the server holds, and the vocabulary.
const server=fetchState(),words=loadVocabulary(),early=instant(server)
function Root(){
 // Shown at once from this browser's copy when there is one; the server's answer then confirms it,
 // replaces it (another device saved since) or signs out.
 const [session,set]=useState<Session|null|undefined>(early??undefined),[error,report]=useState('')
 useEffect(()=>{
  let live=true
  server.then(async saved=>{
   if(!saved){remember(null);if(live)set(null);return}
   if(early&&saved.version===early.version)return
   await words
   const session=await open(saved)
   if(live)set(session)
  }).catch(e=>{if(live&&!early)report(e.message)})
  return ()=>{live=false}
 },[])
 if(import.meta.env.DEV&&location.hash==='#signin')return <SignIn/>
 if(session&&!(session.local&&sessionStorage.getItem('logged-out')))return <App key={session.stamp} session={session}/>
 if(session===undefined)return <div className="center">{error?<><p>{error}</p><button onClick={()=>location.reload()}>Retry</button></>:'Loading…'}</div>
 return <SignIn/>
}
createRoot(document.getElementById('root')!).render(<Root/>)
