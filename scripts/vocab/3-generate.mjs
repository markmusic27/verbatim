// Step 3, the only paid step: Claude Haiku 5.5 turns each word and its sourced context into a quiz entry.
//   node scripts/vocab/3-generate.mjs count        token counts for the prompt and request shapes (free)
//   node scripts/vocab/3-generate.mjs pilot [200]  a random sample, then the measured and projected cost
//   node scripts/vocab/3-generate.mjs read         takes in the results of a batch an earlier run didn't wait for
//   node scripts/vocab/3-generate.mjs all          every word not done yet; stops if it could pass the budget
// Reads known.jsonl. Appends to entries.jsonl (kept), rejects.jsonl (refused, with why) and usage.jsonl
// (what each batch cost). Needs ANTHROPIC_API_KEY. Batch ids are written down before waiting, so a
// stopped run picks its paid results up again.
import {randomInt} from 'node:crypto'
import {append, batch, client, collect, cost, dollars, load, model, unread} from './haiku.mjs'
import {count, readRows} from './lib.mjs'
import {faults, limits, shape} from './check.mjs'

const perRequest = 20, budget = 30
const {meaning: ml, example: el} = limits
// Article titles, Wikidata labels and words an editor or writer vouches for were vetted already, so the model may not turn one down. (Given
// the choice, it called Hadrian and the Nile mere names.) Only the raw word lists come with a way out.
const vetted = row => row.source !== 'band'
// A word from a list or a book comes with a quotation, which the model would otherwise hand straight back.
const quoted = row => row.source !== 'vital' && row.source !== 'wikidata'
const kindOf = row => `${vetted(row)}${quoted(row)}`
const prompt = (curated, quotation) => `Each line is a word for a vocabulary quiz: word, kind (a adjective, n noun, v verb, p name), meaning, ${quotation ? 'a quotation' : 'setting'}, tab-separated. One entry per line${curated ? ', names included' : ''}.
w: the word.
m: its meaning here in your own words, specific enough to single it out, at most ${ml.words} words and ${ml.chars} characters, never using the word or a form of it.
e: one natural sentence ${quotation ? 'of your own, in today\'s English, that contains the word itself, used in the sense and kind of situation the quotation shows, never repeating its wording' : 'that contains the word itself, used in the given sense and setting, never defining or describing it, no invented facts'}, at most ${el.words} words and ${el.chars} characters, no digits.
x: three wrong meanings, within m's limits, matching its kind, register, detail and length, none close to m or another. Someone who knows the word rejects each at once.
Write plain ASCII.${curated ? '' : ' If the word is an inflected form, misspelling, mere name or offensive, or the context is too thin, return only w and d: why, briefly.'}`
const text = {type: 'string'}
const object = properties => ({type: 'object', properties, required: Object.keys(properties), additionalProperties: false})
const full = object({w: text, m: text, e: text, x: {type: 'array', items: text}})
const schema = curated => object({r: {type: 'array', items: curated ? full : {anyOf: [full, object({w: text, d: text})]}}})

const line = row => [row.word, row.kind, row.about, row.setting].join('\t')
const ask = (rows, note = '') => ({
  model, system: prompt(vetted(rows[0]), quoted(rows[0])), messages: [{role: 'user', content: rows.map(line).join('\n') + note}],
  thinking: {type: 'disabled'}, output_config: {effort: 'low', format: {type: 'json_schema', schema: schema(vetted(rows[0]))}},
})
const request = (rows, note) => ({...ask(rows, note), max_tokens: 200 * rows.length + 150})

function sample(rows, n) {
  const left = rows.slice(), out = []
  while (out.length < n && left.length) out.push(left.splice(randomInt(left.length), 1)[0])
  return out
}

async function counts(rows) {
  const tokens = async params => (await client.messages.countTokens(params)).input_tokens
  const bare = {model, messages: [{role: 'user', content: 'x'}], thinking: {type: 'disabled'}}
  const base = await tokens(bare), system = await tokens({...bare, system: prompt(true, false)}) - base
  console.log(`system prompt: ${system} tokens (${await tokens({...bare, system: prompt(false, true)}) - base} for the raw word lists); with the output schema: ${await tokens({...ask(rows.slice(0, 1)), messages: bare.messages}) - base}`)
  const some = sample(rows, 40)
  for (const size of [1, 10, 20, 40]) {
    // The same 40 words each time, cut into requests of this size, so the rows compare like for like.
    const groups = Array.from({length: 40 / size}, (_, i) => some.slice(i * size, i * size + size))
    const all = await Promise.all((size === 1 ? groups.slice(0, 10) : groups).map(g => tokens(ask(g))))
    const each = all.reduce((a, b) => a + b) / (all.length * size)
    console.log(`${String(size).padStart(2)} words a request: ${(each * size).toFixed(0)} tokens a request, ${each.toFixed(1)} a word`)
  }
}

