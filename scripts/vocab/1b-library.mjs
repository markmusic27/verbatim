// Step 1b: books from Project Gutenberg, for the words good prose reaches for. C. S. Lewis leads, but nearly
// all of his books are still in copyright; the rest are the writers who shaped him and others whose books are free. Downloads into data/vocab/raw/authors/<writer>-<number>.txt.
import {existsSync, mkdirSync} from 'node:fs'
import {get, path, pool, writeWhole} from './lib.mjs'

export const library = {
  'C. S. Lewis': [2003, 70106], 'G. K. Chesterton': [130, 470, 65688, 8092, 1695], 'George MacDonald': [325, 1640, 9057, 9393],
  'Samuel Johnson': [652, 11397, 5430, 2064], 'John Milton': [26, 608], 'Ralph Waldo Emerson': [2944, 2945, 6312, 39827],
  'Henry David Thoreau': [205, 4232, 9846], 'William James': [621, 5116, 26659, 16287], 'Bertrand Russell': [5827, 25447, 77894, 55610],
  'Virginia Woolf': [64457, 71865, 1245, 144], 'Oscar Wilde': [174, 887, 921, 1017], 'Samuel Butler': [1906, 2084, 6173],
  'Mary Shelley': [84, 18247], 'Charles Darwin': [944, 1228, 2300], 'H. G. Wells': [35, 36, 6424, 718, 1047], 'Henry Adams': [2044, 4584],
  'Herman Melville': [2701, 21816, 15859, 10712], 'Joseph Conrad': [219, 5658, 2021, 974, 1058], 'Edith Wharton': [541, 284, 11052, 4517],
  'Henry James': [2833, 2834, 432, 209], 'F. Scott Fitzgerald': [64317, 805, 9830],
}
export const shelf = (writer, id) => path('raw', 'authors', `${writer.replace(/\W+/g, '-').toLowerCase()}-${id}.txt`)
if (import.meta.main) {
  mkdirSync(path('raw', 'authors'), {recursive: true})
  const books = Object.entries(library).flatMap(([writer, ids]) => ids.map(id => [writer, id])).filter(([w, id]) => !existsSync(shelf(w, id)))
  await pool(books, 3, async ([writer, id]) => {
    writeWhole(shelf(writer, id), await (await get(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`)).text())
    await new Promise(done => setTimeout(done, 300))
  })
  console.log(`${Object.values(library).flat().length} books by ${Object.keys(library).length} writers on the shelf`)
}
