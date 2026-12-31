import assert from 'node:assert/strict'
import test from 'node:test'
import {choices, draw, drawQuiz, filled, initial, lesson, nextReview, prepare} from './src/engine.ts'
import {fill, loadVocabulary, vocabulary} from './src/book.ts'
import {anchored, faults, shape, uses} from './scripts/vocab/check.mjs'
import {cap, clean, firstSentence, oneWord} from './scripts/vocab/lib.mjs'
import {rarity} from './scripts/vocab/frequency.mjs'

const source = {word: 'algebra', kind: 'n', about: 'Branch of mathematics', setting: 'Algebra is a branch of mathematics that deals with abstract systems.'}
const good = {m: 'the study of quantities through symbols and equations.', e: 'She used algebra to turn the abstract problem into two equations.',
  x: ['The study of rocks and minerals', 'A stringed instrument played with a bow', 'The art of arranging flowers']}

test('trimming removes asides, citations and pronunciations, and cuts at a word', () => {
  assert.equal(clean('Hinduism (  HIN-doo-iz-əm) is an umbrella term[1] (of (many) kinds) — for “traditions”.'), 'Hinduism is an umbrella term - for "traditions".')
  assert.equal(cap('one two three four', 11), 'one two')
  assert.equal(cap('short', 11), 'short')
  assert.equal(firstSentence('St. Petersburg is a city in Russia on the Baltic Sea. It was founded in 1703.'), 'St. Petersburg is a city in Russia on the Baltic Sea.')
  assert.deepEqual(['Bhutan', 'Force (physics)', 'New York', 'Zen', 'Molière', 'constructor'].map(oneWord), [true, false, false, false, false, false])
})

test('an entry passes only within the limits, without giving the word away, and tied to its source', () => {
  const check = change => faults(shape({...good, ...change}), source)
  assert.deepEqual(check({}), [])
  assert.equal(shape(good).meaning, 'The study of quantities through symbols and equations')
  assert.match(check({m: 'The study of ' + 'many '.repeat(14)})[0], /^m is over/)
  assert.match(check({m: 'What an algebraic thinker studies'})[0], /^m contains the word/)
  assert.match(check({e: 'She solved the abstract problem.'})[0], /does not contain/)
  const lunch = {example: 'We ate algebra for lunch on the porch.'}
  assert.deepEqual([anchored(lunch, {...source, intro: ''}), anchored(lunch, {...source, intro: 'It was taught on a porch.'})], [false, true])
  assert.match(check({e: 'Algebra is a tool for abstract systems.'})[0], /defines the word/)
  assert.match(check({e: 'At school, algebra deals with abstract systems and is a branch of mathematics that deals with rules.'})[0], /copies the source/)
  assert.match(check({e: 'In 1837 algebra took an abstract turn.'})[0], /digits/)
  assert.match(check({x: good.x.slice(1)})[0], /exactly three/)
  assert.match(check({x: [good.x[0], good.x[0], good.x[1]]})[0], /not distinct/)
  assert.match(check({m: 'Étude of quantities'})[0], /ASCII/)
  assert.ok(uses('Bhutan lies in the Himalayas.', 'Bhutan', 'p') && !uses('bhutan lies there', 'Bhutan', 'p') && uses('Oases dot it; an oasis', 'oasis', 'n') && uses('Hunger compelled them', 'compel', 'v'))
})

test('rarity goes by how many people know an ordinary word, and by frequency for names', () => {
  const study = new Map([['cadaverous', .86], ['diaspora', .72], ['martinet', .4], ['desuetude', .22], ['boston', .1]])
  assert.deepEqual(['cadaverous', 'diaspora', 'martinet', 'desuetude'].map(word => rarity({word, kind: 'n'}, study)), [0, 1, 2, 3])
  assert.equal(rarity({word: 'Boston', kind: 'p'}, study), 0)
  assert.equal(rarity({word: 'zzyzxian', kind: 'a'}, study), 3)
})

// Last, because loading replaces the vocabulary for the rest of this file.
test('the sourced files replace the hand-written words in lessons, and entries load with the word', async () => {
  const before = vocabulary, asked = []
  const files = {'/vocab-index.json': [['Bhutan', 'p', 1], ['algebra', 'n', 0], ['yclept', 'a', 2, 1], ['abjure', 'v', 1]],
    '/vocab/bh.json': {Bhutan: ['A kingdom in the eastern Himalayas', 'Bhutan guards its Himalayan forests.', 'x', 'y', 'z']}}
  globalThis.fetch = async url => { asked.push(url); return {ok: url in files, json: async () => structuredClone(files[url])} }
  await loadVocabulary()
  const find = word => vocabulary.find(v => v.word === word)
  assert.deepEqual(vocabulary.filter(v => !v.basic).map(v => v.word), ['Bhutan', 'algebra', 'yclept', 'abjure'])
  assert.equal(new Set(vocabulary.map(v => v.word)).size, vocabulary.length)
  assert.equal(vocabulary.length, before.length + 3)
  assert.deepEqual([find('yclept').archaic, find('algebra').archaic], [true, false])
  assert.equal(filled({}, vocabulary).total, 4)

  // Only sourced words are drawn, and one answered right never returns.
  const p = initial(), seen = {seen: 1, right: 0, attempts: 0, due: 0, level: 0}, drawn = new Set()
  p.reviews.algebra = nextReview(seen, true, 1)
  for (let i = 0; i < 400; i++) for (const v of drawQuiz(p)) drawn.add(v.word)
  assert.deepEqual([...drawn].sort(), ['Bhutan', 'abjure', 'yclept'])

  await Promise.all([fill([find('Bhutan')]), fill([find('Bhutan')])])
  assert.equal(asked.filter(url => url === '/vocab/bh.json').length, 1)
  const offered = choices(find('Bhutan'))
  assert.deepEqual([offered.length, offered.filter(o => o.right).map(o => o.meaning)], [4, ['A kingdom in the eastern Himalayas']])
  // A hand-written word still borrows other words' meanings.
  assert.equal(choices(vocabulary.find(v => v.basic && v.kind === 'n')).length, 4)

  assert.match(lesson(p, false, [find('Bhutan')]).text, /\bBhutan\b/)
  // Sentences mode types the example, so it waits for it; a word whose file is missing is left out.
  p.settings.mode = 'Passages'
  assert.match(lesson(p, false, [find('Bhutan')]).text, /Bhutan guards its Himalayan forests\.$/)
  p.settings.quiz = 40
  delete p.reviews.algebra
  for (let i = 0; i < 20; i++) assert.ok(!(await prepare(p)).text.includes('undefined'))
  await assert.rejects(fill([find('yclept')]))
  assert.equal(draw(.1, [], [{rarity: 0, n: 1}], false).n, 1)
})
