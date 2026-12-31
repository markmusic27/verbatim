import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, realpathSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { extname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'

const profileLimit = 8 * 1024 * 1024
const cookieName = '__Host-verbatim'
const oauthCookie = '__Host-verbatim-oauth'
const lifetime = 60 * 86400
const signinWindow = 600
const compress = promisify(brotliCompress)
const digest = token => createHash('sha256').update(token).digest('hex')
const random = () => randomBytes(32).toString('base64url')
const authPaths = ['/api/auth/google', '/api/auth/callback']

function productionConfig(origin, supabase, owners) {
  const url = URL.parse(origin)
  if (url?.protocol !== 'https:' || ![url.origin, `${url.origin}/`].includes(origin)) {
    throw new Error('APP_ORIGIN must be the public HTTPS origin, without a path.')
  }
  // Google sign-in goes through a Supabase project's Auth (the one the course sites share), so this
  // server holds no Google client or secret: only the project's address and its publishable key.
  const base = typeof supabase?.url === 'string' ? URL.parse(supabase.url.trim()) : null
  const key = typeof supabase?.key === 'string' ? supabase.key.trim() : ''
  if (!base || !/^https?:$/.test(base.protocol) || !key) {
    throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from the Supabase project that handles sign-in.')
  }
  const list = (typeof owners === 'string' ? owners.split(',') : Array.isArray(owners) ? owners : [])
    .map(owner => String(owner).trim().toLowerCase()).filter(Boolean)
  if (!list.length || !list.every(owner => /^[^\s@,]+@[^\s@,]+$/.test(owner))) {
    throw new Error('Set OWNER_EMAIL to the Google address allowed to sign in (several may be separated by commas).')
  }
  return { url, auth: base.origin + '/auth/v1', key, owners: list }
}

function allowedRequest(req, production) {
  const { host, origin } = req.headers
  if (production) {
    if (host !== production.url.host || req.headers['x-forwarded-proto'] !== 'https') return false
  } else if (req.socket.remoteAddress !== '127.0.0.1' || !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) {
    return false
  }
  const path = req.url.split('?')[0]
  if (req.method === 'GET' && path === '/api/today') return true
  // Sign-in routes are top-level navigations (the callback comes back from Supabase); the route allows only GET.
  if (authPaths.includes(path)) return true
  const expected = production ? production.url.origin : `http://${host}`
  if (origin !== undefined || !['GET', 'HEAD'].includes(req.method)) return origin === expected
  return true
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function json(res, value) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(value))
}

function redirect(res, location) {
  res.statusCode = 302
  res.setHeader('Location', location)
  res.end()
}

function addCookie(res, cookie) {
  res.setHeader('Set-Cookie', [...[res.getHeader('Set-Cookie') ?? []].flat(), cookie])
}

const readCookie = (req, name) =>
  req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1)

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

async function readObject(req, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'])) fail(415, 'Expected JSON')
  if (Number(req.headers['content-length']) > limit) fail(413, 'Request too large')
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) fail(413, 'Request too large')
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch { fail(400, 'Invalid JSON') }
  if (!isObject(body)) fail(400, 'Expected an object')
  return body
}

const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json',
}))

const assets = new Map()

async function serveStatic(req, res, path, root) {
  if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed')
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
  const br = entry.br && /\bbr\b/.test(req.headers['accept-encoding'] ?? '')
  const contents = br ? entry.br : entry.raw
  if (entry.br) res.setHeader('Vary', 'Accept-Encoding')
  if (br) res.setHeader('Content-Encoding', 'br')
  res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
  res.setHeader('Content-Type', type)
  res.setHeader('Content-Length', contents.length)
  res.end(req.method === 'HEAD' ? undefined : contents)
}

