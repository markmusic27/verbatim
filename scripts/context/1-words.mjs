// Step 1 of "more context" for the ordinary words (every word that did not come from Wikipedia's vital
// articles; 1-articles.mjs gathers those): what a later step writes each word's note from and picks
// its pictures from. data/context/raw/words.jsonl, one line per word, appended as it goes
//   {word, kind, etymology, usage, commons: [{file, src, caption, width, height}]}
// etymology and usage are tidied wikitext from the word's English Wiktionary entry ('' when it has none);
// commons is up to five pictures that Wikimedia Commons finds for a noun, in its order ([] otherwise).
// Safe to stop and rerun: words already in the file are skipped, and a word whose lookup failed gets
// no line, so the next run tries it again.
//   node scripts/context/1-words.mjs [--limit N] [--no-pictures]
import {appendFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

const root = join(import.meta.dirname, '..', '..')
const out = join(root, 'data', 'context', 'raw', 'words.jsonl')
const agent = {'user-agent': 'verbatim-context/0.1 (typing tutor; vocabulary notes)'}
const caps = {etymology: 900, usage: 500, caption: 160}
const batch = 50 // titles per Wiktionary request, the most the API takes

// Wikimedia turns away bursts (429), so requests go one at a time, a second apart, and wait as long as
// told to. A client whose User-Agent names no contact gets 10 requests a minute, counted per address
// over all its sites and shared with any other script running here, so each 429 also doubles the gap,
// up to 6.5 s, which stays under that.
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
let gap = 1000
// The API also reports trouble inside a 200 answer; these kinds pass. Commons search sheds load with
// "too busy" for more than half of all requests at times, and answers again a few seconds later.
const passing = new Set(['cirrussearch-too-busy-error', 'ratelimited', 'maxlag', 'readonly'])
async function api(host, params) {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({action: 'query', format: 'json', formatversion: '2', ...params})
  for (let attempt = 1; ; attempt++) {
    await pause(gap)
    // A network error or a timeout has a message where the status would be, and is retried like a 5xx.
    const res = await fetch(url, {headers: agent, signal: AbortSignal.timeout(30000)}).catch(error => ({status: error.message}))
    const body = res.ok ? await res.json().catch(error => ({error: {code: error.message}})) : undefined
    if (body && !body.error) return body
    const problem = body ? body.error.code : res.status
    const again = body ? passing.has(problem) : typeof problem !== 'number' || problem === 429 || problem >= 500
    if (!again || attempt === 8) throw new Error(`${host}: ${problem}`)
    if (problem === 429 && gap < 6500) console.error(`429: ${(gap = Math.min(gap * 2, 6500)) / 1000} s between requests from here on`)
    // "Too busy" needs about five seconds, which the slowest gap already is.
    await pause(Number(res.headers?.get('retry-after')) * 1000 || (body ? Math.max(0, 5000 - gap) : 5000 * attempt))
  }
}

// ---- Wiktionary ----

// Cuts every piece that starts with `open` followed by a doomed name and runs to its matching `close`,
// nested pieces included: {{rfe|en|see {{m|la|x}}}} and [[File:a.jpg|thumb|a [[link]]]] each go whole.
function cut(text, open, close, doomed) {
  let kept = '', from = 0
  for (let at; (at = text.indexOf(open, from)) >= 0;) {
    if (!doomed.test(text.slice(at + 2, at + 40))) { kept += text.slice(from, at + 2); from = at + 2; continue }
    let depth = 0, end = at
    for (; end < text.length; end++) {
      if (text.startsWith(open, end)) { depth++; end++ } else if (text.startsWith(close, end)) { if (!--depth) break; end++ }
    }
    kept += text.slice(from, at)
    from = end + 2
  }
  return kept + text.slice(from)
}
// Templates that say nothing about the word: requests for an etymology, anchors, category tags, layout, sister-project boxes.
const upkeep = /^\s*(?:rf[\w-]*|ety(?:mid|stub)|senseid|anchor|attention|dercat|cln|catlangname|c|C|top|topics|col-top|col-bottom|wikipedia|wp|slim-wikipedia|swp|was wotd|multiple images?|picdic\w*)\s*(?:\||}})/
// Of the tags only HTML ones go: "<" also means "derived from", as in {{etymon|en|:inh|enm:abrogat<ety:der<la:abrogātus>>}}.
function tidy(wikitext, limit) {
  let text = wikitext.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref\b[^>]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '').replace(/<ref:(?:[^<>{}]|\{\{[^{}]*}})*>/g, '').replace(/<br\b[^>]*>/gi, ' ').replace(/<\/?(?:su[bp]|small|big|span|div|nowiki|references|[bisu])\b[^>]*>/gi, '')
  text = cut(cut(text, '{{', '}}', upkeep), '[[', ']]', /^\s*(?:File|Image|Category)\s*:/i)
  return clip(text.replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').trim(), limit)
}
// A text over the limit ends at its last whole sentence, or failing that after its last whole template,
// so the model never reads half of {{der|en|la|...}}; only as a last resort at a space.
function clip(text, limit) {
  if (text.length <= limit) return text
  let depth = 0, sentence = 0, template = 0
  for (let i = 0; i < limit; i++) {
    const two = text.slice(i, i + 2)
    if (two === '{{' || two === '[[') { depth++; i++ }
    else if (two === '}}' || two === ']]') { depth--; i++; if (!depth && two === '}}') template = i + 1 }
    else if (!depth && /[.!?]/.test(text[i]) && text[i + 1] === ' ') sentence = i + 1
  }
  const end = sentence > limit * .6 ? sentence : template > limit * .5 ? template : text.lastIndexOf(' ', limit)
  return text.slice(0, end).trim()
}

