import { mkdirSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import { createApp, fail, productionConfig } from './app.mjs'

const compress = promisify(brotliCompress)

const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
}))

const assets = new Map()

async function serveStatic(request, path, root) {
  if (!['GET', 'HEAD'].includes(request.method)) fail(405, 'Method not allowed')
  if (path === '/') path = '/index.html'
  const type = types.get(extname(path))
  if (!type) fail(404, 'Not found')
  const file = await realpath(join(root, path))
  if (!file.startsWith(root + sep)) fail(404, 'Not found')
  const hashed = /^\/assets\/[^/]+-[\w-]{8,}\.\w+$/.test(path)
  // Hashed build files never change, so keep them (and a Brotli copy of the text ones) in memory.
  let entry = hashed ? assets.get(file) : undefined
  if (!entry) {
    const raw = await readFile(file)
    const text = /^text\/|json|svg/.test(type) && raw.length > 1024
    entry = { raw, br: text ? await compress(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: hashed ? 11 : 5 } }) : null }
    if (hashed) assets.set(file, entry)
  }
  const br = entry.br && /\bbr\b/.test(request.headers['accept-encoding'] ?? '')
  const contents = br ? entry.br : entry.raw
  return {
    status: 200, body: request.method === 'HEAD' ? undefined : contents,
    headers: [
      ...(entry.br ? [['Vary', 'Accept-Encoding']] : []), ...(br ? [['Content-Encoding', 'br']] : []),
      ['Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache'],
      ['Content-Type', type], ['Content-Length', contents.length],
    ],
  }
}

// One owner, one process: the profile and the session hashes live in one SQLite file.
function sqliteStore(file) {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, data TEXT);
           INSERT OR IGNORE INTO profile VALUES (1, 0, NULL);
           CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);`)
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now())
  const read = db.prepare('SELECT version, data FROM profile WHERE id=1')
  const save = db.prepare('UPDATE profile SET data=?, version=version+1 WHERE id=1 AND version=?')
  const find = db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?')
  const add = db.prepare('INSERT INTO sessions VALUES (?, ?)')
  const drop = db.prepare('DELETE FROM sessions WHERE hash = ?')
  // Bound sessions globally, not by spoofable IP.
  const trim = db.prepare('DELETE FROM sessions WHERE hash NOT IN (SELECT hash FROM sessions ORDER BY expires DESC LIMIT 31)')
  return {
    read: () => read.get(),
    save: (text, version) => save.run(text, version).changes > 0,
    hasSession: hash => find.get(hash, Date.now()) !== undefined,
    addSession(hash, expires) { trim.run(); add.run(hash, expires) },
    dropSession: hash => { drop.run(hash) },
    close: () => db.close(),
  }
}

export function startServer({
  local = false, origin, owners, port = 4178, supabase,
  dataDir = join(homedir(), '.verbatim'), dist = join(import.meta.dirname, 'dist'),
} = {}) {
  const production = local ? null : productionConfig(origin, supabase, owners)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
  // Vite may be running its own dev server before the first build.
  let root
  try { root = realpathSync(dist) } catch (error) {
    if (!local || error.code !== 'ENOENT') throw new Error('Build dist with npm run build first.')
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const directory = realpathSync(dataDir)
  if (root && (directory === root || directory.startsWith(root + sep))) throw new Error('Keep DATA_DIR outside dist.')
  const store = sqliteStore(join(directory, local ? 'local.sqlite' : 'owner.sqlite'))
  const handle = createApp({
    production, store,
    serve: (request, path) => root ? serveStatic(request, path, root) : fail(404, 'Build dist or use Vite for development'),
  })

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (req, res) => {
    const answer = await handle({
      method: req.method, url: req.url, headers: req.headers, remote: req.socket.remoteAddress,
      async body(limit) {
        let size = 0
        const chunks = []
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length
          if (size > limit) fail(413, 'Request too large')
          chunks.push(chunk)
        }
        return Buffer.concat(chunks)
      },
    })
    if (res.destroyed) return
    res.statusCode = answer.status
    for (const [name, value] of answer.headers) {
      res.setHeader(name, name === 'Set-Cookie' ? [...[res.getHeader(name) ?? []].flat(), value] : value)
    }
    res.end(answer.body)
  })
  server.on('close', () => store.close())
  return server.listen(port, '127.0.0.1')
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    if (args.length && (args.length !== 1 || args[0] !== '--local')) throw new Error('Usage: node server.mjs [--local]')
    const local = args[0] === '--local'
    const { PORT = '4178', APP_ORIGIN, DATA_DIR, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, OWNER_EMAIL } = process.env
    if (!/^[1-9]\d{0,4}$/.test(PORT)) throw new Error('Invalid PORT')
    process.umask(0o077)
    startServer({
      local, origin: APP_ORIGIN, dataDir: DATA_DIR, port: Number(PORT), owners: OWNER_EMAIL,
      supabase: { url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY },
    }).on('listening', () => console.log(`Listening on 127.0.0.1:${PORT} (${local ? 'local, no login' : 'HTTPS proxy required'})`))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
