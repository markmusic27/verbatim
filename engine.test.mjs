import assert from 'node:assert/strict'
import test from 'node:test'
import {draw, emptyRun, finish, initial, lesson, metrics, nextReview, odds, order, strike, tierFor} from './src/engine.ts'
import {passages} from './src/content.ts'
import {vocabulary} from './src/book.ts'

const type = (text, ms = 100, start = 1000) => [...text].reduce((run, key, i) => strike(run, text, key, true, start + i * ms), emptyRun())

test('guided lessons use only unlocked letters, apart from the vocabulary word', () => {
  for (let i = 0; i < 30; i++) {
    const profile = initial()
    const made = lesson(profile)
    assert.ok(made.quiz.length <= 1)
    assert.ok(made.text.length >= profile.settings.length - 1)
    const words = made.text.split(' ')
    if (made.quiz.length) assert.ok(words.includes(made.quiz[0]))
    for (const word of words) if (word !== made.quiz[0]) assert.match(word, /^[eniarl]+$/)
    assert.equal(made.focus, 'l')
  }
})

test('capitals, punctuation and numbers appear when switched on', () => {
  const profile = initial()
  profile.unlocked = 26
  Object.assign(profile.settings, {capitals: true, punctuation: true, numbers: true})
  const {text} = lesson(profile)
  for (const pattern of [/[A-Z]/, /\./, /,/, /;/, /\d/]) assert.match(text, pattern)
  assert.doesNotMatch(text, / {2}|^ | $/)
})

test('passages come round least recently typed first', () => {
  let profile = initial()
  profile.settings.mode = 'Passages'
  profile.settings.quiz = 0
  const seen = []
  // Sentences mode leaves out the passages that contain numbers.
  const plain = passages.filter(text => !/\d/.test(text))
  for (let i = 0; i < plain.length; i++) {
    const made = lesson(profile)
    assert.equal(made.keys.length, 1)
    assert.doesNotMatch(made.text, /\d/)
    seen.push(made.keys[0])
    profile = finish(profile, type(made.text), made, false)
  }
  assert.equal(new Set(seen).size, plain.length)
  assert.ok(plain.length >= 50)
})

test('a slip stops the cursor, counts once, and is left out of key timing', () => {
  const text = 'near'
  let run = strike(emptyRun(), text, 'n', true, 0)
  run = strike(run, text, 'x', true, 100)
  assert.deepEqual([run.typed, run.miss, run.errors], ['n', true, 1])
  run = strike(run, text, 'e', true, 130)
  assert.deepEqual([run.typed, run.miss, run.byKey.e.samples], ['ne', false, 0])
  run = strike(run, text, 'a', true, 230)
  assert.equal(run.byKey.a.ms, 100)
  assert.equal(metrics(run, text).accuracy, 75)
  assert.equal(strike(run, text, 'r', true, 9000).active, 230)
})

test('speed is five characters per word over active time', () => {
  const text = 'learn linear nail '.repeat(5).trim()
  const run = type(text)
  const {wpm, accuracy, correct} = metrics(run, text)
  assert.equal(correct, text.length)
  assert.equal(accuracy, 100)
  assert.ok(Math.abs(wpm - text.length * 12000 / ((text.length - 1) * 100)) < 1e-9)
})

test('the next letter unlocks once every unlocked letter has ten fast, accurate hits, not before', () => {
  const profile = initial()
  profile.settings.quiz = 0
  const slow = {text: 'linear '.repeat(12).trim(), focus: 'l', quiz: [], keys: []}
  assert.equal(finish(profile, type(slow.text, 600), slow, false).unlocked, 6)
  const brief = {...slow, text: 'linear linear'}
  assert.equal(finish(profile, type(brief.text), brief, false).unlocked, 6)
  const done = finish(profile, type(slow.text), slow, false)
  assert.equal(done.unlocked, 7)
  assert.equal(order[done.unlocked - 1], 't')
  assert.equal(done.history.length, 1)
  // Fast on four letters only is not enough: the other two are still untried.
  const partial = {...slow, text: 'lean '.repeat(12).trim()}
  assert.equal(finish(profile, type(partial.text), partial, false).unlocked, 6)
})