// The English section of a page as its headings in order: [{level, title, body}].
function english(wikitext) {
  const found = []
  let inside = false
  for (const line of wikitext.split('\n')) {
    const [, marks, title] = line.match(/^(={2,6})\s*(.+?)\s*\1\s*$/) ?? []
    if (marks?.length === 2) inside = title === 'English'
    else if (!inside) continue
    else if (marks) found.push({level: marks.length, title, body: ''})
    else if (found.length) found.at(-1).body += line + '\n'
  }
  return found
}
const heading = {n: 'Noun', a: 'Adjective', v: 'Verb', p: 'Proper noun'}
// The first etymology and the first usage notes. A page with several numbered etymologies is several
// words under one spelling ("Etymology 1" the noun, "Etymology 2" an unrelated verb): there the first
// one that has the word's part of speech under it is taken, with its own usage notes, if it has any.
export function notes(wikitext, kind) {
  const all = english(wikitext)
  const starts = all.flatMap((section, i) => section.level === 3 && /^Etymology(?: \d+)?$/.test(section.title) ? [i] : [])
  const under = start => { const end = all.findIndex((section, i) => i > start && section.level <= 3); return all.slice(start + 1, end < 0 ? all.length : end) }
  const first = starts.find(start => under(start).some(section => section.title === heading[kind])) ?? starts[0]
  const usage = (starts.length > 1 ? under(first) : all).find(section => section.title === 'Usage notes')
  return {etymology: first === undefined ? '' : tidy(all[first].body, caps.etymology), usage: usage ? tidy(usage.body, caps.usage) : ''}
}

// Wikitext by title, for up to 50 titles at once; a title with no page is left out. A long answer comes
// in parts (`continue`), and a page whose text never arrives is null, so that its word is tried again.
export async function wikitexts(titles) {
  const pages = new Map(), named = new Map()
  for (let more = {}; more;) {
    const {query, continue: next} = await api('en.wiktionary.org', {prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: titles.join('|'), ...more})
    for (const {from, to} of query.normalized ?? []) named.set(to, from)
    for (const page of query.pages) {
      const title = named.get(page.title) ?? page.title, text = page.revisions?.[0]?.slots.main.content
      if (text !== undefined || (!page.missing && !pages.has(title))) pages.set(title, text ?? null)
    }
    more = next
  }
  return pages
}

// ---- Commons ----

