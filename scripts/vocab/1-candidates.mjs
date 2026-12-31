// Step 1: the words, straight from their sources. No model, and nothing chosen by hand.
//   node scripts/vocab/1-candidates.mjs            Vital articles, levels 1 to 4
//   node scripts/vocab/1-candidates.mjs --level 5  the 40,000 level 5 articles too
// The eloquent words that steps 1b to 1d picked join them when picked.jsonl is there.
// Writes candidates.jsonl: {title, source, topic, level}, and for the eloquent words {quote, by, book} too
import {existsSync, mkdirSync} from 'node:fs'
import {cached, count, get, oneWord, path, pool, readRows, writeRows} from './lib.mjs'

const deepest = Number(process.argv[process.argv.indexOf('--level') + 1]) || 4
mkdirSync(path('raw', 'vital'), {recursive: true})
const files = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'others'], vital = []
await pool(files, 3, async name => {
  const url = `https://en.wikipedia.org/wiki/Wikipedia:Vital_articles/data/${name}.json?action=raw`
  const list = JSON.parse(await cached(path('raw', 'vital', `${name}.json`), async () => (await get(url)).text()))
  for (const [title, {level, topic}] of Object.entries(list)) if (level <= deepest) vital.push({title, source: 'vital', topic, level})
})

const why = ({title}) => oneWord(title) ? 'kept' : / \(/.test(title) ? 'has a disambiguator, as in Force (physics)' : / /.test(title) ? 'several words'
  : /^[\p{L}]+$/u.test(title) && !/^[A-Za-z]+$/.test(title) ? 'accented letters' : /^[A-Za-z]+$/.test(title) ? 'under 4 or over 16 letters' : 'hyphen, digit or other mark'
// The first source in the plan's order keeps a word that several have.
const seen = new Set()
const kept = vital.sort((a, b) => a.level - b.level || (a.title < b.title ? -1 : 1))
  .filter(row => oneWord(row.title) && !seen.has(row.title.toLowerCase()) && seen.add(row.title.toLowerCase()))
// An article title keeps a word both have, unless the title is only a name for something else.
const eloquent = existsSync(path('picked.jsonl')) ? readRows('picked.jsonl') : []
for (const {word, editors, quotes: [quote]} of eloquent) if (!seen.has(word)) {
  seen.add(word)
  const list = editors.find(e => e !== 'A.Word.A.Day' && e !== 'New York Times')
  kept.push({title: word, source: list ? 'exam' : editors.length ? 'editor' : 'writer', topic: list ? 'GRE and SAT' : editors.length ? 'Word lovers' : 'Literature',
    ...(quote && {quote: quote.text, by: quote.by, book: quote.title, form: quote.form})})
}
writeRows('candidates.jsonl', kept)
console.log(`${vital.length} Vital articles, levels 1 to ${deepest}`, count(vital, why))
console.log(`${kept.length} candidates`, count(kept, r => r.topic), count(kept, r => 'level ' + r.level))
