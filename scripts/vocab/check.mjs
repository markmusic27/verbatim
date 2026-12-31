// The rules every generated entry must pass. No model. Used by step 3 (to resend a failure once) and
// step 4 (the final sweep).
export const limits = {meaning: {words: 14, chars: 90}, example: {words: 22, chars: 140}}

const ascii = {'‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '‑': '-', '…': '...', ' ': ' '}
const tidy = text => String(text ?? '').replace(/[‘’“”–—‑… ]/g, c => ascii[c]).replace(/\s+/g, ' ').trim()
// Spelling-level fixes that need no second request: capital first letter, no final period on a meaning.
const phrase = text => { const t = tidy(text).replace(/\.$/, ''); return t && t[0].toUpperCase() + t.slice(1) }
export const shape = ({m, e, x}) => ({meaning: phrase(m), example: tidy(e), wrong: Array.isArray(x) ? x.map(phrase) : []})

const words = text => text.toLowerCase().match(/[\p{L}\d]+(?:'[a-z]+)?/gu) ?? []
export function stem(word) {
  let w = word.toLowerCase().replace(/'s?$/, '')
  for (const end of ['ations', 'ation', 'ings', 'ing', 'ness', 'ions', 'ion', 'ity', 'ies', 'ism', 'ist', 'ous', 'ian', 'ese', 'als', 'al', 'ic', 'ed', 'er', 'es', 'ly', 'an', 's', 'y', 'e', 'a', 'o'])
    if (w.endsWith(end) && w.length - end.length >= 4) { w = w.slice(0, -end.length); break }
  return w
}
// Short stems must match whole (iron, not irony); longer ones match as a beginning (algebr-aic).
const related = (token, word) => { const s = stem(word); return stem(token) === s || (s.length >= 5 && token.startsWith(s)) }
const mentions = (text, word) => words(text).some(token => related(token, word))

const empty = new Set(('a an the of in on at to for from by with without and or nor but not no is are was were be been being has have had it its this that these those their his her they he she who whom whose which what when where while as than then into onto over under between among through during after before about above below up down out off very more most much many some any all each every other another such only own same so too can could will would may might must shall should do does did done one two three used using use known called usually often made make makes where near like also because both few several').split(' '))
const content = text => new Set(words(text).filter(w => w.length > 2 && !empty.has(w)).map(stem))
const overlap = (a, b) => { const x = content(a), y = content(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.max(1, Math.min(x.size, y.size)) }

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function uses(sentence, word, kind) {
  const base = escape(word), forms = [`${base}(?:s|es|d|ed|ing)?`]
  if (word.endsWith('e')) forms.push(`${base.slice(0, -1)}ing`)
  if (word.endsWith('y')) forms.push(`${base.slice(0, -1)}(?:ies|ied)`)
  if (/[aeiou][bdglmnprt]$/.test(word)) forms.push(`${base}${word.at(-1)}(?:ed|ing)`) // compelled
  return new RegExp(`\\b(?:${forms.join('|')})\\b`, kind === 'p' ? '' : 'i').test(sentence)
}

// Everything wrong with an entry, in words the model can act on; empty when it passes.
export function faults({meaning, example, wrong}, {word, kind, setting}) {
  const out = [], tooLong = (text, {words: w, chars}) => text.length > chars || text.split(' ').length > w
  const said = l => `${l.words} words or ${l.chars} characters`
  if (!meaning || !example || wrong.some(x => !x)) out.push('a field is empty')
  if (tooLong(meaning, limits.meaning)) out.push(`m is over ${said(limits.meaning)}`)
  if (tooLong(example, limits.example)) out.push(`e is over ${said(limits.example)}`)
  if (wrong.some(x => tooLong(x, limits.meaning))) out.push(`an x is over ${said(limits.meaning)}`)
  if (wrong.length !== 3) out.push('x does not have exactly three meanings')
  if (mentions(meaning, word)) out.push('m contains the word or a form of it')
  if (wrong.some(x => mentions(x, word))) out.push('an x contains the word or a form of it')
  if (!uses(example, word, kind)) out.push('e does not contain the word')
  if (/\b(?:the|its) (?:source|given|setting|line)\b/i.test(meaning)) out.push('m talks about the source')
  // "Lyon is a city in France" recites the source; the sentence should use the word.
  if (new RegExp(`^(?:(?:an?|the) )?${escape(word)}(?:s|es)?,? (?:is|are|was|were|refers|means)(?: \\w+ly)? (?:an?|the|one|any|its|considered)\\b`, 'i').test(example)) out.push('e defines the word instead of using it')
  const run = text => { const w = words(text); return w.slice(5).map((_, i) => w.slice(i, i + 6).join(' ')) }, given = new Set(run(`${setting}`))
  if (run(example).some(six => given.has(six))) out.push('e copies the source')
  const all = [meaning, ...wrong]
  if (all.some((a, i) => all.some((b, j) => j > i && (a.toLowerCase() === b.toLowerCase() || overlap(a, b) >= .75)))) out.push('the meanings are not distinct')
  // Sentences mode has the example typed out, without its numbers, so even a name's example must be typeable.
  if (/[^\x20-\x7e]/.test(kind === 'p' ? example : [example, ...all].join(''))) out.push('there are characters outside plain ASCII')
  if (/\d/.test(example)) out.push('e has digits')
  return out
}

// Whether the example shares a word with the article's opening. The plan had this as a reason to reject, but
// in the pilots it turned away one good sentence in five ("the cargo ship docked in Maputo before dawn") and
// not one bad one, so step 4 only lists the entries it doubts.
export function anchored({example}, {word, about, setting, intro}) {
  const source = content(`${about} ${setting} ${intro}`), own = stem(word)
  return [...content(example)].some(w => w !== own && source.has(w))
}
