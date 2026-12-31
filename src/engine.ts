import words from './words.json' with {type:'json'}
import {passages} from './content.ts'
import {fill,vocabulary,type Word} from './book.ts'

export const order='eniarltosudycghpmkbwfzvxqj'
export const goal=600000
// 'Passages' is the sentences mode: whole sentences with capitals and punctuation, and no numbers.
export type Mode='Guided'|'All keys'|'Passages'
export type Settings={mode:Mode; target:number; length:number; capitals:boolean; punctuation:boolean; numbers:boolean; keyboard:boolean; colors:boolean; circle:boolean; strict:boolean; quiz:number; size:number; duration:number; back?:Mode; zone:string; pace?:60}
export type KeyStat={n:number; bad:number; samples:number; ms:number; last:number; best:number; recent:number; accuracy:number}
// at: when the word last came up in a lesson or was answered.
export type Review={seen:number;right:number;attempts:number;due:number;level:number;at?:number}
export type Result={at:number;mode:Mode|'Test';ms:number;active:number;correct:number;errors:number;wpm:number;accuracy:number;score:number;focus:string;speed:number}
export type Profile={settings:Settings;unlocked:number;keys:Record<string,KeyStat>;days:Record<string,number>;reviews:Record<string,Review>;history:Result[];trails?:Record<string,number[]>;recent:string[];streak:number;bestStreak:number}
export function initial():Profile{return {settings:{mode:'Guided',target:60,pace:60,length:140,capitals:false,punctuation:false,numbers:false,keyboard:true,colors:true,circle:true,strict:true,quiz:1,size:2,duration:30,zone:Intl.DateTimeFormat().resolvedOptions().timeZone},unlocked:6,keys:{},days:{},reviews:{},history:[],recent:[],streak:0,bestStreak:0}}
// The target speed was 45 wpm by default before it became 60. A profile still on 45 moves up once; the
// mark (pace) then lets anyone who picks 45 keep it.
export function paced(p:Profile):Profile{
 if(p.settings.pace)return p
 return {...p,settings:{...p.settings,target:p.settings.target===45?60:p.settings.target,pace:60}}
}
export function day(zone:string,at=Date.now()){return new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:zone}).format(at)}
// Days in a row with the goal reached. Today counts once it is done; until then yesterday's run still stands.
// Today counts once it is done; until then the run so far still stands. One missed day is forgiven by
// a freeze: the streak holds (the missed day adds nothing), and the freeze comes back after seven more
// goal days. A second miss before then ends the streak. frozen: the streak is being held right now.
export function streakState(days:Record<string,number>,today:string){
 const next=(d:string)=>{const t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+1);return t.toISOString().slice(0,10)}
 const met=(d:string)=>(days[d]??0)>=goal,first=Object.keys(days).filter(met).sort()[0]
 let n=0,freeze=true,since=0,frozen=false
 if(first)for(let d=first;d<=today;d=next(d)){
  if(met(d)){n++;frozen=false;if(!freeze&&++since>=7)freeze=true}
  else if(d===today)break
  else if(n>0&&freeze){freeze=false;since=0;frozen=true}
  else{n=0;frozen=false}
 }
 return {n,freeze,frozen}
}
export const dayStreak=(days:Record<string,number>,today:string)=>streakState(days,today).n
export const clock=(ms:number)=>`${Math.floor(ms/60000)}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}`
export const speed=(ms:number,n:number)=>ms>0?n*12000/ms:0
export const pct=(n:number,bad:number)=>n?(n-bad)*100/n:0
// Every dice roll here (which word, which rarity, the shuffle) uses the system's cryptographic random
// source, not the predictable Math.random generator.
export const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/2**32
// How much of the vocabulary is learned: words answered right, out of all the words lessons teach.
export function filled(reviews:Record<string,Review>,pool:{word:string;basic:boolean}[]){
 const taught=pool.filter(v=>!v.basic),done=taught.filter(v=>learned(reviews[v.word])).length
 return {done,total:taught.length,percent:taught.length?done/taught.length*100:0}
}
export const pick=<T,>(items:T[]):T=>items[Math.floor(random()*items.length)]
export function shuffled<T>(items:T[]){const arr=items.slice();for(let i=arr.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[arr[j],arr[i]]=[arr[i],arr[j]]}return arr}
// A letter is solid once it holds the target speed at 95% recent accuracy over at least ten timed hits.
export const solid=(k:KeyStat|undefined,target:number)=>!!k&&k.samples>=10&&k.recent>=target&&k.accuracy>=.95
// Guided practice works on the weakest unlocked letter that is not solid, as keybr does. So when an
// earlier letter slips below the target, practice goes back down to it, and no new letter unlocks until
// every unlocked letter is solid again. A letter that was established and has slipped comes before one
// that is still being learned; ties go to the newest letter.
export function focusKey(p:Profile){
 const strength=(c:string)=>{const k=p.keys[c];return k?k.recent*k.accuracy*Math.min(1,k.samples/5):0}
 const weakest=(letters:string[])=>letters.slice().sort((a,b)=>strength(a)-strength(b)||order.indexOf(b)-order.indexOf(a))[0]
 if(p.settings.mode!=='Guided')return weakest([...order])
 const open=[...order.slice(0,p.unlocked)],shaky=open.filter(c=>!solid(p.keys[c],p.settings.target))
 const slipped=shaky.filter(c=>(p.keys[c]?.samples??0)>=10)
 return slipped.length?weakest(slipped):shaky.length?weakest(shaky):p.unlocked<26?order[p.unlocked-1]:weakest(open)
}
// A word answered correctly is learned: lessons never ask it again. A miss brings it back ten minutes
// later, and keeps bringing it back until it is answered right. (level: 1 learned, 0 still to learn.)
export const learned=(review?:Review)=>!!review&&review.level>0
export function nextReview(old:Review,correct:boolean,at=Date.now()):Review{
 return {...old,attempts:old.attempts+1,right:old.right+Number(correct),level:Number(correct),due:at+(correct?0:600000),at}
}
// When a word last came up. Records from before this was kept are dated from their schedule: a miss
// was due ten minutes later, and under the first, spaced scheme a right answer was due days later.
export function seenAt(review:Review,now=Date.now()){
 if(review.at)return review.at
 if(!review.due)return 0
 const spaced=[1/144,1,3,7,14,30,60][review.level]??1
 return review.level===1&&review.due<=now?review.due:review.due-spaced*86400000
}
// keys name what the text used (bare words, or '#n' for passage n), so later lessons can avoid repeats.
export type Lesson={text:string;focus:string;quiz:string[];keys:string[]}
// Every lesson carries a vocabulary word. How rare it is: schooler 55%, rare 32.5%, deep cut 11.25%, one in
// a krillion 1.25% (the old 22 : 13 : 4.5 : 0.5, now that no lesson goes without).
export const odds=[.55,.325,.1125,.0125]
// The rarity a roll of the dice (0 to 1) lands on.
export function tierFor(roll:number){
 let edge=0
 for(let tier=0;tier<odds.length-1;tier++){edge+=odds[tier];if(roll<edge)return tier}
 return odds.length-1
}
// One word of the rolled rarity: half the time a missed word that is due again, otherwise a new one.
// If that rarity has none left, the nearest rarity that has (the commoner one on a tie) stands in.
export function draw<W extends {rarity:number}>(roll:number,due:W[],fresh:W[],again=random()<.5):W|undefined{
 const tier=tierFor(roll)
 const near=[0,1,2,3].sort((a,b)=>Math.abs(a-tier)-Math.abs(b-tier)||a-b)
 for(const t of near){
  const missed=pick(due.filter(w=>w.rarity===t)),unseen=pick(fresh.filter(w=>w.rarity===t))
  if(missed||unseen)return again?missed??unseen:unseen??missed
 }
 return undefined
}
const capitalize=(s:string)=>s[0].toUpperCase()+s.slice(1)
// The words a lesson will carry. Unlocked letters don't matter here: new words are the point, whichever keys they use.
export function drawQuiz(p:Profile){
 const now=Date.now(),due=vocabulary.filter(v=>p.reviews[v.word]?.due<=now&&!learned(p.reviews[v.word]))
 const fresh=vocabulary.filter(v=>!v.basic&&!p.reviews[v.word]),quiz:Word[]=[]
 // The very first word is always one in a krillion (a roll of 1 lands on the last rarity); the odds take over from there.
 const first=!Object.keys(p.reviews).length
 for(let slot=0;slot<p.settings.quiz;slot++){
  const word=draw(first&&!slot?1:random(),due.filter(w=>!quiz.includes(w)),fresh.filter(w=>!quiz.includes(w)))
  if(word)quiz.push(word)
 }
 return quiz
}
// A lesson whose words have (or are fetching) their meanings. Sentences mode types a word's example, so
// there the lesson waits for it, and goes without a word if it can't be had.
export function prepare(p:Profile,test=false):Lesson|Promise<Lesson>{
 const quiz=test?[]:drawQuiz(p),ready=fill(quiz)
 if(p.settings.mode==='Passages'&&quiz.some(v=>!v.example))return ready.then(()=>lesson(p,test,quiz),()=>lesson(p,test,[]))
 ready.catch(()=>{})
 return lesson(p,test,quiz)
}
// The answers a quiz offers: the entry's own wrong meanings, or for a hand-written word, other words' meanings.
export function choices(item:Word){
 const others=item.wrong??shuffled(vocabulary.filter(v=>v!==item&&v.meaning&&!v.wrong&&v.kind===item.kind)).slice(0,3).map(v=>v.meaning!)
 return shuffled([{meaning:item.meaning!,right:true},...others.map(meaning=>({meaning,right:false}))])
}
export function lesson(p:Profile,test=false,quiz:Word[]=test?[]:drawQuiz(p)):Lesson{
 const s=p.settings, focus=test?'':focusKey(p), restricted=!test&&s.mode==='Guided'
 const allowed=new RegExp(`^[${order.slice(0,restricted?p.unlocked:26)}]+$`)
 const recent=new Set(p.recent), isPassage=s.mode==='Passages'
 const target=test?Math.max(1200,s.duration*24):s.length
 if(isPassage){
   // Least recently typed passages first; never-seen ones lead, in random order.
   const pool=shuffled(passages.map((_,i)=>i).filter(i=>!/\d/.test(passages[i]))).sort((a,b)=>p.recent.lastIndexOf('#'+a)-p.recent.lastIndexOf('#'+b))
   const keys=[pool.shift()!]
   let text=passages[keys[0]]
   while(text.length<target-35&&pool.length){keys.push(pool.shift()!);text+=' '+passages[keys.at(-1)!]}
   for(const v of quiz)text+=' '+v.example!.replace(/\s*\d[\d,.]*/g,'')
   return {text,focus,quiz:quiz.map(v=>v.word),keys:keys.map(i=>'#'+i)}
 }
 const used=new Set(quiz.map(v=>v.word))
 const corpus=words.filter(w=>allowed.test(w)&&!used.has(w))
 const available=corpus.filter(w=>!recent.has(w))
 const pool=available.length>=Math.min(60,corpus.length)?available:corpus
 const common=pool.slice(0,Math.min(1500,Math.ceil(pool.length*.55)))
 const specific=restricted?pool.filter(w=>w.includes(focus)):[]
 const result:string[]=[]
 let len=quiz.reduce((n,v)=>n+v.word.length+1,0)
 while(len<target){
   const source=specific.length&&result.length%3===1?specific:random()<.68?common:pool
   let w=pick(source)
   for(let i=0;i<12&&used.has(w);i++)w=pick(pool)
   if(s.numbers&&result.length%10===6)w=String(Math.floor(random()*990)+10)
   used.add(w);result.push(w);len+=w.length+1
 }
 // A vocabulary word can land anywhere in the lesson, first and last included.
 quiz.forEach(v=>result.splice(Math.floor(random()*(result.length+1)),0,v.word))
 const keys=result.filter(w=>/^[a-z]+$/.test(w))
 let start=true
 const text=result.map((w,i)=>{
  if(s.capitals&&(start||i%8===5))w=capitalize(w)
  start=false
  if(s.punctuation){if(i%9===8||i===result.length-1){w+='.';start=true}else if(i%9===2)w+=',';else if(i%9===5)w+=';'}
  return w
 }).join(' ')
 return {text,focus,quiz:quiz.map(v=>v.word),keys}
}
export type Attempts={n:number;bad:number;ms:number;samples:number}
export type Run={typed:string;attempts:number;errors:number;active:number;last:number|null;start:number|null;byKey:Record<string,Attempts>;miss:boolean;ok:boolean;slips:number[];extras:Record<number,string>;chain:number;longest:number}
export const emptyRun=():Run=>({typed:'',attempts:0,errors:0,active:0,last:null,start:null,byKey:{},miss:false,ok:false,slips:[],extras:{},chain:0,longest:0})
// Least-squares slope of a key's recent speeds, in wpm per lesson; null until there is enough to go on.
// A least-squares curve through a key's speeds, as keybr fits one: a line for a few lessons, a parabola
// from five, a cubic from ten. x runs from 0 (first lesson shown) to 1 (latest); slope is per lesson.
export function fit(values:number[]){
 const n=values.length,m=(n>=10?3:n>=5?2:n>=2?1:0)+1,xs=values.map((_,i)=>n>1?i/(n-1):0)
 // Normal equations, solved by Gauss-Jordan elimination with pivoting.
 const A=Array.from({length:m},(_,r)=>Array.from({length:m+1},(_,c)=>xs.reduce((sum,x,i)=>sum+(c<m?x**(r+c):values[i]*x**r),0)))
 for(let i=0;i<m;i++){
  let pivot=i
  for(let r=i+1;r<m;r++)if(Math.abs(A[r][i])>Math.abs(A[pivot][i]))pivot=r
  const row=A[pivot];A[pivot]=A[i];A[i]=row
  for(let r=0;r<m;r++)if(r!==i){const f=A[r][i]/A[i][i];for(let c=i;c<=m;c++)A[r][c]-=f*A[i][c]}
 }
 const k=A.map((row,i)=>row[m]/row[i])
 return {at:(x:number)=>k.reduce((sum,c,i)=>sum+c*x**i,0),slope:(x:number)=>k.reduce((sum,c,i)=>sum+(i?i*c*x**(i-1):0),0)/Math.max(1,n-1)}
}
// Where a key's speed is heading: the fitted curve's slope at the latest lesson, in wpm per lesson;
// null until there are five lessons to go on.
export function trend(all:number[]){
 const values=all.slice(-30)
 return values.length<5?null:fit(values).slope(1)
}
// A letter the test skipped over: Space in mid-word jumps to the next word and leaves these behind.
export const skipped='\0'
// Lessons stop on a wrong key (strict) or let it through. A timed test (loose) works like Monkeytype:
// wrong letters go in and can be fixed with Backspace, Space in mid-word skips to the next word,
// and letters typed past a word's end pile up as extras.
export function strike(r:Run,text:string,key:string,strict:boolean,now:number,loose=false){
 const at=r.typed.length,c=text[at];if(!c)return r
 const delta=r.last===null?0:Math.max(0,now-r.last),elapsed=delta<=5000?delta:0
 const updated={...r,start:r.start??now,last:now,active:r.active+elapsed}
 if(key==='Backspace'){
  if(!loose)return {...updated,typed:r.miss?r.typed:r.typed.slice(0,-1),miss:false,ok:false}
  const extra=r.extras[at]
  if(extra)return {...updated,extras:{...r.extras,[at]:extra.slice(0,-1)},ok:false}
  // Stepping back over a word boundary lands after the last letter actually typed in that word.
  return {...updated,typed:r.typed.slice(0,-1).replace(/\0+$/,''),ok:false}
 }
 if(loose&&key===' '&&c!==' '){
  if(at===0||text[at-1]===' ')return updated
  const end=text.indexOf(' ',at),stop=end<0?text.length:end
  return {...updated,typed:r.typed+skipped.repeat(stop-at)+(end<0?'':' '),attempts:r.attempts+1,errors:r.errors+1,chain:0,ok:false}
 }
 if(loose&&c===' '&&key!==' '){
  const extra=r.extras[at]??''
  return {...updated,extras:extra.length<8?{...r.extras,[at]:extra+key}:r.extras,attempts:r.attempts+1,errors:r.errors+1,chain:0,ok:false}
 }
 const right=key===c, name=c.toLowerCase(), prev=r.byKey[name]??{n:0,bad:0,ms:0,samples:0}
 // Only time a key from a clean previous hit: after a slip or Backspace the gap isn't this key's speed.
 const sample=right&&elapsed>0&&r.ok
 const entry={n:prev.n+1,bad:prev.bad+Number(!right),ms:prev.ms+(sample?elapsed:0),samples:prev.samples+Number(sample)}
 const chain=right?r.chain+1:0
 return {...updated,byKey:{...r.byKey,[name]:entry},chain,longest:Math.max(chain,r.longest),typed:r.typed+(right||!strict?key:''),attempts:r.attempts+1,errors:r.errors+Number(!right),miss:!right&&strict,ok:right,
  // A character that took more than one try stays marked after it is typed correctly, as on keybr.
  slips:right||r.slips.at(-1)===r.typed.length?r.slips:[...r.slips,r.typed.length]}
}
export function metrics(r:Run,text:string,ms=r.active){
 let correct=0;for(let i=0;i<r.typed.length;i++)if(text[i]===r.typed[i])correct++
 const wpm=speed(ms,correct),accuracy=pct(r.attempts,r.errors)
 return {correct,errors:r.errors,wpm,accuracy,score:Math.round(wpm*accuracy/100*Math.sqrt(correct)*3)}
}
export function finish(p:Profile,r:Run,l:Lesson,test:boolean,at=Date.now()):Profile{
 const keys={...p.keys},trails={...p.trails};let unlocked=p.unlocked
 for(const [c,a] of Object.entries(r.byKey)){
  const old=keys[c]??{n:0,bad:0,ms:0,samples:0,best:0,last:0,recent:0,accuracy:0}
  if(a.samples)trails[c]=[...(trails[c]??[]),speed(a.ms,a.samples)].slice(-60)
  const last=a.samples?speed(a.ms,a.samples):old.last,weight=old.samples?Math.min(.7,a.samples/8):1
  keys[c]={n:old.n+a.n,bad:old.bad+a.bad,ms:old.ms+a.ms,samples:old.samples+a.samples,last,best:Math.max(old.best,last),recent:last*weight+old.recent*(1-weight),accuracy:old.accuracy*(1-weight)+(1-a.bad/a.n)*weight}
 }
 const f=keys[l.focus],mode=test?'Test':p.settings.mode,ms=test?p.settings.duration*1000:r.active
 if(mode==='Guided'&&unlocked<26&&r.byKey[l.focus]&&[...order.slice(0,unlocked)].every(c=>solid(keys[c],p.settings.target)))unlocked++
 const result:Result={at,mode,ms,active:r.active,...metrics(r,l.text,ms),focus:l.focus,speed:f?.last??0}
 const reviews={...p.reviews}
 for(const word of l.quiz){const v=reviews[word]??{seen:0,right:0,attempts:0,due:0,level:0};reviews[word]={...v,seen:v.seen+1,at}}
 return {...p,keys,trails,reviews,unlocked,recent:[...p.recent,...l.keys.slice(0,Math.ceil(l.keys.length*r.typed.length/l.text.length))].slice(-150),history:[...p.history,result],streak:r.chain,bestStreak:Math.max(p.bestStreak,r.longest)}
}
