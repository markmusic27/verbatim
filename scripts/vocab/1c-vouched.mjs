// Step 1c: the eloquent words. A word qualifies on who vouches for it, never on anyone's say-so here:
//   editors  the curated GRE and SAT lists, A.Word.A.Day, and the words New York Times readers looked up most
//   writers  how many of the authors in 1b-library.mjs use it
// Only the words are taken from the lists, never their definitions. Writes vouched.jsonl:
//   {word, editors, writers, known, quotes: [{text, by, title}]}
// quotes: the writers' own sentences, which become the setting the example sentence stays in.
import {readFileSync, readdirSync} from 'node:fs'
import {library, shelf} from './1b-library.mjs'
import {clean, oneWord, path, prevalence, writeRows} from './lib.mjs'

const study = prevalence()
// Lists and books hold inflected forms; the study lists dictionary forms, so each is taken back to one of those.
export function lemma(token) {
  const w = token.toLowerCase(), tries = [w]
  for (const [end, ...subs] of [['ies', 'y'], ['ied', 'y'], ['es', '', 'e'], ['s', ''], ['ed', '', 'e'], ['ing', '', 'e']])
    if (w.endsWith(end)) for (const sub of subs) { const base = w.slice(0, -end.length) + sub; tries.push(base); if (/([b-df-hj-np-tv-z])\1$/.test(base)) tries.push(base.slice(0, -1)) }
  return tries.find(t => study.has(t))
}

// ---- Editors ----
const editors = new Map(), say = (word, editor) => {
  const w = word.replace(/^\uFEFF/, '').trim().toLowerCase(), base = study.has(w) ? w : lemma(w) ?? w
  if (oneWord(base)) editors.set(base, (editors.get(base) ?? new Set()).add(editor))
}
const exam = path('raw', 'exam')
const curated = [['001', 'GregMat'], ['002', 'PrepScholar'], ['003', 'Magoosh'], ['004', 'Magoosh'], ['005_Mag', 'Magoosh'], ['005_Pow', 'PowerScore'],
  ['006', "Barron's 333"], ['007', 'Greenlight'], ['008', 'Magoosh'], ['012', 'Vocabulary.com'], ['013', 'Manhattan Prep']]
for (const file of readdirSync(exam)) {
  const [, editor] = curated.find(([start]) => file.startsWith('gre-' + start)) ?? []
  if (editor) for (const line of readFileSync(path('raw', 'exam', file), 'utf8').split(/\r?\n/)) say(line.split(',')[0], editor)
}
for (const {word} of JSON.parse(readFileSync(path('raw', 'exam', 'sat-majortests.json'), 'utf8')).results) say(word, 'MajorTests SAT')
const awad = readFileSync(path('raw', 'eloquent', 'awad.html'), 'utf8')
for (const [, word] of awad.matchAll(/<tr>\s*<td[^>]*>\s*(?:<a[^>]*>)?([^<]+?)(?:<\/a>)?\s*<\/td>/gi)) say(word, 'A.Word.A.Day')
for (const year of ['nyt2010.txt'])
  for (const word of readFileSync(path('raw', 'eloquent', year), 'utf8').split('\n').filter(Boolean)) say(word, 'New York Times')

// ---- Writers ----
const writers = new Map(), sentences = new Intl.Segmenter('en', {granularity: 'sentence'})
for (const [writer, ids] of Object.entries(library)) for (const id of ids) {
  const raw = readFileSync(shelf(writer, id), 'utf8'), title = raw.match(/^Title: (.+)$/m)?.[1].trim().split(/[;:]/)[0]
  const text = raw.replace(/^[^]*?\*\*\* ?START OF[^\n]*\n/, '').replace(/\*\*\* ?END OF[^]*$/, '').replace(/_/g, '').replace(/\s+/g, ' ')
  for (const {segment} of sentences.segment(text)) {
    const tokens = segment.match(/[A-Za-z]+/g) ?? [], seen = new Set()
    tokens.forEach((token, i) => {
      // A capital in mid-sentence is a name.
      if (token.length < 4 || (i && /^[A-Z]/.test(token))) return
      const word = lemma(token)
      if (!word || seen.has(word) || !oneWord(word)) return
      seen.add(word)
      const entry = writers.get(word) ?? {by: new Set(), quotes: []}
      entry.by.add(writer)
      const quote = segment.trim()
      if (quote.length >= 50 && quote.length <= 260 && !/[^\x20-\x7e‘’“”—–]/.test(quote) && entry.quotes.filter(q => q.by === writer).length < 4) entry.quotes.push({text: clean(quote), by: writer, title, form: token})
      writers.set(word, entry)
    })
  }
}
// About 130 characters says enough without being cut. Verse and the 18th century come last: their senses drift most.
const distance = q => Math.abs(q.text.length - 130) + ({'John Milton': 200, 'C. S. Lewis': 80, 'Samuel Johnson': 60}[q.by] ?? 0)
const all = [...new Set([...editors.keys(), ...writers.keys()])].map(word => {
  const prose = writers.get(word), quotes = (prose?.quotes ?? []).sort((a, b) => distance(a) - distance(b))
  return {word, editors: [...editors.get(word) ?? []], writers: [...prose?.by ?? []], known: study.get(word), quotes: quotes.slice(0, 3)}
})
writeRows('vouched.jsonl', all)
console.log(`${editors.size} words from editors, ${writers.size} from writers, ${all.length} in all`)
