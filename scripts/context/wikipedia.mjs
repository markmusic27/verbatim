// Drafts "more context" for words that are Wikipedia articles: the opening of the article and two of
// its pictures. A first pass only: it takes the lead picture and the first captioned one, which an
// agent should review (see PLAN-context.md).
//   node scripts/context/wikipedia.mjs Goryeo Solon "word=Article title" ...   (appends to data/context/entries.jsonl)
import {appendFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs'

const agent = {'user-agent': 'verbatim-context/0.1 (typing tutor; vocabulary notes)'}
const out = 'data/context/entries.jsonl'
// Wikipedia turns away bursts (429), so requests go one at a time, a second apart, and wait longer when told to.
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const api = async path => {
  for (let attempt = 0; ; attempt++) {
    await pause(1000)
    const res = await fetch('https://en.wikipedia.org/api/rest_v1/page/' + path, {headers: agent})
    if (res.status === 429 && attempt < 4) { await pause(5000 * (attempt + 1)); continue }
    if (!res.ok) throw new Error(`${path}: ${res.status}`)
    return res.json()
  }
}
// Whole sentences from the start, up to about 300 characters, with pronunciation asides removed.
export function opening(extract, limit = 300) {
  const clean = extract.replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, '').replace(/\s+([,.;])/g, '$1').replace(/\s+/g, ' ').trim()
  let text = ''
  for (const sentence of clean.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [clean]) {
    if (text && (text + sentence).length > limit) break
    text += sentence
  }
  return text.trim()
}
const file = title => 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(title.replaceAll(' ', '_')).replace(/%3A/g, ':')
const plain = url => (url.startsWith('//') ? 'https:' + url : url).split('?')[0]

export async function draft(word, title = word) {
  const page = encodeURIComponent(title.replaceAll(' ', '_'))
  const summary = await api('summary/' + page)
  if (summary.type !== 'standard') throw new Error(`${title}: ${summary.type}`)
  const media = await api('media-list/' + page).catch(() => ({items: []}))
  const shots = media.items.filter(item => item.type === 'image' && item.showInGallery && item.srcset?.length && !/\.svg$/i.test(item.title))
  const lead = shots.find(item => item.leadImage) ?? shots[0]
  const second = shots.find(item => item !== lead && item.caption?.text)
  const images = [lead, second].filter(Boolean).map(item => ({
    src: plain(item.srcset[0].src), page: file(item.title),
    alt: (item.caption?.text ?? summary.title).replace(/\[\d+\]/g, '').trim(),
  }))
  return {word, text: opening(summary.extract), source: ['Wikipedia', summary.content_urls.desktop.page], images}
}

if (import.meta.main) {
  mkdirSync('data/context', {recursive: true})
  const have = new Set(existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line).word) : [])
  for (const arg of process.argv.slice(2)) {
    const [word, title] = arg.includes('=') ? arg.split('=') : [arg, arg]
    if (have.has(word)) continue
    try { appendFileSync(out, JSON.stringify(await draft(word, title)) + '\n'); console.log('ok', word) }
    catch (error) { console.log('skipped', error.message) }
  }
}
