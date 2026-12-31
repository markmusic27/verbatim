import names from './icons.json' with {type:'json'}

// One crayon doodle from the sprite that scripts/icons.mjs draws, tinted with the text color.
export function Icon({name}:{name:string}){
 const i=names.indexOf(name)
 return <span className="icon" aria-hidden="true" style={{maskSize:`${names.length*100}% 100%`,maskPosition:`${i/(names.length-1)*100}% 0`}}/>
}
// A number in crayon numerals. Digits are narrower than their square cells, so each shows the middle of its cell.
export function Digits({n}:{n:number}){
 return <span className="digits" aria-label={String(n)}>{[...String(n)].map((c,i)=><span key={i} className="digit" aria-hidden="true" style={{maskSize:`${names.length}em 1em`,maskPosition:`${-(names.indexOf('d'+c)+.2)}em 0`}}/>)}</span>
}
// A word's rarity, named and coloured: grey, red, purple, and moving gold for the rarest. Archaic words say so beside it.
export function Rarity({tier,archaic}:{tier:number;archaic?:boolean}){
 return <span className="tags"><span className={`rarity r${tier}`}>{['Schooler','Rare','Deep cut','One in a krillion'][tier]}</span>{archaic&&<span className="rarity archaic">Archaic</span>}</span>
}
