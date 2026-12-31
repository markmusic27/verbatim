// Step 2c: leaves out what everyone already knows (beef, bedroom, iPhone, Mexico), before a token is spent
// on writing entries for it. Reads context.jsonl; writes known.jsonl, the words that stay, each with
// `known` (the share of people who know it), and trivial.jsonl, the ones left out.
//
// Ordinary words: the share of 220,000 people who recognized the word, from Brysbaert et al. (2019), "Word
// prevalence norms for 62,000 English lemmas". The cutoff comes from words the owner has judged: of the 133 found
// too easy, 123 sit above 95%; of the 340 kept, 337 sit below it.
// Names, and words the study lacks: Claude Haiku 5.5 estimates the share of American adults who could say
// what it is. Estimates are kept in estimates.jsonl, so a rerun asks only about new words.
// Data, saved as word<tab>share in prevalence.tsv: supplementary file 2 of doi.org/10.3758/s13428-018-1077-9
import {append, batch, collect, load, model, unread} from './haiku.mjs'
import {count, prevalence, readRows, writeRows} from './lib.mjs'

const cutoff = {study: .95, estimate: .5}
const study = prevalence()
const system = 'For each line (name or word, tab, what it is), estimate the percentage of American adults who could say in a few words what it is. Return w, the word, and k, a whole number from 0 to 100.'
const item = {type: 'object', properties: {w: {type: 'string'}, k: {type: 'integer'}}, required: ['w', 'k'], additionalProperties: false}
const schema = {type: 'object', properties: {r: {type: 'array', items: item}}, required: ['r'], additionalProperties: false}
const request = rows => ({
  model, system, messages: [{role: 'user', content: rows.map(r => `${r.word}\t${r.about}`).join('\n')}], max_tokens: 30 * rows.length + 200,
  thinking: {type: 'disabled'}, output_config: {effort: 'low', format: {type: 'json_schema', schema}},
})

const rows = readRows('context.jsonl')
const estimates = new Map(load('estimates.jsonl').map(e => [e.word, e.share]))
function keep(answers) {
  const found = answers.flatMap(({rows, list = []}) => rows.flatMap(({word}) => {
    const said = list.find(e => e.w.toLowerCase() === word.toLowerCase())
    return said ? [{word, share: said.k / 100}] : []
  }))
  append('estimates.jsonl', found)
  for (const {word, share} of found) estimates.set(word, share)
}
for (const {id, groups} of unread('known')) keep((await collect('known', id, groups.map(g => g.map(word => ({word}))))).answers)
const asked = rows.filter(r => (r.kind === 'p' || !study.has(r.word)) && !estimates.has(r.word))
if (asked.length) {
  const groups = Array.from({length: Math.ceil(asked.length / 50)}, (_, i) => asked.slice(i * 50, i * 50 + 50))
  keep((await batch('known', groups, request)).answers)
}
const judged = rows.map(r => {
  const surveyed = r.kind !== 'p' && study.has(r.word), known = surveyed ? study.get(r.word) : estimates.get(r.word)
  return {...r, known, trivial: known >= (surveyed ? cutoff.study : cutoff.estimate), how: surveyed ? 'study' : 'estimate'}
})
const missing = judged.filter(r => r.known === undefined)
if (missing.length) console.log(`${missing.length} without an estimate; run again to ask once more`)
// ---- Latin names of plant and animal groups (Equidae, Theaceae): out, unless English has taken them in. ----
// Good ones, which stay: names at least 40% of people recognized in the study (Eucalyptus, Archaeopteryx),
// and the genera of dinosaurs and early humans (Allosaurus, Australopithecus).
const ranks = 'genus|genera|subgenus|family|subfamily|superfamily|order|suborder|superorder|infraorder|class|subclass|infraclass|phylum|subphylum|superphylum|division|clade|tribe|taxon|grade|parvorder|supergroup|grouping|group'
const group = r => r.topic === 'Biology and health sciences' && (new RegExp(`^[^.]{0,40}\\b(?:${ranks})\\b`, 'i').test(r.about)
  || new RegExp(`^(?:the |an? )?${r.word}(?:s|es)?\\b[^.]{0,140}?\\b(?:is|are|was|were|comprises?|constitutes?|contains?)\\b[^.]{0,70}\\b(?:${ranks})\\b`, 'i').test(r.setting))
// The same kind of name, written in lower case by Wikipedia or Wiktionary, so the rule can't tell it from hoopoe or tardigrade.
const disguised = new Set('eudicots magnoliids haptophyte stramenopile alveolate podocarpus hedera lilium mollusca mentha pandanus juncus solidago bryozoa agnatha orthoptera cnidaria galliformes diospyros colchicum foraminifera hexapoda gnathostomata icterid heliconia'.split(' '))
const latin = r => disguised.has(r.word.toLowerCase()) || (r.kind === 'p' && group(r) && !(study.get(r.word.toLowerCase()) >= .4)
  && !/\bgenus\b[^.]*\b(?:dinosaur|homin|synapsid)/i.test(`${r.about} ${r.setting}`))
const names = judged.filter(r => !r.trivial && latin(r))
writeRows('latin.jsonl', names)
console.log(`${names.length} Latin group names out:`, names.map(r => r.word).join(' '))
writeRows('trivial.jsonl', judged.filter(r => r.trivial))
writeRows('known.jsonl', judged.filter(r => !r.trivial && r.known !== undefined && !latin(r)).map(({trivial, how, ...r}) => r))
console.log(`${rows.length} words`, count(judged, r => `${r.trivial ? 'trivial' : 'stays'}, by ${r.how}`))
