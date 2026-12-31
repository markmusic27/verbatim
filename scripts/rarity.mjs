// Builds src/rarity.json, the rarity of the words written into the app. The sourced vocabulary gets
// its own in scripts/vocab/5-build.mjs; both rank words with scripts/vocab/frequency.mjs.
import {writeFileSync} from 'node:fs'
import {own} from '../src/content.ts'
import {tier, tiers} from './vocab/frequency.mjs'

const rarity = Object.fromEntries(own.map(v => [v.word, tier(v.word)]))
writeFileSync('src/rarity.json', JSON.stringify(rarity))
console.log([0, 1, 2, 3].map(t => Object.values(rarity).filter(x => x === t).length).join(' / '), tiers.join(' / '))
