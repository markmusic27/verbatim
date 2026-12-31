// Builds src/words.json: about 9,000 common English words, most frequent first.
// Frequency comes from a Wikipedia-derived list, so it is cleaned of wiki jargon, first names
// and the abbreviations that pass as three-letter words.
import {words} from 'popular-english-words'
import dictionary from 'an-array-of-english-words' with {type:'json'}
import {readFileSync, writeFileSync} from 'node:fs'

const english = new Set(dictionary)
const list = text => text.trim().split(/\s+/)
const skip = new Set(list(`www wikipedia wiki http https html com org isbn ref jpg png xml css url pdf php admin redirect redirects
 stub bot edit edits cite citations user users debate deletion editors template categories article articles deleted subpage
 namespace vandalism encyclopedia link links references metadata userbox notability talkpage align nbsp infobox sysop don tina ani ren`))
// Names that are also everyday words stay; the rest of the system's proper-name list goes.
const everyday = new Set(list(`real the page will part list per those think major case old son art king win space trying mark sir bill
 miles judge van roman lord root vice price grant pilot frank rich guy leads duke drew max gene ray revised hunter grace earl
 victor carter marshall clay shadow plastic wolf robin butler sergeant rob sandy dawn mason spy cliff marsh chip rod dale skip
 kit pat spike herb heather holly penny wade pierce gill woody norm jay ram dean warren`))
const names = new Set(list(readFileSync('/usr/share/dict/propernames', 'utf8').toLowerCase()).filter(name => !everyday.has(name)))
const short = new Set(list(`the and for are but not you all any can had her was one our out day get has him his how man new now old see
 two way who boy did its let put say she too use act add age ago aid aim air arm art ask bad bag bar bed big bit box bus buy
 car cat cut dog dry due ear eat egg end era eye far few fit fly fun gas got gun guy hat hit hot ice ill job key kid law lay
 led leg lie lot low map may men met mix nor odd off oil own pay per pop ran raw red rid row run sad sat sea set sex sit six
 sky son sun tax tea ten tie tip top try van war wet win won yes yet zoo ant arc ash axe bay bee bet bow cap cow cry cup dig
 dot dug ink inn jar jaw jet joy lab lap lip log mad mud net nut oak owl pan pen pet pie pig pin pit pot rat ray rib rod rub
 rug sum tag tan tap tar toe ton toy tub via vow wax web wig yard zip eel elk fan fig fog fox gap gem gum hay hen hip hug
 hut ivy jam jog lid mat mop nap nod oar pad paw pea rag ram rim rot sap saw sew shy sip ski sob spy tug urn vet wit yam
 aunt area earn lane line near nine rain real rare rail lean liar earl inner`).filter(word => word.length === 3))
const base = list(`rain near lean line earn real rail airline nine inner linear ran rare area alien arena learn lane ear era eel air
 nail inn ill iron tree rent tent entire train late letter note tear tone tall raise rise stay sun always idea finish sensory
 memory exact quietly quality quarter request question quick quite require equal queue quiet explain example acquire equipment
 quote square query frequency liquid unique sequence technique equation frequent cycle cycling trail wheel robot motor sensor
 model policy reward compute vector training inference signal motion control feedback sample experiment research system data
 earlier relearn renal linen retain retina trail alter alert later learner terrain trainer entertain internal rational
 national material natural literal tolerant relation lantern eternal interest`)
// American spelling throughout (color, labor, center, organized). The frequency list is drawn from
// Wikipedia, which mixes both, so each British spelling gives way to its American one. A few entries
// of the spelling table are how Americans write the word too, or a different word, and stay.
const british = JSON.parse(readFileSync('node_modules/american-british-english-translator/data/british_spellings.json', 'utf8'))
const shared = new Set(list('dialogue buses gauge archaeology aesthetic sheikh analyses cancellation gases disc discs axe'))
const gone = new Set(list('whilst amongst tonne tonnes'))
const american = word => !shared.has(word) && british[word] || word
const keep = word => /^[a-z]{3,12}$/.test(word) && english.has(word) && !skip.has(word) && !names.has(word) && (word.length > 3 || short.has(word))
const corpus = [...new Set([...base, ...words.getMostPopular(26000).filter(keep)].filter(word => !gone.has(word)).map(american))].slice(0, 9000)
writeFileSync('src/words.json', JSON.stringify(corpus))
const within = letters => corpus.filter(word => new RegExp(`^[${letters}]+$`).test(word)).length
console.log(corpus.length, 'words;', within('eniarl'), 'from six letters;', within('eniarlt'), 'from seven;', corpus.filter(w => w.includes('q')).length, 'with q')