test('practice goes back down to an earlier letter that slips, and nothing unlocks until it recovers', async () => {
  const {focusKey} = await import('./src/engine.ts')
  const profile = initial()
  profile.settings.quiz = 0
  assert.equal(focusKey(profile), 'l')
  const all = {text: 'linear '.repeat(12).trim(), focus: 'l', quiz: [], keys: []}
  let p = finish(profile, type(all.text), all, false)
  assert.deepEqual([p.unlocked, focusKey(p)], [7, 't'])
  // Typing N badly (slowly) drags its recent speed under the target: focus drops back to it.
  const slump = {text: 'nn nn nn nn nn nn', focus: 't', quiz: [], keys: []}
  p = finish(p, type(slump.text, 2500), slump, false)
  assert.equal(focusKey(p), 'n')
  // Getting T solid while N is still slow unlocks nothing.
  const tees = {text: 'tt tt tt tt tt tt tt tt', focus: 'n', quiz: [], keys: []}
  p = finish(p, type(tees.text), tees, false)
  assert.deepEqual([p.unlocked, focusKey(p)], [7, 'n'])
  // Once N is back up to speed, the next letter opens.
  const back = {text: 'nn nn nn nn nn nn nn nn nn nn', focus: 'n', quiz: [], keys: []}
  for (let i = 0; i < 4 && p.unlocked === 7; i++) p = finish(p, type(back.text), back, false)
  assert.deepEqual([p.unlocked, focusKey(p)], [8, 'o'])
  // Outside guided mode the weakest of all letters is the focus.
  p.settings.mode = 'All keys'
  assert.equal(focusKey(p), 'j')
})

test('a word answered right is never asked again; a miss comes back until it is answered right', () => {
  const profile = initial()
  profile.unlocked = 26
  const [right, wrong, skipped, ...rest] = vocabulary.map(v => v.word)
  const seen = {seen: 1, right: 0, attempts: 0, due: 0, level: 0}
  // Everything else is learned too, so only these three could be asked.
  for (const word of rest) profile.reviews[word] = nextReview(seen, true, 1000)
  profile.reviews[right] = nextReview(seen, true, 1000)
  profile.reviews[wrong] = nextReview(seen, false, 1000)
  profile.reviews[skipped] = seen
  assert.deepEqual([profile.reviews[right].level, profile.reviews[wrong].level, profile.reviews[wrong].due], [1, 0, 601000])
  const asked = new Set()
  for (let i = 0; i < 500; i++) for (const word of lesson(profile).quiz) asked.add(word)
  assert.deepEqual([...asked].sort(), [skipped, wrong].sort())
  // Older profiles spaced correct answers out; those count as learned as well.
  profile.reviews[wrong] = {seen: 2, right: 1, attempts: 1, due: 0, level: 3}
  profile.reviews[skipped] = nextReview(seen, true, 1000)
  for (let i = 0; i < 20; i++) assert.deepEqual(lesson(profile).quiz, [])
  assert.ok(vocabulary.length >= 100 && new Set(vocabulary.map(v => v.word)).size === vocabulary.length)
  // Every word has one of the four rarities, and each rarity has words in it.
  const tiers = vocabulary.map(v => v.rarity)
  assert.ok(tiers.every(t => [0, 1, 2, 3].includes(t)))
  assert.deepEqual([...new Set(tiers)].sort(), [0, 1, 2, 3])
})

test('a character that needed a second try is remembered once, at its position', () => {
  const text = 'near'
  let run = strike(emptyRun(), text, 'n', true, 0)
  for (const [i, key] of ['x', 'y', 'e', 'a', 'q', 'r'].entries()) run = strike(run, text, key, true, 100 * (i + 1))
  assert.deepEqual([run.typed, run.slips, run.errors], ['near', [1, 3], 3])
})

test('a timed test lets mistakes through: wrong letters, Space to skip a word, extras, and Backspace to fix', () => {
  const text = 'near lane rail'
  const press = (run, keys) => [...keys].reduce((r, key, i) => strike(r, text, key === '<' ? 'Backspace' : key, false, 1000 + r.attempts * 100 + i, true), run)
  let run = press(emptyRun(), 'nx')
  assert.deepEqual([run.typed, run.miss, run.errors], ['nx', false, 1])
  run = press(run, '<e')
  assert.equal(run.typed, 'ne')
  run = press(run, ' ')
  assert.equal(run.typed, 'ne\0\0 ')
  assert.equal(press(run, ' ').typed, run.typed)
  assert.equal(press(run, '<').typed, 'ne')
  run = press(run, 'lanexy')
  assert.deepEqual([run.typed, run.extras[9]], ['ne\0\0 lane', 'xy'])
  run = press(run, '< ')
  assert.deepEqual([run.typed, run.extras[9]], ['ne\0\0 lane ', 'x'])
  const {correct, accuracy} = metrics(run, text)
  assert.equal(correct, 8)
  assert.ok(accuracy < 100)
})