// Shown in the tab that sign-in opened when the page asked to sign in again; no script, so the CSP holds.
const signedInPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Signed in to Verbatim</title><body style="font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem">
<p>You are signed in. You can close this tab and go back to Verbatim, which will save what was waiting.</p></body></html>`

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
  const db = new DatabaseSync(join(directory, local ? 'local.sqlite' : 'owner.sqlite'))
  db.exec(`CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, data TEXT);
           INSERT OR IGNORE INTO profile VALUES (1, 0, NULL);`)
  const read = db.prepare('SELECT version, data FROM profile WHERE id=1')
  const save = db.prepare('UPDATE profile SET data=?, version=version+1 WHERE id=1 AND version=?')
  // The unauthenticated route never serializes the profile or accepts a date from a caller.
  function publicStatus(data) {
    let calendar
    try { calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: data?.settings?.zone ?? 'UTC', year:'numeric', month:'2-digit', day:'2-digit' }) }
    catch { return () => false }
    const days = data?.days ?? {}
    return () => Number.isFinite(days[calendar.format()]) && days[calendar.format()] >= 600_000
  }
  let complete = publicStatus(JSON.parse(read.get().data))

  // One owner, one process. Bound sessions and pending sign-ins globally, not by spoofable IP.
  // Sessions are stored as hashes, so a restart or deploy doesn't sign the owner out mid-practice.
  db.exec('CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)')
  db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now())
  const findSession = db.prepare('SELECT 1 FROM sessions WHERE hash = ? AND expires > ?')
  const addSession = db.prepare('INSERT INTO sessions VALUES (?, ?)')
  const dropSession = db.prepare('DELETE FROM sessions WHERE hash = ?')
  const trimSessions = db.prepare('DELETE FROM sessions WHERE hash NOT IN (SELECT hash FROM sessions ORDER BY expires DESC LIMIT 31)')
  function createSession(res) {
    const token = random()
    trimSessions.run()
    addSession.run(digest(token), Date.now() + lifetime * 1000)
    addCookie(res, `${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${lifetime}`)
  }

  // Each started sign-in is remembered (by the hash of its PKCE verifier) until it is used once or
  // expires, so a captured callback URL and cookie cannot be replayed. Memory only: a restart just
  // means retrying.
  const pending = new Map()
  function remember(verifier) {
    const now = Date.now()
    for (const [key, expires] of pending) if (expires <= now) pending.delete(key)
    if (pending.size >= 32) pending.delete(pending.keys().next().value)
    pending.set(digest(verifier), now + signinWindow * 1000)
  }
  function claim(verifier) {
    const expires = pending.get(digest(verifier))
    pending.delete(digest(verifier))
    return expires > Date.now()
  }

  // Supabase's PKCE flow: it sends the browser to Google and back to our callback with a one-time
  // code, which only the verifier in this browser's cookie can redeem. That binding is what stops a
  // forged or cross-site callback, so no separate state value is needed.
  function beginSignIn(res, query) {
    const verifier = random()
    remember(verifier)
    // Lax, not Strict: the callback arrives as a cross-site top-level navigation.
    addCookie(res, `${oauthCookie}=${verifier}.${query.get('return') === 'close' ? 1 : 0}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${signinWindow}`)
    const target = new URL(production.auth + '/authorize')
    for (const [key, value] of Object.entries({
      provider: 'google', redirect_to: `${production.url.origin}/api/auth/callback`,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256',
      prompt: 'select_account',
    })) target.searchParams.set(key, value)
    redirect(res, target.href)
  }

  // Redeems the code at Supabase and resolves to the signed-in user, or undefined. The Supabase
  // session that comes with it is not kept: this server issues its own. Never logs codes, tokens or
  // addresses.
  async function exchange(code, verifier) {
    try {
      const response = await fetch(production.auth + '/token?grant_type=pkce', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { accept: 'application/json', 'content-type': 'application/json', apikey: production.key },
        body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
      })
      if (!response.ok) return
      return (await response.json()).user
    } catch {}
  }

  async function finishSignIn(req, res, query) {
    addCookie(res, `${oauthCookie}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`)
    const [verifier, close] = readCookie(req, oauthCookie)?.split('.') ?? []
    const code = query.get('code')
    // The shared project turns away addresses that are not on its own list before we see a code.
    if (query.has('error')) return redirect(res, /denied/i.test(query.get('error_description') ?? '') ? '/?signin=denied' : '/?signin=failed')
    if (!code || !verifier || !claim(verifier)) return redirect(res, '/?signin=failed')
    // The user record came straight from Supabase over TLS in exchange for the one-time code and
    // our verifier. It must be a Google identity with a confirmed address.
    const user = await exchange(code, verifier)
    const valid = isObject(user) && typeof user.email === 'string'
      && typeof user.email_confirmed_at === 'string' && user.email_confirmed_at !== ''
      && isObject(user.app_metadata) && user.app_metadata.provider === 'google'
    if (!valid) return redirect(res, '/?signin=failed')
    // The same answer for every other account, so a stranger learns nothing about who is allowed.
    if (!production.owners.includes(user.email.toLowerCase())) return redirect(res, '/?signin=denied')
    createSession(res)
    if (close !== '1') return redirect(res, '/')
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(signedInPage)
  }

  async function route(req, res) {
    if (!allowedRequest(req, production)) fail(403, 'Forbidden')
    let path
    try { path = decodeURIComponent(req.url.split('?')[0]) } catch { fail(400, 'Invalid path') }
    if (!path.startsWith('/') || /[\\\0]|\/\.|\/\//.test(path)) fail(404, 'Not found')
    if (path !== '/api' && !path.startsWith('/api/')) {
      if (!root) fail(404, 'Build dist or use Vite for development')
      return serveStatic(req, res, path, root)
    }
    if (req.method === 'GET' && path === '/api/today') {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
      return json(res, { complete: complete() })
    }
    // Before the same-site guard: the redirect back is a cross-site navigation without Origin.
    if (authPaths.includes(path)) {
      if (req.method !== 'GET') {
        res.setHeader('Allow', 'GET')
        fail(405, 'Method not allowed')
      }
      if (local) return redirect(res, '/')
      const query = new URL(req.url, 'http://x').searchParams
      return path === authPaths[0] ? beginSignIn(res, query) : finishSignIn(req, res, query)
    }
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin' && site !== 'none') fail(403, 'Forbidden')
    const token = readCookie(req, cookieName)
    const authenticated = () => local || (token !== undefined && findSession.get(digest(token), Date.now()) !== undefined)
    const action = `${req.method} ${path}`
    if (action === 'GET /api/session') return json(res, { authenticated: authenticated(), local })
    if (action === 'POST /api/logout') {
      if (token !== undefined) dropSession.run(digest(token))
      if (!local) res.setHeader('Set-Cookie', `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`)
      return json(res, { authenticated: local, local })
    }
    if (path !== '/api/state') fail(404, 'Not found')
    if (!authenticated()) fail(401, 'Sign in required')
    if (req.method === 'GET') {
      const { version, data } = read.get()
      return json(res, { version, data: JSON.parse(data) })
    }
    if (req.method !== 'PUT') fail(405, 'Method not allowed')
    const { version, data } = await readObject(req, profileLimit + 1024)
    if (!authenticated()) fail(401, 'Sign in required')
    if (!Number.isSafeInteger(version) || version < 0 || !isObject(data)) fail(400, 'Invalid version or data')
    let text
    try { text = JSON.stringify(data) } catch { fail(400, 'Profile too deeply nested') }
    if (Buffer.byteLength(text) > profileLimit) fail(413, 'Profile too large')
    if (!save.run(text, version).changes) fail(409, 'Profile changed; reload before saving')
    complete = publicStatus(data)
    return json(res, { version: version + 1 })
  }

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
    route(req, res).catch(error => {
      if (res.destroyed) return
      const missing = ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)
      res.statusCode = error.status ?? (missing ? 404 : 500)
      json(res, { error: error.status ? error.message : missing ? 'Not found' : 'Server error' })
    })
  })
  server.on('close', () => db.close())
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
