// Step 4: every kept entry goes through all the checks again, plus the ones that need the whole set.
// No model. Reads entries.jsonl and known.jsonl. Writes checked.jsonl, and for Mark to read:
//   sample.md (50 entries drawn at random), rejected.md (every reject, with why) and doubts.md (examples that
//   share no word with their article's opening; kept)
import {randomInt} from 'node:crypto'
import {existsSync} from 'node:fs'
import {anchored, faults} from './check.mjs'
import {count, path, readRows, writeRows, writeWhole} from './lib.mjs'

const context = new Map(readRows('known.jsonl').map(r => [r.word, r]))
const rejects = existsSync(path('rejects.jsonl')) ? readRows('rejects.jsonl') : [], kept = new Map(), meanings = new Map()
for (const entry of readRows('entries.jsonl')) {
  const source = context.get(entry.word), why = source ? faults(entry, source) : ['no longer in known.jsonl']
  // A word answers one quiz only if no other word has the very same meaning.
  const twin = meanings.get(entry.meaning.toLowerCase())
  if (twin && twin !== entry.word) why.push(`same meaning as ${twin}`)
  if (why.length) { rejects.push({...entry, why}); continue }
  meanings.set(entry.meaning.toLowerCase(), entry.word)
  kept.set(entry.word, {...source, ...entry})
}
const rows = [...kept.values()]
writeRows('checked.jsonl', rows)

const left = rows.slice(), sample = []
while (sample.length < 50 && left.length) sample.push(left.splice(randomInt(left.length), 1)[0])
writeWhole(path('sample.md'), `# ${sample.length} entries drawn at random, of ${rows.length}\n\n` + sample.map(e =>
  `**${e.word}** (${{n: 'noun', a: 'adjective', v: 'verb', p: 'name'}[e.kind]}${e.archaic ? ', archaic' : ''}, ${e.topic}): ${e.meaning}\n\n- *${e.example}*\n- Wrong: ${e.wrong.join(' / ')}\n- Source: ${e.about}. ${e.setting}\n`).join('\n'))
writeWhole(path('rejected.md'), `# ${rejects.length} rejected\n\n` + rejects.map(r => `- **${r.word}**: ${r.why.join('; ')}${r.meaning ? ` (${r.meaning} | ${r.example} | ${r.wrong?.join(' / ')})` : ''}`).join('\n') + '\n')
const doubts = rows.filter(r => !anchored(r, r))
writeWhole(path('doubts.md'), `# ${doubts.length} examples to glance at\n\n` + doubts.map(r => `- **${r.word}** (${r.meaning}): ${r.example}`).join('\n') + '\n')
console.log(`${doubts.length} examples share no word with their article (doubts.md)`)
console.log(`${rows.length} pass, ${rejects.length} rejected`, count(rejects.flatMap(r => r.why), w => w.replace(/:.*/s, '')))
