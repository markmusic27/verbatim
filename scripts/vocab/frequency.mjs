// How rare a word is, from where it (or an inflected form of it) ranks in a 225,000-word list ordered by
// frequency on Wikipedia.
//   0 schooler: among the 35,000 most common   1 rare: up to rank 90,000
//   2 deep cut: anywhere further down the list  3 one in a krillion: not in the list at all
import {words} from 'popular-english-words'

const ranks = new Map(words.getMostPopular(2_000_000).map((word, i) => [word, i + 1]))
const forms = w => [w, w + 's', w + 'es', w + 'd', w + 'ed', w + 'ing', w + 'ly',
  ...(w.endsWith('e') ? [w.slice(0, -1) + 'ing', w.slice(0, -1) + 'ed'] : []),
  ...(w.endsWith('y') ? [w.slice(0, -1) + 'ies', w.slice(0, -1) + 'ied'] : [])]
export const rank = word => Math.min(...forms(word.toLowerCase()).map(form => ranks.get(form) ?? Infinity))
export const tier = word => { const best = rank(word); return best <= 35_000 ? 0 : best <= 90_000 ? 1 : best < Infinity ? 2 : 3 }
export const tiers = ['schooler', 'rare', 'deep cut', 'one in a krillion']
