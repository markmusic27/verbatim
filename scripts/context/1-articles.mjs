// Step 1 of "more context": gathers what Wikipedia has on each word, for a later step that writes the
// note and picks two pictures: data/context/raw/articles.jsonl, one line per word, appended as it goes
//   {word, title, url, description, extract, type: 'standard', images: [{file, src, caption, lead}]}   the article's whole introduction and up to 6 pictures
//   {word, missing: true, type: '404' | 'disambiguation' | 'no-extract'}                               no article of its own under that title
// Covers every word that came from Wikipedia's vital articles, and the ordinary nouns, which may or
// may not have an article under their own name. Safe to stop and rerun: words already in the file are
// skipped, and a word that failed (network, 5xx) gets no line, so the next run tries it again.
//   node scripts/context/1-articles.mjs [--limit N]
import {appendFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const out = join(root, 'data', 'context', 'raw', 'articles.jsonl')
const agent = {'user-agent': 'verbatim-context/0.1 (typing tutor; vocabulary notes)'}
const flag = process.argv.indexOf('--limit'), limit = flag < 0 ? Infinity : Number(process.argv[flag + 1])
if (!(limit >= 0)) throw new Error('--limit takes a number')

// Wikipedia turns away bursts (429), so requests go one at a time, a second apart, and wait as long as told to.
// Its limit depends on how it classes the client (10 a minute for one it cannot identify, 200 for one whose
// User-Agent names a contact), so each 429 also doubles the gap, up to 6.5 s, which stays under 10 a minute.
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
let gap = 1000
// The parsed answer, or null for a 404. Throws once the retries run out.
async function get(url) {
  for (let attempt = 0; ; attempt++) {
    await pause(gap)
    // A network error or a timeout has a message where the status would be, and is retried like a 5xx.
    const res = await fetch(url, {headers: agent, signal: AbortSignal.timeout(30000)}).catch(error => ({status: error.message}))
    if (res.ok) return res.json()
    if (res.status === 404) return null
    if (res.status < 500 && res.status !== 429 || attempt === 4) throw new Error(`${res.status} for ${url}`)
    if (res.status === 429) gap = Math.min(gap * 2, 6500)
    const wait = Number(res.headers?.get('retry-after')) * 1000 || 5000 * (attempt + 1)
    console.error(`${res.status}, waiting ${wait / 1000}s, then ${gap / 1000}s between requests`)
    await pause(wait)
  }
}

// Introductions come twenty to a request from the Action API (the most it gives at once), which halves
// the request count. Answers word -> page, found by following the title the way the API did: "culture"
// is normalized to "Culture", and a redirect leads on to the article.
async function pages(words) {
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, redirects: 1, prop: 'extracts|description|pageprops|info',
    inprop: 'url', ppprop: 'disambiguation', exintro: 1, explaintext: 1, exlimit: 20, titles: words.join('|'),
  })
  const byTitle = new Map(), normalized = new Map(), redirects = new Map()
  // A property the answer had no room for comes in a continuation, as a second partial copy of the page.
  for (let more = {}; more; ) {
    const data = await get('https://en.wikipedia.org/w/api.php?' + new URLSearchParams([...query, ...Object.entries(more)]))
    if (!data?.query) throw new Error(data?.error?.info ?? 'no answer')
    for (const {from, to} of data.query.normalized ?? []) normalized.set(from, to)
    for (const {from, to} of data.query.redirects ?? []) redirects.set(from, to)
    for (const page of data.query.pages ?? []) byTitle.set(page.title, {...byTitle.get(page.title), ...page})
    more = data.continue
  }
  return new Map(words.map(word => {
    let title = normalized.get(word) ?? word
    for (let hops = 0; redirects.has(title) && hops < 5; hops++) title = redirects.get(title)
    return [word, byTitle.get(title)]
  }))
}

const plain = url => (url.startsWith('//') ? 'https:' + url : url).split('?')[0]
// The article's photographs in article order, lead picture first. Diagrams (.svg) and animations (.gif) are left out.
async function images(title) {
  const media = await get('https://en.wikipedia.org/api/rest_v1/page/media-list/' + encodeURIComponent(title.replaceAll(' ', '_')))
  const shots = (media?.items ?? []).filter(item => item.type === 'image' && item.showInGallery && item.srcset?.length && !/\.(svg|gif)$/i.test(item.title))
  return [...shots.filter(item => item.leadImage), ...shots.filter(item => !item.leadImage)].slice(0, 6).map(item => ({
    file: item.title, src: plain(item.srcset[0].src),
    caption: (item.caption?.text ?? '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim(), lead: !!item.leadImage,
  }))
}

async function article(word, page) {
  if (!page) throw new Error('not in the answer')
  // The same types the REST summary gives: a page that lists meanings, or one with no prose to open with.
  const type = page.missing || page.invalid ? '404' : page.pageprops?.disambiguation !== undefined ? 'disambiguation' : page.extract?.trim() ? 'standard' : 'no-extract'
  if (type !== 'standard') return {word, missing: true, type}
  return {
    word, title: page.title, url: page.fullurl, description: page.description ?? '',
    extract: page.extract.replace(/\s+/g, ' ').trim(), type, images: await images(page.title),
  }
}

const rows = file => readFileSync(join(root, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
const listed = new Set(JSON.parse(readFileSync(join(root, 'public', 'vocab-index.json'), 'utf8')).map(row => row[0]))
mkdirSync(join(out, '..'), {recursive: true})
const written = existsSync(out) ? readFileSync(out, 'utf8') : ''
// A run killed in the middle of a line leaves it unfinished: it is not counted, and the next line starts afresh.
if (written && !written.endsWith('\n')) appendFileSync(out, '\n')
const have = new Set(written.split('\n').flatMap(line => { try { return [JSON.parse(line).word] } catch { return [] } }))
// Alphabetical whatever the case, so names and ordinary nouns come mixed and any stretch of a run shows both.
const wanted = rows('data/vocab/context.jsonl').filter(row => listed.has(row.word) && (row.source === 'vital' || row.kind === 'n'))
  .map(row => row.word).sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1)
const pending = wanted.filter(word => !have.has(word)), todo = pending.slice(0, limit)
console.log(`${wanted.length} words, ${wanted.length - pending.length} already gathered, ${todo.length} to go`)

let done = 0, missing = 0, failed = 0
const fail = (word, error) => { failed++; console.error('failed', word, error.message) }
for (let i = 0; i < todo.length; i += 20) {
  const batch = todo.slice(i, i + 20)
  const found = await pages(batch).catch(error => (batch.forEach(word => fail(word, error)), null))
  for (const [n, word] of batch.entries()) {
    if (found) try {
      const row = await article(word, found.get(word))
      appendFileSync(out, JSON.stringify(row) + '\n')
      row.missing ? missing++ : done++
    } catch (error) { fail(word, error) }
    if ((i + n + 1) % 50 === 0) console.log(`${i + n + 1}/${todo.length}: ${done} done, ${missing} missing, ${failed} failed (${word})`)
  }
}
console.log(`${done} done, ${missing} missing, ${failed} failed`)
