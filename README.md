<p align="center">
<p align="center">
   <img width="170" height="170" src="public/icon-512.png" alt="Verbatim's mascot: a keyboard with legs, drawn in crayon">
  </p>
  <h1 align="center"><b>Verbatim</b></h1>
  <p align="center">
  ✶ A typing tutor that teaches me a new word while I practice ✶
    <br />
  </p>
</p>

![Practice screen](docs/practice.png)

I practice typing on [keybr](https://www.keybr.com/) and love how it looks, so I built my own version of it: the same practice screen, plus the things I kept wishing it had. A daily goal I can't cheat, a streak, a typing test that behaves like Monkeytype, and a vocabulary word slipped into the lesson so I pick up new words while my fingers are busy.

It's a single-user site. Only I can sign in, and it keeps one profile.

## How practice works

You start with six letters, `E N I A R L`, and every lesson is made of real, common English words that use only the letters you've unlocked. The rest of the alphabet arrives one letter at a time.

Speed is measured the usual way, five characters to a word, over the time you were actually typing:

$$
\text{wpm} = \frac{c / 5}{t / 60}
$$

where $c$ is the number of correct characters and $t$ is active seconds. Pauses longer than five seconds don't count as typing.

Each letter also gets its own speed, taken from the gap between a clean keystroke and the next one. After a lesson, a letter's running speed $r$ moves toward what it just did, $\ell$:

$$
r \leftarrow w\,\ell + (1 - w)\,r, \qquad w = \min\left(0.7,\ \tfrac{n}{8}\right)
$$

with $n$ the number of timed hits in that lesson, so a lesson where the letter barely appeared barely moves it.

A letter is **solid** once it has at least ten timed hits, $r$ is at or above the target speed (60 wpm by default) and its recent accuracy is at least 95%. Then:

- The lesson leans on the weakest letter that isn't solid. About every third word contains it.
- The next letter unlocks only when every unlocked letter is solid.
- If a letter I'd already learned slips, practice drops back to it until it recovers.

> **Why the key tiles change color:**
> each tile blends from red to green by how close that letter's speed is to the target, $r / \text{target}$. The blend is done in OKLab, which reproduces the colors of keybr's tiles exactly.

Hovering a letter shows its history, with a least-squares curve fitted through its speed lesson by lesson: a line for a few lessons, a parabola from five, a cubic from ten. The "learning rate" is that curve's slope at the latest lesson.

## Vocabulary

Every lesson carries one vocabulary word, mixed in among the others, and when the lesson ends I'm asked what it means. How rare the word is decides how often it shows up:

| Rarity | Chance per lesson |
| --- | --- |
| Schooler | 55% |
| Rare | 32.5% |
| Deep cut | 11.25% |
| One in a krillion | 1.25% |

The very first word is the exception: it's always one in a krillion.

![Vocabulary quiz](docs/quiz.png)

Rarity isn't a judgment call. For an ordinary word it's the share of 220,000 people who recognized it in a [published study](https://doi.org/10.3758/s13428-018-1077-9): 80% or more is a schooler, 55% is rare, 30% is a deep cut, and anything below that is one in a krillion. Names, which the study leaves out, go by how often they appear on Wikipedia.

A word I answer correctly is learned and never asked again. A word I miss, or admit I don't know, comes back ten minutes later and keeps coming back until I get it right. Every draw uses the browser's cryptographic random source.

There are 3,560 words, none of them written by hand. They come from Wikipedia's vital articles, the curated GRE and SAT lists, A.Word.A.Day, and 75 free books by writers from Chesterton to Woolf; words nearly everyone knows are left out, and a small language model writes each meaning, example and set of wrong answers from the sourced context. The pipeline is in `scripts/vocab`.

## Daily goal and streak

The goal is ten minutes of active typing a day. Reaching it keeps the streak going. One missed day is forgiven by a freeze, which comes back after seven more goal days; a second miss before then ends the streak.

There's also one public endpoint, so other things (a widget, a script, a friend) can check on me without seeing anything else:

```
GET /api/today  ->  {"complete": true}
```

It answers only whether today's ten minutes are done. No times, scores, words or history.

## The typing test

Lessons stop on a wrong key, like keybr. The timed test doesn't: wrong letters go in red, Space in the middle of a word skips to the next one, extra letters pile up at the end of a word, and Backspace goes back to fix things. Words left with mistakes get underlined.

## How it's built

- **Front end:** React, TypeScript and Tailwind, built with Vite. The practice logic lives in `src/engine.ts` with no UI in it, which is why it's easy to test.
- **Server:** a small JSON API with no dependencies, in `app.mjs`. On my laptop it runs as one Node file, `server.mjs`, which also serves the built site and keeps the profile in SQLite through Node's built-in `node:sqlite`. On [verbatim.day](https://verbatim.day) the same API runs as a single Vercel function and keeps the profile in Supabase.
- **Sign-in:** Google, through a Supabase project's Auth. The server redeems the sign-in itself with PKCE, checks the address against the one allowed owner, and then issues its own session cookie.
- **Icons:** drawn in code. `scripts/icons.mjs` turns hand-placed SVG strokes into crayon with a displacement-and-grain filter and renders them into one sprite.
- **Words:** `scripts/corpus.mjs` builds the 9,000-word practice list from a frequency ranking, filtered against an English dictionary.

> **Big learning:**
> the whole profile is one JSON document, saved with a version number. If two tabs try to save over each other, the second one is refused instead of quietly winning. That one rule removed a whole class of "where did my progress go" bugs.

## Running it

You need Node 25 or later.

```sh
npm install
npm run build
npm run local     # http://localhost:4178, no sign-in, its own local database
npm test
```

To host it, either deploy the repository to Vercel with a Supabase project for sign-in and storage, or run `npm start` on a machine of your own behind an HTTPS proxy. [HOSTING.md](HOSTING.md) has both.

## Credits

The practice screen's layout, colors and keyboard are modeled on [keybr.com](https://www.keybr.com/), which is the reason this exists. The typing test borrows its manners from [Monkeytype](https://monkeytype.com/). Fonts are Ubuntu Mono, Open Sans and Crimson Pro; their licenses, and the word list's, are in `public/`.
