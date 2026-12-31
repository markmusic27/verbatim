// Step 1d: of the vouched words, which are eloquent? Claude Haiku 5.5 rates each from 0 to 10. It adds no
// words of its own, and the cutoffs are set against words the owner has judged (--calibrate prints how).
// Reads vouched.jsonl; keeps ratings in eloquence.jsonl; adds the chosen words to picked.jsonl.
import {own} from '../../src/content.ts'
import {append, batch, collect, load, model, unread} from './haiku.mjs'
import {path, readRows, writeRows} from './lib.mjs'

// Known to at least 95%: trivial (step 2c). Known to under 12%: a curiosity nobody would follow in a sentence.
const vouched = readRows('vouched.jsonl').filter(v => v.known === undefined ? v.editors.length > 0 : v.known >= .12 && v.known < .95 && (v.editors.length > 0 || v.writers.length >= 4))
const system = `Rate each word from 0 to 10 for eloquence: how much a well-read person gains by having it ready for essays, argument and good conversation.
High: precise, graceful or vivid words for ideas, character, feeling, society and thought (diaspora, laconic, ephemeral, equivocate).
Low: technical or trade terms, names of plain objects, jocular or obsolete oddities, foreign phrases, slurs, and words whose meaning is plain from a common root (unendurable, joyousness).
Return w, the word, and s, the rating.`
const item = {type: 'object', properties: {w: {type: 'string'}, s: {type: 'integer'}}, required: ['w', 's'], additionalProperties: false}
const schema = {type: 'object', properties: {r: {type: 'array', items: item}}, required: ['r'], additionalProperties: false}
const request = rows => ({
  model, system, messages: [{role: 'user', content: rows.map(r => r.word).join('\n')}], max_tokens: 30 * rows.length + 200,
  thinking: {type: 'disabled'}, output_config: {effort: 'low', format: {type: 'json_schema', schema}},
})
const ratings = new Map(load('eloquence.jsonl').map(r => [r.word, r.score]))
const keep = answers => {
  const found = answers.flatMap(({rows, list = []}) => { const said = new Map(list.map(e => [e.w.toLowerCase(), e.s])); return rows.filter(r => said.has(r.word)).map(({word}) => ({word, score: said.get(word)})) })
  append('eloquence.jsonl', found)
  for (const {word, score} of found) ratings.set(word, score)
}
for (const {id, groups} of unread('eloquence')) keep((await collect('eloquence', id, groups.map(g => g.map(word => ({word}))))).answers)
// Shuffled, so a rating never leans on alphabetical neighbours from the same root.
const asked = vouched.filter(v => !ratings.has(v.word)).map(v => [crypto.getRandomValues(new Uint32Array(1))[0], v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v)
if (asked.length) keep((await batch('eloquence', Array.from({length: Math.ceil(asked.length / 60)}, (_, i) => asked.slice(i * 60, i * 60 + 60)), request)).answers)

const rated = vouched.filter(v => ratings.has(v.word)).map(v => ({...v, score: ratings.get(v.word)}))
if (process.argv.includes('--calibrate')) {
  const judged = new Map(own.map(v => [v.word, v.basic ? 'easy' : 'kept']))
  const kind = v => v.known === undefined ? 'not in the study' : v.editors.length > 1 ? '2+ editors' : v.editors.length ? v.writers.length >= 3 ? '1 editor, 3+ writers' : '1 editor' : 'writers only'
  for (const k of ['2+ editors', '1 editor, 3+ writers', '1 editor', 'writers only', 'not in the study']) {
    console.log(`\n${k}`)
    for (let s = 10; s >= 0; s--) {
      const l = rated.filter(v => kind(v) === k && v.score === s), n = j => l.filter(v => judged.get(v.word) === j).length
      if (l.length) console.log(`  ${s}: ${String(l.length).padStart(4)} (kept ${n('kept')}, too easy ${n('easy')})  ${l.sort(() => Math.random() - .5).slice(0, 16).map(v => v.word).join(' ')}`)
    }
  }
}

// ---- The cut. The less there is behind a word, the higher it must rate. ----
const bar = v => v.known === undefined ? 8 : v.editors.length > 1 ? 5 : 6
// One word per family: insular or insularity, effulgent or effulgence. The better vouched one stays.
const root = word => {
  let w = word
  for (const [end, to] of [['ically', 'ic'], ['ingly', ''], ['ly', ''], ['iness', 'y'], ['ness', '']]) if (w.endsWith(end) && w.length - end.length >= 4) { w = w.slice(0, -end.length) + to; break }
  for (const [end, to] of [['ation', 'at'], ['ate', 'at'], ['acy', 'at'], ['antry', 'ant'], ['antic', 'ant'], ['holia', 'hol'], ['holic', 'hol'], ['yreal', 'yre'], ['yrean', 'yre'], ['otiv', 'otif'], ['perance', 'perat'], ['ulity', 'ul'], ['ulous', 'ul'], ['osity', ''], ['acity', 'ac'], ['acious', 'ac'], ['ical', ''], ['ity', ''], ['ous', ''], ['ency', ''], ['ence', ''], ['ent', ''], ['ancy', ''], ['ance', ''], ['ant', ''],
    ['ism', ''], ['ist', ''], ['ic', ''], ['ion', ''], ['ing', ''], ['ed', ''], ['al', ''], ['ive', ''], ['y', ''], ['e', '']]) if (w.endsWith(end) && w.length - end.length >= 4) return w.slice(0, -end.length) + to
  return w
}
const families = Map.groupBy(rated.filter(v => v.score >= bar(v)), v => root(v.word))
const plain = v => /ly$|ness$|ing$|ed$/.test(v.word) ? 1 : 0
const picked = [...families.values()].map(list => list.sort((a, b) => plain(a) - plain(b) || b.editors.length - a.editors.length || b.score - a.score || b.writers.length - a.writers.length)[0])
// An adverb or participle left alone adds little over its root, which everyone knows (sardonically, poignantly).
const chosen = picked.filter(v => !(plain(v) && !v.editors.length))
writeRows('picked.jsonl', chosen)
const by = v => v.editors.some(e => e !== 'A.Word.A.Day' && e !== 'New York Times') ? 'exam lists' : v.editors.length ? 'A.Word.A.Day or the Times' : 'writers alone'
console.log(`${chosen.length} chosen of ${vouched.length}`, chosen.reduce((n, v) => ({...n, [by(v)]: (n[by(v)] ?? 0) + 1}), {}))
