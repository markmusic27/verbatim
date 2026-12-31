// Step 2a: boils kaikki.org's English Wiktionary (3.4 GB of JSON lines, streamed from its .gz) down to
// one small line per one-word entry, so the other steps can load it: wiktionary.jsonl
//   {w word, p part of speech, s senses: [{g gloss, t tags, q example}], l 1 when a sense left out here is in use, to the entry a mere spelling variant points at}
// Download first, into data/vocab/raw/wiktionary/english.jsonl.gz:
//   https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz
import {createReadStream, createWriteStream, renameSync} from 'node:fs'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createGunzip} from 'node:zlib'
import {cap, caps, clean, path} from './lib.mjs'

const parts = {noun: 'n', adj: 'a', verb: 'v', name: 'p'}
// Senses that only point at another entry define nothing.
const pointer = new Set(['form-of', 'alt-of', 'misspelling', 'abbreviation', 'initialism', 'acronym', 'clipping'])
const noted = new Set(['archaic', 'obsolete', 'dated', 'historical', 'rare', 'literary', 'poetic', 'slang', 'vulgar', 'offensive', 'derogatory'])
const input = createReadStream(path('raw', 'wiktionary', 'english.jsonl.gz'), {highWaterMark: 1 << 20})
const out = createWriteStream(path('wiktionary.jsonl.part'))
let read = 0, kept = 0
for await (const line of createInterface({input: input.pipe(createGunzip({chunkSize: 1 << 20})), crlfDelay: Infinity})) {
  read++
  // Cheap checks on the raw line first; parsing every entry would take several times longer.
  const kind = parts[line.slice(9, line.indexOf('"', 9))]
  if (!kind || !/"word": "[A-Za-z]{4,16}", "lang": "English"/.test(line)) continue
  const entry = JSON.parse(line)
  const senses = entry.senses.filter(s => s.glosses?.length && !s.tags?.some(t => pointer.has(t))).slice(0, 8).map(s => {
    // Nested senses list their parents first; the last gloss is the one that says something.
    const g = cap(clean(s.glosses.at(-1)), caps.gloss)
    const quotes = (s.examples ?? []).filter(e => e.text?.length > 30 && e.bold_text_offsets?.length)
      .sort((a, b) => /ſ/.test(a.text) - /ſ/.test(b.text) || (b.type === 'quotation') - (a.type === 'quotation') || Math.abs(a.text.length - 120) - Math.abs(b.text.length - 120))
    // A long quotation is cut around the word, not before it.
    let q
    if (quotes[0]) {
      const {text, bold_text_offsets: [[from, to]]} = quotes[0], start = to > caps.quotation - 10 ? text.indexOf(' ', Math.max(0, from - 70)) + 1 : 0
      q = cap(clean(text.slice(start)), caps.quotation)
    }
    const t = s.tags?.filter(tag => noted.has(tag))
    return {g, ...(t?.length && {t}), ...(q && {q})}
  }).filter(s => s.g.length > 3)
  if (!senses.length) {
    // "Succor" has no meaning of its own here, only "American spelling of succour": note where to look.
    const other = entry.senses.find(s => s.alt_of && !s.tags?.some(t => ['abbreviation', 'initialism', 'acronym', 'misspelling', 'obsolete', 'archaic'].includes(t)))?.alt_of[0].word
    if (other && /^[A-Za-z]{4,17}$/.test(other)) out.write(JSON.stringify({w: entry.word, p: kind, s: [], to: other}) + '\n')
    continue
  }
  // Ketchup's main sense only says "short for tomato ketchup". It defines nothing, but it does show that
  // the word is alive, whatever the tags on its other senses.
  const alive = entry.senses.some(s => s.tags?.some(t => pointer.has(t)) && !s.tags.some(t => ['archaic', 'obsolete', 'dated', 'misspelling'].includes(t)))
  kept++
  if (!out.write(JSON.stringify({w: entry.word, p: kind, s: senses, ...(alive && {l: 1})}) + '\n')) await once(out, 'drain')
}
await new Promise(done => out.end(done))
renameSync(path('wiktionary.jsonl.part'), path('wiktionary.jsonl'))
console.log(`${read} entries read, ${kept} kept`)