const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '}
// Descriptions of artworks carry hidden machine-readable lines (title QS:P1476,en:"The Accolade"), which go with their tags.
const plain = html => (html ?? '').replace(/<(\w+)[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => dec ? String.fromCodePoint(dec) : hex ? String.fromCodePoint(parseInt(hex, 16)) : entities[name] ?? all)
  .replace(/\s+/g, ' ').trim()
const short = (text, limit) => text.length <= limit ? text : text.slice(0, text.lastIndexOf(' ', limit)).replace(/[\s,;:.-]+$/, '')
// Photographs and scans only (no drawings in SVG, no PDFs of books), wide enough to show at 500 pixels
// without blurring, and neither a strip nor a column.
export async function pictures(word) {
  const {query} = await api('commons.wikimedia.org', {generator: 'search', gsrnamespace: '6', gsrlimit: '8', gsrsearch: word,
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'ImageDescription|ObjectName'})
  return (query?.pages ?? []).sort((a, b) => a.index - b.index).flatMap(page => {
    const info = page.imageinfo?.[0]
    if (!info?.thumburl || !/^image\/(jpeg|png)$/.test(info.mime) || info.width < 400 || info.width / info.height > 2.5 || info.height / info.width > 2.5) return []
    const caption = plain(info.extmetadata?.ImageDescription?.value) || plain(info.extmetadata?.ObjectName?.value) || page.title.replace(/^File:|\.\w+$/g, '')
    return [{file: page.title, src: info.thumburl.split('?')[0], caption: short(caption, caps.caption), width: info.thumbwidth, height: info.thumbheight}]
  }).slice(0, 5)
}

if (import.meta.main) {
  const flag = process.argv.indexOf('--limit'), limit = flag < 0 ? Infinity : Number(process.argv[flag + 1])
  if (!(limit >= 0)) throw new Error('--limit takes a number')
  // --no-pictures skips the Commons search, which takes hours at the rate allowed and mostly finds things that
  // only share an abstract noun's name; nouns with a Wikipedia article get that article's pictures anyway.
  const search = !process.argv.includes('--no-pictures')
  const rows = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
  mkdirSync(join(root, 'data', 'context', 'raw'), {recursive: true})
  const have = new Set(rows(out).map(row => row.word))
  const vital = new Set(rows(join(root, 'data', 'vocab', 'context.jsonl')).filter(row => row.source === 'vital').map(row => row.word))
  const wanted = JSON.parse(readFileSync(join(root, 'public', 'vocab-index.json'), 'utf8')).filter(([word]) => !vital.has(word))
  const todo = wanted.filter(([word]) => !have.has(word)).slice(0, limit)
  console.log(`${wanted.length} words, ${have.size} already gathered, ${todo.length} to go (${todo.filter(row => row[1] === 'n').length} nouns)`)

  let done = 0, etymologies = 0, pictured = 0, failed = 0
  const fail = (word, error) => { failed++; console.error('failed', word, error.message) }
  const write = row => {
    appendFileSync(out, JSON.stringify(row) + '\n')
    done++; etymologies += row.etymology !== ''; pictured += row.commons.length > 0
    if (done % (row.kind === 'n' ? 25 : 100) === 0) console.log(`${done}/${todo.length}: ${etymologies} with etymology, ${pictured} with pictures, ${failed} failed (${row.word})`)
  }
  // Wiktionary first, fifty words a request, so that every word but the nouns has its line within minutes.
  const nouns = []
  for (let i = 0; i < todo.length; i += batch) {
    const words = todo.slice(i, i + batch)
    const pages = await wikitexts(words.map(row => row[0])).catch(error => (words.forEach(([word]) => fail(word, error)), null))
    for (const [word, kind] of pages ? words : []) {
      if (pages.get(word) === null) { fail(word, new Error('Wiktionary sent no text')); continue }
      const row = {word, kind, ...notes(pages.get(word) ?? '', kind), commons: []}
      kind === 'n' && search ? nouns.push(row) : write(row)
    }
  }
  // Then the slow part, a Commons search for each noun. Ten failures in a row mean search is down, not busy.
  let streak = 0
  for (const row of nouns) {
    try { row.commons = await pictures(row.word); write(row); streak = 0 }
    catch (error) { fail(row.word, error); if (++streak === 10) { console.error('Commons search keeps failing: stopping here'); break } }
  }
  console.log(`${done} done, ${etymologies} with etymology, ${pictured} with pictures, ${failed} failed${done + failed < todo.length ? `, ${todo.length - done - failed} not tried` : ''}`)
  if (done < todo.length) console.log('run again for the rest')
}
