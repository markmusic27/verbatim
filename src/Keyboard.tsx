import {memo,useEffect,useRef} from 'react'

// Geometry, label positions and finger zones follow keybr's US keyboard exactly.
type Key={label:string;shift?:string;code:string;w:number;zone:string;x:number;y:number}
type Spec=[label:string,width:number,zone:number,shift:string|undefined,code:string]
const zones=['pinky','ring','middle','left-index','right-index','thumb']
const named:Record<string,string>={'`':'Backquote','-':'Minus','=':'Equal','[':'BracketLeft',']':'BracketRight','\\':'Backslash',';':'Semicolon',"'":'Quote',',':'Comma','.':'Period','/':'Slash'}
const plain=(label:string,w:number,code=label):Spec=>[label,w,0,undefined,code]
const chars=(base:string,groups:string,shift=''):Spec[]=>[...base].map((c,i)=>[c,1,Number(groups[i]),shift[i]?.trim()||undefined,named[c]??(/\d/.test(c)?'Digit'+c:'Key'+c)])
const rows:Spec[][]=[
 [...chars('`1234567890-=','0012334421000','~!@#$%^&*()_+'),plain('Backspace',2)],
 [plain('Tab',1.5),...chars('QWERTYUIOP[]','012334421000','          {}'),['\\',1.5,0,'|','Backslash']],
 [plain('Caps Lock',1.75,'CapsLock'),...chars("ASDFGHJKL;'",'01233442100','         :"'),plain('Enter',2.25)],
 [plain('Shift',2.25,'ShiftLeft'),...chars('ZXCVBNM,./','0123344210','       <>?'),plain('Shift',2.75,'ShiftRight')],
 [plain('Ctrl',1.5,'ControlLeft'),plain('Alt',1.5,'AltLeft'),[' ',9,5,undefined,'Space'],plain('Alt',1.5,'AltRight'),plain('Ctrl',1.5,'ControlRight')],
]
const keys:Key[]=rows.flatMap((row,r)=>{let x=0;return row.map(([label,w,zone,shift,code])=>{const key={label,shift,code,w:w*40-2,zone:zones[zone],x:x*40,y:r*40};x+=w;return key})})
export const Keyboard=memo(function Keyboard({next,colorsOn,guide,step,miss}:{next:string;colorsOn:boolean;guide:boolean;step:number;miss:boolean}){
 const board=useRef<SVGSVGElement>(null)
 // Keys darken while held, as on keybr. Done on the elements directly, so typing never re-renders the board.
 useEffect(()=>{
  const find=(e:KeyboardEvent)=>board.current?.querySelector(`[data-code="${e.code}"]`)
  const clear=(codes='')=>board.current?.querySelectorAll('.down'+codes).forEach(key=>key.classList.remove('down'))
  // A key-up can go to another app (a screenshot shortcut, say), so modifiers are also released whenever
  // a later event shows they are no longer held.
  const settle=(e:KeyboardEvent)=>{
   if(!e.shiftKey)clear('[data-code^=Shift]');if(!e.ctrlKey)clear('[data-code^=Control]');if(!e.altKey)clear('[data-code^=Alt]')
  }
  const down=(e:KeyboardEvent)=>{settle(e);if(!e.metaKey)find(e)?.classList.add('down')}
  const up=(e:KeyboardEvent)=>{settle(e);find(e)?.classList.remove('down')}
  window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',()=>clear())
  return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);}
 },[])
 const index=next?keys.findIndex(k=>k.label===next.toUpperCase()||k.shift===next):-1
 const target=keys[index],shifted=!!target&&(target.shift===next||/[A-Z]/.test(next))
 const shiftKey=shifted?keys.find(k=>k.label==='Shift'&&(k.x<300)!==(target.x<300)):undefined
 // Keyed by position in the text, so each new character starts the hint's delay again.
 const ring=(k:Key,r:number,name:string)=><circle key={name+step} className={`pointer ${miss?'now':''}`} r={r} cx={k.x+k.w/2} cy={k.y+19}/>
 return <svg ref={board} className="keyboard" viewBox="0 0 628 228" aria-label={`US keyboard, next key: ${next===' '?'space':next}`} role="img">
 <rect className="frame" width="628" height="228"/>
 <g transform="translate(15 15)">
 {keys.map((k,i)=><g key={i} className="key" data-code={k.code} transform={`translate(${k.x} ${k.y})`}>
 <rect width={k.w} height="38" fill={colorsOn?`var(--${k.zone}-zone)`:'var(--bg)'}/>
 {k.label.length>1?<text x="10" y="20" fontSize="10">{k.label}</text>
 :k.shift?<><text x="10" y="27" fontSize="11" textAnchor="middle">{k.label}</text><text x="10" y="12" fontSize="11" textAnchor="middle">{k.shift}</text></>
 :<text x="10" y="12" fontSize="14" textAnchor="middle">{k.label}</text>}
 {(k.label==='F'||k.label==='J')&&<circle cx="19" cy="33" r="3"/>}
 </g>)}
 {guide&&target&&ring(target,29,'key')}{guide&&shiftKey&&ring(shiftKey,25,'shift')}
 </g></svg>
})