test('a key keeps a trail of its speed, lesson by lesson, and a trend once there are five', async () => {
  const {trend} = await import('./src/engine.ts')
  let profile = initial()
  const made = {text: 'lean lean lean', focus: 'l', quiz: [], keys: []}
  for (let i = 0; i < 5; i++) profile = finish(profile, type(made.text, 200 - i * 20), made, false)
  assert.equal(profile.trails.l.length, 5)
  assert.ok(profile.trails.l[4] > profile.trails.l[0])
  assert.ok(trend(profile.trails.l) > 0)
  assert.equal(trend(profile.trails.l.slice(0, 4)), null)
})

test('the day streak counts goal days in a row, and waits for today until midnight', async () => {
  const {dayStreak, streakState} = await import('./src/engine.ts')
  const done = 600000
  assert.equal(dayStreak({}, '2026-12-30'), 0)
  assert.equal(dayStreak({'2026-12-30': done}, '2026-12-30'), 1)
  assert.equal(dayStreak({'2026-12-28': done, '2026-12-29': done, '2026-12-30': 1000}, '2026-12-30'), 2)
  assert.equal(dayStreak({'2026-12-28': done, '2026-12-29': done, '2026-12-30': done}, '2026-12-30'), 3)
  assert.equal(dayStreak({'2026-12-27': done, '2026-12-29': 599999, '2026-12-30': done}, '2026-12-30'), 1)
  assert.equal(dayStreak({'2026-12-31': done, '2027-01-01': done}, '2027-01-01'), 2)
  // One missed day is frozen; a second in a row ends it.
  assert.deepEqual(streakState({'2026-12-28': done}, '2026-12-30'), {n: 1, freeze: false, frozen: true})
  assert.equal(dayStreak({'2026-12-27': done}, '2026-12-30'), 0)
  // The frozen day adds nothing, and the freeze returns after seven more goal days.
  const days = {'2026-12-01': done, '2026-12-03': done}
  assert.deepEqual(streakState(days, '2026-12-03'), {n: 2, freeze: false, frozen: false})
  for (let d = 4; d <= 9; d++) days['2026-12-0' + d] = done
  assert.deepEqual(streakState(days, '2026-12-10'), {n: 8, freeze: true, frozen: false})
  days['2026-12-11'] = done
  assert.deepEqual(streakState(days, '2026-12-11'), {n: 9, freeze: false, frozen: false})
  delete days['2026-12-11']
  assert.deepEqual(streakState(days, '2026-12-11'), {n: 8, freeze: false, frozen: true})
  days['2026-12-11'] = done
  assert.equal(dayStreak(days, '2026-12-14'), 0)
})

test('the curve through a key\'s speeds is a least-squares polynomial, and the learning rate is its slope at the end', async () => {
  const {fit, trend} = await import('./src/engine.ts')
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
  // Six points on a parabola are fitted exactly: 50 down to 45.5 and back up to 48.
  const parabola = [0, 1, 2, 3, 4, 5].map(i => 50 - 3 * i + .52 * i * i)
  parabola.forEach((v, i) => close(fit(parabola).at(i / 5), v))
  close(trend(parabola), -3 + 2 * .52 * 5)
  // Two points make a line; twelve on a cubic are fitted exactly too.
  close(fit([40, 46]).at(.5), 43)
  const cubic = Array.from({length: 12}, (_, i) => 40 + i - .2 * i * i + .015 * i ** 3)
  cubic.forEach((v, i) => close(fit(cubic).at(i / 11), v))
  // Noise around a rising line still reads as rising.
  assert.ok(trend([40, 43, 41, 45, 44, 47, 46, 49]) > 0)
})

test('a word remembers when it last came up, including records from before that was kept', async () => {
  const {seenAt} = await import('./src/engine.ts')
  const day = 86400000, now = 50 * day
  assert.equal(seenAt(nextReview({seen: 1, right: 0, attempts: 0, due: 0, level: 0}, true, 1234), now), 1234)
  assert.equal(seenAt({seen: 1, right: 0, attempts: 0, due: 0, level: 0}, now), 0)
  assert.equal(seenAt({seen: 1, right: 0, attempts: 1, due: now + 600000, level: 0}, now), now)
  assert.equal(seenAt({seen: 1, right: 1, attempts: 1, due: now - 5000, level: 1}, now), now - 5000)
  assert.equal(seenAt({seen: 1, right: 1, attempts: 1, due: now + day - 5000, level: 1}, now), now - 5000)
  assert.equal(seenAt({seen: 2, right: 2, attempts: 2, due: now + 3 * day, level: 2}, now), now)
  const made = {text: 'lean abjure', focus: 'l', quiz: ['abjure'], keys: []}
  assert.equal(finish(initial(), type(made.text), made, false, 777).reviews.abjure.at, 777)
})

