// Step 5: rarity, then the files the app loads. No model. Reads checked.jsonl.
//   node scripts/vocab/5-build.mjs [folder]   folder defaults to public, which the build copies into dist
// Writes vocab-index.json, [word, kind, rarity, 1 if archaic] for every word, and vocab/ab.json, the
// entries by first two letters: {word: [meaning, example, wrong, wrong, wrong]}.
import {mkdirSync, rmSync, statSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {count, prevalence, readRows, root, writeWhole} from './lib.mjs'
import {rarity, tiers} from './frequency.mjs'

const out = resolve(process.argv[2] ?? join(root, 'public')), shards = join(out, 'vocab')
const rows = readRows('checked.jsonl').sort((a, b) => a.word < b.word ? -1 : 1)
rmSync(shards, {recursive: true, force: true})
mkdirSync(shards, {recursive: true})
const study = prevalence(), index = rows.map(r => [r.word, r.kind, rarity(r, study), ...(r.archaic ? [1] : [])])
const files = Map.groupBy(rows, r => r.word.slice(0, 2).toLowerCase())
for (const [key, list] of files) writeWhole(join(shards, `${key}.json`), JSON.stringify(Object.fromEntries(list.map(r => [r.word, [r.meaning, r.example, ...r.wrong]]))))
// Last, so the index never names a word whose file isn't there yet.
writeWhole(join(out, 'vocab-index.json'), JSON.stringify(index))
console.log(`${rows.length} words in ${files.size} files; index ${(statSync(join(out, 'vocab-index.json')).size / 1024).toFixed(0)} KB`, count(index, r => tiers[r[2]]))
