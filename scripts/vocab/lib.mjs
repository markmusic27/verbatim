// Shared by the numbered vocabulary steps. Each step reads the previous one's file from data/vocab
// (git-ignored), so any of them can be rerun alone.
import {createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'

export const root = join(import.meta.dirname, '..', '..')
export const data = join(root, 'data', 'vocab')
export const path = (...parts) => join(data, ...parts)
mkdirSync(data, {recursive: true})

export const readRows = name => readFileSync(path(name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
export const writeRows = (name, rows) => writeWhole(path(name), rows.map(row => JSON.stringify(row)).join('\n') + '\n')
// Written beside the target and renamed, so an interrupted step never leaves half a file.
export function writeWhole(file, text) {
  writeFileSync(file + '.part', text)
  renameSync(file + '.part', file)
}
export const lines = file => createInterface({input: createReadStream(file, {highWaterMark: 1 << 20}), crlfDelay: Infinity})

export const count = (rows, by) => rows.reduce((n, row) => { const key = by(row); n[key] = (n[key] ?? 0) + 1; return n }, {})

// Wikimedia asks clients to name themselves and to go easy: a few requests at a time, and back off when told.
export async function get(url, tries = 5) {
  for (let i = 1; ; i++) {
    const res = await fetch(url, {headers: {'user-agent': 'verbatim-vocab/1.0 (personal study project)'}}).catch(error => ({ok: false, status: error.message}))
    if (res.ok) return res
    if (i === tries) throw new Error(`${res.status} for ${url}`)
    await new Promise(done => setTimeout(done, Number(res.headers?.get('retry-after')) * 1000 || 1000 * 2 ** i))
  }
}
export async function pool(items, size, work) {
  const queue = items.entries()
  await Promise.all(Array.from({length: size}, async () => { for (const [i, item] of queue) await work(item, i) }))
}
export async function cached(file, make) {
  if (!existsSync(file)) writeWhole(file, await make())
  return readFileSync(file, 'utf8')
}

// Share of people who recognized each word: Brysbaert et al. (2019), see step 2c.
export const prevalence = () => new Map(readFileSync(path('prevalence.tsv'), 'utf8').trim().split('\n').map(line => line.split('\t')).map(([word, share]) => [word, Number(share)]))

// The word rule for every source: one word, plain letters, 4 to 16 of them.
// ("constructor" is out because every JavaScript object already has a property of that name.)
export const oneWord = title => /^[A-Za-z]{4,16}$/.test(title) && title.toLowerCase() !== 'constructor'

// ---- Trimming: everything here runs before a token is paid for. ----
export const caps = {gloss: 120, quotation: 160, description: 120, summary: 200}
const plain = {'‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '−': '-', '…': '...', ' ': ' ', ' ': ' '}
// Drops citations, pronunciations and every bracketed aside, nested ones too, and tidies what is left.
export function clean(text) {
  let out = text.replace(/[‘’“”–—−…  ]/g, c => plain[c]).replace(/<[^>]*>/g, ' ')
  for (let last; last !== out;) { last = out; out = out.replace(/\s*\([^()]*\)|\s*\[[^[\]]*\]|\s*\{[^{}]*\}/g, '') }
  return out.replace(/\/[^/\s]+\//g, '').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').trim()
}
export function cap(text, limit) {
  if (text.length <= limit) return text
  return text.slice(0, text.lastIndexOf(' ', limit)).replace(/[\s,;:.-]+$/, '')
}
const sentences = new Intl.Segmenter('en', {granularity: 'sentence'})
export function firstSentence(text) {
  let out = ''
  // "St. Petersburg" and "c. 1200" end a segment early, so keep going until there is a real sentence.
  for (const {segment} of sentences.segment(text)) { out += segment; if (out.trim().length >= 40 && !/\b(?:St|Dr|Mr|Mrs|c|ca|fl|b|d|vs|No|[A-Z])\.\s*$/.test(out)) break }
  return out.trim()
}
