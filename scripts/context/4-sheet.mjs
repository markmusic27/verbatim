// A page to look over finished entries before they ship: each word as the quiz shows it, with its two
// pictures cropped the same way, its note and its source.
//   node scripts/context/4-sheet.mjs [how many, default 60] [output.html]   (a random sample of entries.jsonl)
import {readFileSync, writeFileSync} from 'node:fs'
import {randomInt} from 'node:crypto'

const latest = new Map()
for (const line of readFileSync('data/context/entries.jsonl', 'utf8').split('\n').filter(Boolean)) { const entry = JSON.parse(line); latest.set(entry.word, entry) }
const left = [...latest.values()], some = []
while (some.length < Number(process.argv[2] ?? 60) && left.length) some.push(left.splice(randomInt(left.length), 1)[0])
const safe = text => String(text).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c])
const card = entry => `<article><h2>${safe(entry.word)}</h2><div class="shots">${entry.images.map(image => `<figure><img src="${safe(image.src)}" alt=""><figcaption>${safe(image.alt)}</figcaption></figure>`).join('')}</div><p>${safe(entry.text)}</p><small>${entry.source ? safe(entry.source[0]) : 'no source'} · ${entry.text.length} characters</small></article>`
const out = process.argv[3] ?? 'data/context/sheet.html'
writeFileSync(out, `<!doctype html><meta charset="utf-8"><title>Context sheet</title><style>
body{font:15px/1.5 ui-monospace,Menlo,monospace;margin:2em;color:#282640}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(26em,1fr));gap:1.6em}
article{border:1px solid #e9e1e1;padding:1em}h2{font:400 1.7em Georgia,serif;margin:0 0 .4em}.shots{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:.5em}
figure{margin:0}img{display:block;width:100%;height:12em;object-fit:cover;border:1px solid #e9e1e1}figcaption,small{font-size:.8em;color:#7a7786}p{margin:.7em 0 .3em}</style><main>${some.map(card).join('')}</main>`)
console.log(`${some.length} of ${latest.size} entries in ${out}`)
