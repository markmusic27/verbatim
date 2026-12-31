// Step 2b: the sourced context for each candidate, trimmed. No model.
// Reads candidates.jsonl and wiktionary.jsonl; asks Wikipedia for each article's short description and
// opening. Writes context.jsonl, one row per word that has something to say about it, and prints the drops:
//   {word, kind, source, topic, level, archaic, about, setting, intro}
// The first run over 4,000 words takes about 20 minutes, because of Wikipedia's rate limit.
//   intro: the article's whole opening, or the whole quotation. Never sent to the model; step 4 holds its example against it.
//   by, book: for a word from the books, whose sentence it is
//   about: what it means (the description, or Wiktionary glosses); setting: the summary's first sentence, or a quotation
import {appendFileSync, existsSync} from 'node:fs'
import {cap, caps, clean, count, firstSentence, get, lines, path, pool, readRows, writeRows} from './lib.mjs'

const everything = readRows('candidates.jsonl')
let candidates = everything.filter(c => c.source === 'vital')

// ---- Wikipedia, 20 articles a request, each answer kept so a rerun asks only for what is new. ----
const store = path('raw', 'wikipedia.jsonl'), pages = new Map()
if (existsSync(store)) for await (const line of lines(store)) { const page = JSON.parse(line); pages.set(page.asked, page) }
// --fetched: work with the articles already here and ask for none.
if (process.argv.includes('--fetched')) candidates = candidates.filter(c => pages.has(c.title))
const missing = candidates.filter(c => !pages.has(c.title)).map(c => c.title), groups = []
while (missing.length) groups.push(missing.splice(0, 20))
// Clients that give no contact address get ten requests a minute.
await pool(groups, 1, async (titles, i) => {
  if (i) await new Promise(done => setTimeout(done, 6_100))
  const query = new URLSearchParams({action: 'query', format: 'json', formatversion: 2, redirects: 1, maxlag: 5,
    prop: 'extracts|description|pageprops', exintro: 1, explaintext: 1, exlimit: 20, ppprop: 'disambiguation', titles: titles.join('|')})
  const {query: found} = await (await get('https://en.wikipedia.org/w/api.php?' + query)).json()
  if (!found) throw new Error('Wikipedia gave no answer; run this step again to continue')
  const moved = new Map((found.redirects ?? []).map(r => [r.from, r.to])), byTitle = new Map(found.pages.map(p => [p.title, p]))
  const rows = titles.map(asked => {
    const page = byTitle.get(moved.get(asked) ?? asked) ?? {}
    return {asked, title: page.title, description: page.description, extract: page.extract?.slice(0, 3000), disambiguation: page.pageprops?.disambiguation !== undefined}
  })
  appendFileSync(store, rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  for (const row of rows) pages.set(row.asked, row)
})

// ---- Wiktionary: only the entries these words need. ----
const wanted = new Set(everything.flatMap(c => [c.title, c.title.toLowerCase()])), dictionary = new Map()
const variants = new Map()
async function look(set) {
  for await (const line of lines(path('wiktionary.jsonl'))) {
    const w = line.slice(6, line.indexOf('"', 6))
    if (!set.has(w)) continue
    const entry = JSON.parse(line)
    if (entry.to) variants.set(w, entry.to); else dictionary.set(w, [...(dictionary.get(w) ?? []), entry])
  }
}
await look(wanted)
// Second pass for the spellings that only point elsewhere (succor to succour), and for adjectives that
// Wiktionary writes with a capital (Kafkaesque).
const capital = w => w[0].toUpperCase() + w.slice(1)
const pointed = everything.filter(c => c.source !== 'vital' && !dictionary.has(c.title)).flatMap(c => [variants.get(c.title), capital(c.title)]).filter(w => w && !dictionary.has(w))
if (pointed.length) await look(new Set(pointed))
const past = ['archaic', 'obsolete', 'dated']

// Article titles always start with a capital, so the article's own prose says whether the word is a
// name: how it is written in mid-sentence. Failing that, whether Wiktionary has it in lower case.
function isName(title, extract) {
  const lower = title.toLowerCase(), small = extract.match(new RegExp(`\\b${lower}(?:s|es)?\\b`, 'g'))?.length ?? 0
  const large = extract.match(new RegExp(`[a-z,;] ${title}\\b`, 'g'))?.length ?? 0
  const common = dictionary.has(lower), name = dictionary.get(title)?.some(e => e.p === 'p')
  // "University" is mostly met inside the names of universities; one plain use settles a word the dictionary knows as plain.
  if (small && (small >= large * .75 || (common && !name))) return false
  if (small !== large) return large > small
  // Neither knows it: mostly families of living things (Equidae), which keep their capital.
  return common && name ? undefined : !common
}

const kept = [], drops = []
for (const {title, source, topic, level} of candidates) {
  const drop = why => drops.push({title, why}), page = pages.get(title)
  if (!page?.title || page.disambiguation) { drop('no article, or a disambiguation page'); continue }
  const summary = cap(clean(firstSentence(clean(page.extract ?? ''))), caps.summary), description = cap(clean(page.description ?? ''), caps.description)
  if (summary.length < 25) { drop('no usable summary'); continue }
  const name = isName(title, page.extract) ?? ['People', 'Geography'].includes(topic)
  // Titles capitalize iPhone as IPhone; the prose has it right.
  const word = !name ? title.toLowerCase() : /^.[A-Z]/.test(title) ? page.extract.match(new RegExp(`\\b${title}\\b`, 'i'))?.[0] ?? title : title
  // For an article the sense is the article's own, so its description stands in for the glosses, which
  // may lead with another sense (a mole is first an animal). Glosses are the fallback.
  const entries = (dictionary.get(word) ?? []).filter(e => name ? e.p === 'p' : e.p === 'n'), senses = entries.flatMap(e => e.s)
  const living = senses.filter(s => !s.t?.some(t => past.includes(t)))
  const about = description || (living.length ? living : senses).slice(0, 2).map(s => s.g).join('; ')
  kept.push({word, kind: name ? 'p' : 'n', source, topic, level, archaic: senses.length > 0 && !living.length && !entries.some(e => e.l), about, setting: summary, intro: clean(page.extract)})
}

// ---- Words from the lists and the books: Wiktionary says what they mean, a writer's sentence shows them at work. ----
for (const {title, source, topic, quote, by, book, form} of everything.filter(c => c.source !== 'vital')) {
  const common = w => (dictionary.get(w) ?? []).filter(e => e.p !== 'p')
  const word = !common(title).length && common(capital(title)).length ? capital(title) : title
  const entries = [word, variants.get(title)].map(w => w ? common(w) : []).find(list => list.length) ?? [], usable = e => e.s.filter(s => !s.t?.some(t => past.includes(t)) || s.t.includes('literary'))
  if (!entries.length) { drops.push({title, why: 'no Wiktionary entry'}); continue }
  // The part of speech with the most living senses, unless the writer's form can only be a verb's.
  const kinds = Map.groupBy(entries, e => e.p), weight = k => kinds.get(k).flatMap(usable).length + (k === entries[0].p ? .5 : 0)
  const kind = /(?:ed|ing)$/.test(form ?? '') && !/(?:ed|ing)$/.test(word) && kinds.has('v') ? 'v' : [...kinds.keys()].sort((a, b) => weight(b) - weight(a))[0]
  const senses = kinds.get(kind).flatMap(e => e.s), living = kinds.get(kind).flatMap(usable), best = (living.length ? living : senses).slice(0, 3)
  const shown = quote ?? best.find(s => s.q)?.q
  // A quotation is cut around the word, never before it.
  const at = shown?.toLowerCase().indexOf((form ?? word).toLowerCase()) ?? -1
  const setting = !shown ? '' : cap(at > caps.quotation - 20 ? shown.slice(shown.indexOf(' ', at - 80) + 1) : shown, caps.quotation)
  kept.push({word, kind, source, topic, archaic: !living.length && !kinds.get(kind).some(e => e.l), about: best.map(s => cap(s.g, caps.gloss)).join('; '), setting, intro: shown ?? '', ...(quote && {by, book})})
}
writeRows('context.jsonl', kept)
writeRows('context-dropped.jsonl', drops)
console.log(`${kept.length} words with context`, count(kept, r => r.kind), `${kept.filter(r => r.archaic).length} archaic:`, kept.filter(r => r.archaic).map(r => r.word).join(' '))
console.log(`${drops.length} dropped`, count(drops, r => r.why), drops.slice(0, 30).map(d => d.title).join(' '))
const size = rows => (rows.reduce((n, r) => n + r.about.length + r.setting.length, 0) / rows.length).toFixed(0)
console.log(`${size(kept)} characters of context a word`)