test('every lesson has a vocabulary word, and its rarity follows the odds', () => {
  assert.deepEqual(odds, [.55, .325, .1125, .0125])
  assert.equal(odds.reduce((sum, share) => sum + share), 1)
  assert.deepEqual([0, .5499, .55, .8749, .875, .9874, .9875, .9999999999999999].map(tierFor), [0, 0, 1, 1, 2, 2, 3, 3])
  const word = (name, rarity) => ({name, rarity})
  const fresh = [word('s', 0), word('r', 1), word('d', 2), word('k', 3)], due = [word('missed', 1)]
  assert.equal(draw(.1, due, fresh, true).name, 's')
  assert.equal(draw(.6, due, fresh, true).name, 'missed')
  assert.equal(draw(.6, due, fresh, false).name, 'r')
  assert.equal(draw(.9, due, fresh, false).name, 'd')
  assert.equal(draw(.99, due, fresh, false).name, 'k')
  // A rarity with nothing left hands over to its nearest neighbor.
  assert.equal(draw(.99, [], fresh.slice(0, 3), false).name, 'd')
  assert.equal(draw(.1, due, [], false).name, 'missed')
  assert.equal(draw(.1, [], []), undefined)
  // The very first word is one in a krillion, whichever way the dice would have gone.
  const rarityOf = name => vocabulary.find(v => v.word === name).rarity
  const profile = initial(), firsts = new Set()
  for (let i = 0; i < 200; i++) firsts.add(lesson(profile).quiz[0])
  assert.ok(firsts.size > 5 && [...firsts].every(name => rarityOf(name) === 3))
  // From then on, over many lessons none goes without a word: mostly schooler, then rare, then the rest.
  const made = {text: 'lean', focus: 'l', quiz: [lesson(profile).quiz[0]], keys: []}
  profile.reviews = finish(profile, type(made.text), made, false).reviews
  profile.reviews[made.quiz[0]] = nextReview(profile.reviews[made.quiz[0]], true)
  const seen = [0, 0, 0, 0]
  let none = 0
  for (let i = 0; i < 3000; i++) {
    const [name] = lesson(profile).quiz
    if (!name) none++
    else seen[vocabulary.find(v => v.word === name).rarity]++
  }
  assert.equal(none, 0)
  assert.ok(Math.abs(seen[0] / 3000 - .55) < .04 && Math.abs(seen[1] / 3000 - .325) < .04, seen.join(' '))
  assert.ok(seen[2] > seen[3] && seen[1] > seen[2], seen.join(' '))
})

test('the share of the vocabulary filled counts learned words among those lessons teach', async () => {
  const {filled, random} = await import('./src/engine.ts')
  const pool = [{word: 'a', basic: false}, {word: 'b', basic: false}, {word: 'c', basic: false}, {word: 'd', basic: false}, {word: 'easy', basic: true}]
  const done = {seen: 1, right: 1, attempts: 1, due: 0, level: 1}, missed = {seen: 1, right: 0, attempts: 1, due: 9, level: 0}
  assert.deepEqual(filled({a: done, b: missed, easy: done}, pool), {done: 1, total: 4, percent: 25})
  assert.deepEqual(filled({}, []), {done: 0, total: 0, percent: 0})
  const rolls = Array.from({length: 2000}, random)
  assert.ok(rolls.every(r => r >= 0 && r < 1) && new Set(rolls).size > 1990)
})

test('the target speed is 60 wpm by default; a profile on the old default moves up once', async () => {
  const {paced} = await import('./src/engine.ts')
  assert.equal(initial().settings.target, 60)
  const {pace, ...before} = initial().settings, old = {...initial(), settings: {...before, target: 45}}
  const moved = paced(old)
  assert.equal(moved.settings.target, 60)
  assert.equal(paced({...old, settings: {...before, target: 70}}).settings.target, 70)
  assert.equal(paced({...moved, settings: {...moved.settings, target: 45}}).settings.target, 45)
})

test('the vocabulary word can land anywhere in a lesson, first and last included', () => {
  const profile = initial()
  const places = new Set()
  let first = false, last = false
  for (let i = 0; i < 600; i++) {
    const made = lesson(profile), words = made.text.split(' '), at = words.indexOf(made.quiz[0])
    assert.ok(at >= 0)
    places.add(at)
    first ||= at === 0
    last ||= at === words.length - 1
  }
  assert.ok(first && last && places.size > 12, [...places].join(' '))
})
