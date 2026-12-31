// Step 4: every kept entry goes through all the checks again, plus the ones that need the whole set.
// No model. Reads entries.jsonl and known.jsonl. Writes checked.jsonl, and to be read:
//   sample.md (50 entries drawn at random), rejected.md (every reject, with why) and doubts.md (examples that
//   share no word with their article's opening; kept)
import {randomInt} from 'node:crypto'
import {existsSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {anchored, faults} from './check.mjs'
import {count, path, prevalence, readRows, root, writeRows, writeWhole} from './lib.mjs'

// American spelling, as in the practice words (scripts/corpus.mjs): the sources and the model mix both.
const british = JSON.parse(readFileSync(join(root, 'node_modules/american-british-english-translator/data/british_spellings.json'), 'utf8'))
// Americans write these the same way.
const shared = /^(?:dialogues?|monologues?|epilogues?|prologues?|travelogues?|buses|gaug\w+|archaeo\w+|aesthet\w+|exorcis\w+|woolly|fillets?|sheikhs?|analyses|cancellation|gases|discs?|axe)$/
const american = text => text.replace(/[A-Za-z]+/g, word => {
  const small = word.toLowerCase(), to = !shared.test(small) && Object.hasOwn(british, small) ? british[small] : undefined
  return !to ? word : word[0] === small[0] ? to : to[0].toUpperCase() + to.slice(1)
})

const study = prevalence(), context = new Map(readRows('known.jsonl').map(r => [r.word, r]))
const rejects = existsSync(path('rejects.jsonl')) ? readRows('rejects.jsonl') : [], kept = new Map(), meanings = new Map()
for (const entry of readRows('entries.jsonl')) {
  const source = context.get(entry.word)
  if (!source) continue // left out since, as trivial or a Latin group name
  const why = faults(entry, source)
  // A word answers one quiz only if no other word has the very same meaning.
  const twin = meanings.get(entry.meaning.toLowerCase())
  if (twin && twin !== entry.word) why.push(`same meaning as ${twin}`)
  if (why.length) { rejects.push({...entry, why}); continue }
  meanings.set(entry.meaning.toLowerCase(), entry.word)
  // A name keeps its own spelling.
  const word = source.kind === 'p' ? entry.word : american(entry.word)
  // The study knows only American spellings, so "metre" slipped past step 2c.
  if (word !== entry.word && study.get(word) >= .95) continue
  kept.set(word, {...source, word, meaning: american(entry.meaning), example: american(entry.example), wrong: entry.wrong.map(american)})
}
const rows = [...kept.values()]
writeRows('checked.jsonl', rows)

const left = rows.slice(), sample = []
while (sample.length < 50 && left.length) sample.push(left.splice(randomInt(left.length), 1)[0])
writeWhole(path('sample.md'), `# ${sample.length} entries drawn at random, of ${rows.length}\n\n` + sample.map(e =>
  `**${e.word}** (${{n: 'noun', a: 'adjective', v: 'verb', p: 'name'}[e.kind]}${e.archaic ? ', archaic' : ''}, ${e.topic}): ${e.meaning}\n\n- *${e.example}*\n- Wrong: ${e.wrong.join(' / ')}\n- Source: ${e.about}. ${e.setting}\n`).join('\n'))
writeWhole(path('rejected.md'), `# ${rejects.length} rejected\n\n` + rejects.map(r => `- **${r.word}**: ${r.why.join('; ')}${r.meaning ? ` (${r.meaning} | ${r.example} | ${r.wrong?.join(' / ')})` : ''}`).join('\n') + '\n')
const doubts = rows.filter(r => r.source === 'vital' && !anchored(r, r)) // a quotation is one line, too short to hold anyone to
writeWhole(path('doubts.md'), `# ${doubts.length} examples to glance at\n\n` + doubts.map(r => `- **${r.word}** (${r.meaning}): ${r.example}`).join('\n') + '\n')
console.log(`${doubts.length} examples share no word with their article (doubts.md)`)
console.log(`${rows.length} pass, ${rejects.length} rejected`, count(rejects.flatMap(r => r.why), w => w.replace(/:.*/s, '')))
