// Writes each word's note and chooses its pictures, with Claude Haiku 5.5 through Message Batches.
// It reads what the gather steps left in data/context/raw/ and appends finished entries to
// data/context/entries.jsonl, which build.mjs turns into public/context/.
//   node scripts/context/2-write.mjs count        how many words are waiting, and what one request weighs
//   node scripts/context/2-write.mjs pilot 60     a random 60 of them
//   node scripts/context/2-write.mjs all          everything still waiting
//   node scripts/context/2-write.mjs collect ID   read a batch that was sent but never read
// Needs ANTHROPIC_API_KEY. A batch's id is written down before waiting, and what it really cost after.
// A word that fails (its request errored, or its answer broke a rule) is tried again alone, and a third
// time without pictures; after that it is left without context.
import {appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {randomInt} from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'

const model = 'claude-haiku-5-5'
const price = {input: .05, output: .25} // dollars per million tokens through batches (half the list price)
const dir = 'data/context', at = name => `${dir}/${name}`
const rows = name => existsSync(name) ? readFileSync(name, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
const add = (name, list) => list.length && appendFileSync(at(name), list.map(item => JSON.stringify(item)).join('\n') + '\n')
const limit = {note: 320, caption: 70, pictures: 2, extract: 900, quote: 300, perRequest: 8}

// Everything known about each word: the quiz's own meaning, the article or the dictionary material, and
// the candidate pictures (an article's own when it has one, otherwise what the picture search found).
const index = JSON.parse(readFileSync('public/vocab-index.json', 'utf8'))
const origin = new Map(rows('data/vocab/context.jsonl').map(row => [row.word, row]))
const articles = new Map(rows(at('raw/articles.jsonl')).map(row => [row.word, row]))
const dictionary = new Map(rows(at('raw/words.jsonl')).map(row => [row.word, row]))
const meanings = new Map()
function meaning(word) {
  const key = word.slice(0, 2).toLowerCase()
  if (!meanings.has(key)) meanings.set(key, existsSync(`public/vocab/${key}.json`) ? JSON.parse(readFileSync(`public/vocab/${key}.json`, 'utf8')) : {})
  return meanings.get(key)[word]?.[0] ?? ''
}
function material([word, kind]) {
  const from = origin.get(word) ?? {}, article = articles.get(word), entry = dictionary.get(word)
  const found = article && !article.missing ? article : null
  const pictures = (found?.images?.length ? found.images : entry?.commons ?? []).slice(0, 6)
  return {word, kind, meaning: meaning(word), vital: from.source === 'vital', article: found, entry, quote: from.by ? {text: (from.intro ?? '').slice(0, limit.quote), by: from.by, book: from.book} : null, pictures}
}
// A word is ready once the step that gathers for it has looked: the article step for article words and
// other nouns, the dictionary step for every ordinary word.
const gathered = ([word, kind]) => {
  const vital = origin.get(word)?.source === 'vital'
  return (vital || kind !== 'n' || articles.has(word)) && (vital ? articles.has(word) : dictionary.has(word))
}

const system = `A learner has just been quizzed on each of these vocabulary words. For every word you get its kind (a adjective, n noun, v verb, p name), the meaning the quiz gave, what we gathered about it, and numbered candidate pictures. Return one entry per word, in order.
w: the word.
t: a note of two or three sentences, at most 300 characters, that adds to the quiz's meaning instead of restating it: where the word comes from, why the thing matters, or one concrete fact worth remembering. Use only what the material says; invent nothing. Plain American English, no quotation marks around the word, and do not open by defining it again. If the material gives nothing worth adding, return an empty string.
a: true when an encyclopedia article is given, is about the same thing as the quiz's meaning, and your note rests on it. false when there is none, when it is about something else that shares the name (a film, a band, a person, a different sense), or when your note rests on the dictionary material.
p: the numbers of the two best pictures, best first; one or none when fewer are good. A good picture shows the thing itself, clearly: a photograph or painting of it, a portrait of the person, a map that places the region. Leave out flags, coats of arms, logos, charts, diagrams, signatures, scanned text, and pictures of something merely related. The two should differ in what they show rather than be two versions of one view. Each is cropped to a wide rectangle around its middle, so prefer a subject near the center. An abstract word (a feeling, a quality, an action) with no picture that truly shows it gets none. When a is false and the pictures came with the article, choose none. Pictures marked "from a name search" were found by searching on the word alone, so many show something that only shares the name (a plant variety, a ship, a brand, a place, an artwork's title): choose one only if it plainly shows the quiz's meaning.
c: for each chosen picture, what it shows, at most eight words, no period.`
const text = {type: 'string'}
const schema = {type: 'object', additionalProperties: false, required: ['r'], properties: {r: {type: 'array', items: {
  type: 'object', additionalProperties: false, required: ['w', 't', 'a', 'p', 'c'],
  properties: {w: text, t: text, a: {type: 'boolean'}, p: {type: 'array', items: {type: 'integer'}}, c: {type: 'array', items: text}},
}}}}

// One word's section: its text, then each picture with its number just before it.
function section(item, withPictures) {
  const lines = [`## ${item.word} (${item.kind})`, `Quiz meaning: ${item.meaning}`]
  if (item.article) lines.push(`Article "${item.article.title}"${item.article.description ? ` (${item.article.description})` : ''}: ${item.article.extract.slice(0, limit.extract)}`)
  if (item.entry?.etymology) lines.push(`Etymology (dictionary markup): ${item.entry.etymology}`)
  if (item.entry?.usage) lines.push(`Usage notes: ${item.entry.usage}`)
  if (item.quote?.text) lines.push(`Quoted in ${item.quote.book ? `"${item.quote.book}" by ` : ''}${item.quote.by}: ${item.quote.text}`)
  const blocks = [{type: 'text', text: lines.join('\n')}]
  const searched = !item.article?.images?.length
  if (withPictures) item.pictures.forEach((picture, i) => {
    blocks.push({type: 'text', text: `${item.word}, picture ${i + 1}${searched ? ' (from a name search)' : ''}${picture.caption ? `: ${picture.caption.slice(0, 160)}` : ''}`}, {type: 'image', source: {type: 'url', url: picture.src}})
  })
  else if (item.pictures.length) blocks.push({type: 'text', text: 'No pictures this time: return p and c empty.'})
  return blocks
}
const request = (items, withPictures = true) => ({
  model, system, max_tokens: 700 * items.length + 1500,
  messages: [{role: 'user', content: items.flatMap(item => section(item, withPictures))}],
  output_config: {effort: 'medium', format: {type: 'json_schema', schema}},
})

// What an answer must satisfy; the reason comes back when it doesn't.
const british = JSON.parse(readFileSync('node_modules/american-british-english-translator/data/british_spellings.json', 'utf8'))
const shared = new Set('dialogue buses gauge archaeology aesthetic sheikh analyses cancellation gases disc discs axe'.split(' '))
const american = note => note.replace(/[A-Za-z]+/g, word => {
  const to = !shared.has(word.toLowerCase()) && british[word.toLowerCase()]
  return !to ? word : word[0] === word[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to
})
function finish(item, answer, withPictures) {
  if (!answer || answer.w !== item.word) return {fault: 'no answer for this word'}
  const note = american(answer.t.replace(/\s+/g, ' ').trim())
  if (note.length > limit.note) return {fault: `note of ${note.length} characters`}
  const picks = withPictures ? answer.p.slice(0, limit.pictures) : []
  if (picks.some(n => !Number.isInteger(n) || n < 1 || n > item.pictures.length) || new Set(picks).size !== picks.length) return {fault: 'a picture number that was not offered'}
  const uses = answer.a && !!item.article
  // An article judged to be about something else takes its pictures with it.
  const images = (item.article?.images?.length && !uses ? [] : picks).map((n, i) => {
    const picture = item.pictures[n - 1], shows = (answer.c[i] ?? picture.caption ?? item.word).replace(/\.$/, '').slice(0, limit.caption)
    return {src: picture.src, alt: shows || item.word, page: 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(picture.file.replaceAll(' ', '_')).replace(/%3A/g, ':')}
  })
  if (!note && !images.length) return {nothing: true}
  if (!note) return {fault: 'pictures without a note'}
  const source = uses ? ['Wikipedia', item.article.url] : item.entry?.etymology ? ['Wiktionary', 'https://en.wiktionary.org/wiki/' + encodeURIComponent(item.word)] : undefined
  return {entry: {word: item.word, text: note, ...(source && {source}), images}}
}

const client = new Anthropic({maxRetries: 8}) // a dropped connection must not lose a paid batch
const tries = () => { const seen = {}; for (const {word} of rows(at('faults.jsonl'))) seen[word] = (seen[word] ?? 0) + 1; return seen }
function waiting() {
  const done = new Set([...rows(at('written.jsonl')), ...rows(at('nothing.jsonl'))].map(row => row.word)), failed = tries()
  return index.filter(row => gathered(row) && !done.has(row[0]) && (failed[row[0]] ?? 0) < 3).map(row => ({...material(row), tries: failed[row[0]] ?? 0}))
}
// Fresh words go several to a request; a word that failed before goes alone, and the third time without pictures.
function plan(items) {
  const fresh = items.filter(item => !item.tries), groups = []
  for (let i = 0; i < fresh.length; i += limit.perRequest) groups.push({items: fresh.slice(i, i + limit.perRequest), pictures: true})
  for (const item of items.filter(item => item.tries)) groups.push({items: [item], pictures: item.tries < 2})
  return groups
}
async function send(groups) {
  const {id} = await client.messages.batches.create({requests: groups.map((group, i) => ({custom_id: `g${i}`, params: request(group.items, group.pictures)}))})
  mkdirSync(at('batches'), {recursive: true})
  writeFileSync(at(`batches/${id}.json`), JSON.stringify({id, at: new Date().toISOString(), groups: groups.map(group => ({words: group.items.map(item => item.word), pictures: group.pictures}))}))
  console.log(`batch ${id}: ${groups.length} requests, ${groups.reduce((n, group) => n + group.items.length, 0)} words`)
  return id
}
async function collect(id) {
  const sent = JSON.parse(readFileSync(at(`batches/${id}.json`), 'utf8')), byWord = new Map(index.map(row => [row[0], row]))
  for (;;) {
    const {processing_status: status, request_counts: counts} = await client.messages.batches.retrieve(id)
    if (status === 'ended') break
    console.log(`  ${status}: ${counts.succeeded} done, ${counts.processing} to go, ${counts.errored} errored`)
    await new Promise(done => setTimeout(done, 20_000))
  }
  const usage = {id, input: 0, output: 0}, written = [], entries = [], nothing = [], faults = []
  // Results come back in any order; custom_id says whose each is.
  for await (const {custom_id, result} of await client.messages.batches.results(id)) {
    const group = sent.groups[Number(custom_id.slice(1))], items = group.words.map(word => material(byWord.get(word)))
    let list = null, why = result.type
    if (result.type === 'succeeded') {
      const {message} = result
      usage.input += message.usage.input_tokens; usage.output += message.usage.output_tokens
      why = message.stop_reason
      if (message.stop_reason === 'end_turn') try { list = JSON.parse(message.content.find(block => block.type === 'text').text).r } catch { why = 'unreadable answer' }
    } else if (result.type === 'errored') why = result.error?.error?.message ?? 'errored'
    for (const item of items) {
      const outcome = list ? finish(item, list.find(answer => answer.w === item.word), group.pictures) : {fault: String(why).slice(0, 160)}
      if (outcome.entry) { entries.push(outcome.entry); written.push({word: item.word, batch: id}) }
      else if (outcome.nothing) nothing.push({word: item.word, batch: id})
      else faults.push({word: item.word, batch: id, fault: outcome.fault})
    }
  }
  if (rows(at('usage.jsonl')).some(row => row.id === id)) return console.log('this batch was already read')
  add('entries.jsonl', entries); add('written.jsonl', written); add('nothing.jsonl', nothing); add('faults.jsonl', faults)
  const dollars = (usage.input * price.input + usage.output * price.output) / 1e6
  add('usage.jsonl', [{...usage, words: written.length + nothing.length + faults.length, dollars}])
  console.log(`${written.length} written, ${nothing.length} with nothing to add, ${faults.length} to retry; ${usage.input} tokens in, ${usage.output} out, $${dollars.toFixed(3)}`)
  const reasons = {}
  for (const {fault} of faults) reasons[fault.slice(0, 70)] = (reasons[fault.slice(0, 70)] ?? 0) + 1
  for (const [reason, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`  ${n} × ${reason}`)
}

const [mode, argument] = process.argv.slice(2)
const ready = waiting()
if (mode === 'count') {
  const pictured = ready.filter(item => item.pictures.length).length
  console.log(`${ready.length} words waiting (${pictured} with candidate pictures, ${ready.reduce((n, item) => n + item.pictures.length, 0)} pictures); ${index.filter(row => !gathered(row)).length} not gathered yet`)
  // Pictures sent by address can't be counted ahead of time, so this counts the text alone.
  const some = ready.slice(0, limit.perRequest)
  if (some.length) console.log(`text of one request of ${some.length}: ${(await client.messages.countTokens({...request(some, false), max_tokens: undefined})).input_tokens} tokens`)
} else if (mode === 'pilot') {
  const left = ready.filter(item => !item.tries), some = []
  while (some.length < Number(argument ?? 60) && left.length) some.push(left.splice(randomInt(left.length), 1)[0])
  await collect(await send(plan(some)))
} else if (mode === 'all') {
  if (!ready.length) console.log('nothing is waiting')
  else await collect(await send(plan(ready)))
} else if (mode === 'collect') await collect(argument)
else console.log('Usage: node scripts/context/2-write.mjs count | pilot N | all | collect BATCH_ID')
