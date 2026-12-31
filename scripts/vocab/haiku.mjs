// Everything that talks to Claude Haiku 5.5: Message Batches, at half price, with each batch's id written
// down before waiting and its real cost added to usage.jsonl after.
import {appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import {path, readRows} from './lib.mjs'

export const model = 'claude-haiku-5-5'
const price = {input: .05, output: .25} // dollars per million tokens, through batches
export const client = new Anthropic({maxRetries: 8}) // a dropped connection must not lose a paid batch
export const append = (name, rows) => rows.length && appendFileSync(path(name), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
export const load = name => existsSync(path(name)) ? readRows(name) : []
export const cost = u => (u.input * price.input + u.output * price.output) / 1e6
export const dollars = n => '$' + n.toFixed(n < .1 ? 4 : 2)

// One request per group of rows. Hands back [{rows, list}] or [{rows, failed: why}], and the tokens used.
export async function batch(step, groups, request) {
  const {id} = await client.messages.batches.create({requests: groups.map((rows, i) => ({custom_id: `g${i}`, params: request(rows)}))})
  mkdirSync(path('batches'), {recursive: true})
  writeFileSync(path('batches', `${id}.json`), JSON.stringify({id, step, at: new Date().toISOString(), groups: groups.map(g => g.map(r => r.word))}))
  console.log(`batch ${id}: ${groups.length} requests, ${groups.flat().length} words`)
  return collect(step, id, groups)
}
export async function collect(step, id, groups) {
  while ((await client.messages.batches.retrieve(id)).processing_status !== 'ended') await new Promise(done => setTimeout(done, 5_000))
  const usage = {id, step, input: 0, output: 0}, answers = []
  // Results come back in any order; custom_id says whose each is.
  for await (const {custom_id, result} of await client.messages.batches.results(id)) {
    const rows = groups[Number(custom_id.slice(1))]
    if (result.type !== 'succeeded') { answers.push({rows, failed: result.type === 'errored' ? result.error.error.message : result.type}); continue }
    const {message} = result
    usage.input += message.usage.input_tokens; usage.output += message.usage.output_tokens
    let list
    if (message.stop_reason === 'end_turn') try { list = JSON.parse(message.content.find(b => b.type === 'text').text).r } catch {}
    answers.push(list ? {rows, list} : {rows, failed: message.stop_reason})
  }
  append('usage.jsonl', [{...usage, words: groups.flat().length, requests: groups.length, dollars: cost(usage)}])
  return {answers, usage}
}
// Batches a stopped run sent and never read.
export function unread(step) {
  const read = new Set(load('usage.jsonl').map(u => u.id)), files = existsSync(path('batches')) ? readdirSync(path('batches')) : []
  return files.map(file => JSON.parse(readFileSync(path('batches', file), 'utf8'))).filter(b => (b.step ?? 'entries') === step && !read.has(b.id))
}
