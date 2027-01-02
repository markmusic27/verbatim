// Builds public/context/ from data/context/entries.jsonl: one small file per first two letters, like
// the vocabulary's own (public/vocab). {word: {t: text, s: [source name, address], i: [[picture, what
// it shows, its page], ...]}}. A later line for the same word replaces an earlier one.
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'

const limit = {text: 420, images: 2} // the page shows a word's first two pictures
const known = new Set(JSON.parse(readFileSync('public/vocab-index.json', 'utf8')).map(row => row[0]))
const shards = new Map()
let kept = 0
for (const line of readFileSync('data/context/entries.jsonl', 'utf8').split('\n').filter(Boolean)) {
  const {word, text, source, images = []} = JSON.parse(line)
  const problem = !known.has(word) ? 'not in the vocabulary' : !text || text.length > limit.text ? 'text missing or over ' + limit.text
    : images.some(image => !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(image.src)) ? 'a picture from a host the page may not load' : ''
  if (problem) { console.warn(`left out ${word}: ${problem}`); continue }
  const key = word.slice(0, 2).toLowerCase()
  if (!shards.has(key)) shards.set(key, {})
  if (!(word in shards.get(key))) kept++
  shards.get(key)[word] = {t: text, ...(source && {s: source}), i: images.slice(0, limit.images).map(image => [image.src, image.alt, image.page])}
}
rmSync('public/context', {recursive: true, force: true})
mkdirSync('public/context', {recursive: true})
for (const [key, words] of shards) writeFileSync(`public/context/${key}.json`, JSON.stringify(words))
console.log(kept, 'words in', shards.size, 'files')