// Every word is judged alone, so one bad entry never sinks its group.
function judge(answers) {
  const good = [], bad = []
  for (const {rows, list, failed} of answers) for (const row of rows) {
    const said = list?.find(e => e.w.toLowerCase() === row.word.toLowerCase())
    if (!said) { bad.push({row, why: [failed ? `no answer (${failed})` : 'missing from the answer']}); continue }
    if (said.d) { bad.push({row, why: ['dropped by the model: ' + said.d], final: true}); continue }
    const entry = shape(said), why = faults(entry, row)
    if (why.length) bad.push({row, why, entry}); else good.push({word: row.word, ...entry})
  }
  return {good, bad}
}

// Batches sent by a run that stopped before reading them: their results are paid for, so take them first.
// Whatever failed in them is simply still to do.
async function recover(context) {
  const rows = new Map(context.map(r => [r.word, r]))
  for (const {id, groups} of unread('entries')) {
    const {answers} = await collect('entries', id, groups.map(g => g.map(word => rows.get(word)).filter(Boolean)))
    const done = new Set(load('entries.jsonl').map(e => e.word)), good = judge(answers).good.filter(e => !done.has(e.word))
    append('entries.jsonl', good)
    console.log(`batch ${id} from an earlier run: ${good.length} entries kept`)
  }
}

async function generate(rows) {
  // Words with different prompts never share a request.
  const groups = [...Map.groupBy(rows, kindOf).values()].flatMap(list =>
    Array.from({length: Math.ceil(list.length / perRequest)}, (_, i) => list.slice(i * perRequest, (i + 1) * perRequest)))
  const first = await batch('entries', groups, rows => request(rows)), {good, bad} = judge(first.answers)
  append('entries.jsonl', good)
  const again = bad.filter(b => !b.final), reason = new Map(again.map(b => [b.row.word, b.why.join('; ')]))
  let rejected = bad.filter(b => b.final), input = first.usage.input, output = first.usage.output
  if (again.length) {
    console.log(`${again.length} failed a check and go once more, singly`, count(again.flatMap(b => b.why), w => w))
    const second = await batch('entries', again.map(b => [b.row]), ([row]) => request([row], reason.get(row.word).startsWith('no answer') ? '' : `\nAn earlier entry failed: ${reason.get(row.word)}. Fix that, and keep "${row.word}" itself in e.`))
    const result = judge(second.answers)
    append('entries.jsonl', result.good); good.push(...result.good)
    rejected = [...rejected, ...result.bad]
    input += second.usage.input; output += second.usage.output
  }
  append('rejects.jsonl', rejected.map(({row, why, entry}) => ({word: row.word, why, ...entry})))
  return {good, rejected, input, output}
}

const [mode, size] = process.argv.slice(2), context = readRows('known.jsonl')
if (mode === 'count') await counts(context)
else if (mode === 'read') await recover(context)
else if (mode === 'pilot' || mode === 'all') {
  await recover(context)
  const done = new Set([...load('entries.jsonl'), ...load('rejects.jsonl')].map(e => e.word)), left = context.filter(r => !done.has(r.word))
  const all = load('usage.jsonl'), mine = all.filter(u => u.step !== 'known'), spent = all.reduce((n, u) => n + u.dollars, 0)
  const before = mine.reduce((n, u) => n + u.words, 0), rate = mine.reduce((n, u) => n + u.dollars, 0) / before
  if (mode === 'all') {
    if (!before) throw new Error('Run the pilot first: its real usage sets the projection.')
    const projected = spent + rate * left.length
    console.log(`${left.length} words to go; projected total ${dollars(projected)} of the $${budget} budget`)
    if (projected > budget) throw new Error('That would pass the budget. Stopping.')
  }
  const rows = mode === 'pilot' ? sample(left, Number(size) || 200) : left
  const {good, rejected, input, output} = await generate(rows), paid = cost({input, output})
  console.log(`${good.length} kept, ${rejected.length} rejected`)
  console.log(`${input} input and ${output} output tokens: ${(input / rows.length).toFixed(0)} and ${(output / rows.length).toFixed(0)} a word, ${dollars(paid)}`)
  console.log(`at this rate: ${dollars(paid / rows.length * context.length)} for these ${context.length} words, ${dollars(paid / rows.length * 10_000)} per 10,000, ${dollars(paid / rows.length * 100_000)} per 100,000`)
} else console.log('Usage: 3-generate.mjs count | pilot [n] | read | all')
