// The API, apart from where it runs and where it keeps things. `server.mjs` runs it as one Node
// process with a SQLite file; `hosted.mjs` runs it as a Vercel function with a Supabase table.
//
// A request is { method, url, headers (lowercase keys), remote, body(limit) -> Promise<Buffer> } and
// the answer is { status, headers: [[name, value]], body }. A store is { read, save, hasSession,
// addSession, dropSession }, each of which may be async.
import { createHash, randomBytes } from 'node:crypto'

const cookieName = '__Host-verbatim'
const oauthCookie = '__Host-verbatim-oauth'
const lifetime = 60 * 86400
const signinWindow = 600
const digest = token => createHash('sha256').update(token).digest('hex')
const random = () => randomBytes(32).toString('base64url')
const authPaths = ['/api/auth/google', '/api/auth/callback']
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function productionConfig(origin, supabase, owners) {
  const url = typeof origin === 'string' ? URL.parse(origin) : null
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
  return { url, base: base.origin, auth: base.origin + '/auth/v1', key, owners: list }
}

export function fail(status, message, headers = []) {
  throw Object.assign(new Error(message), { status, headers })
}

const json = (value, headers = []) =>
  ({ status: 200, headers: [['Content-Type', 'application/json; charset=utf-8'], ...headers], body: JSON.stringify(value) })
const redirect = location => ({ status: 302, headers: [['Location', location]] })

const readCookie = (request, name) =>
  request.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1)

// Shown in the tab that sign-in opened when the page asked to sign in again; no script, so the CSP holds.
const signedInPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Signed in to Verbatim</title><body style="font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1rem">
<p>You are signed in. You can close this tab and go back to Verbatim, which will save what was waiting.</p></body></html>`

export const securityHeaders = [
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'no-referrer'],
  ['Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org https://thumb.wikimedia.org"],
]

// The unauthenticated route never serializes the profile or accepts a date from a caller.
function goalMet(data) {
  let calendar
  try { calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: data?.settings?.zone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }) }
  catch { return false }
  const spent = data?.days?.[calendar.format()]
  return Number.isFinite(spent) && spent >= 600_000
}

// `production` is null for local use without login. `serve` answers everything outside /api (a host
// that serves the built files itself leaves it out). `oneProcess` says every request reaches this
// same process, so started sign-ins can be remembered in memory. `limit` caps a saved profile.
export function createApp({ production = null, store, serve, oneProcess = true, limit = 8 * 1024 * 1024 }) {
  const local = !production

  function allowed(request) {
    const { host, origin } = request.headers
    if (production) {
      if (host !== production.url.host || request.headers['x-forwarded-proto'] !== 'https') return false
    } else if (request.remote !== '127.0.0.1' || !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) {
      return false
    }
    const path = request.url.split('?')[0]
    if (request.method === 'GET' && path === '/api/today') return true
    // Sign-in routes are top-level navigations (the callback comes back from Supabase); the route allows only GET.
    if (authPaths.includes(path)) return true
    const expected = production ? production.url.origin : `http://${host}`
    if (origin !== undefined || !['GET', 'HEAD'].includes(request.method)) return origin === expected
    return true
  }

  async function readObject(request) {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'])) fail(415, 'Expected JSON')
    if (Number(request.headers['content-length']) > limit + 1024) fail(413, 'Request too large')
    const bytes = await request.body(limit + 1024)
    let body
    try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { fail(400, 'Invalid JSON') }
    if (!isObject(body)) fail(400, 'Expected an object')
    return body
  }

  // Sessions are stored as hashes, so a restart or deploy doesn't sign the owner out mid-practice.
  async function createSession(cookies) {
    const token = random()
    await store.addSession(digest(token), Date.now() + lifetime * 1000)
    cookies.push(`${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${lifetime}`)
  }

  // With one process, each started sign-in is remembered (by the hash of its PKCE verifier) until it
  // is used once or expires, so a captured callback URL and cookie cannot be replayed. Memory only: a
  // restart just means retrying. Across many short-lived instances there is no shared memory, and
  // Supabase itself redeems each code only once.
  const pending = oneProcess ? new Map() : null
  function remember(verifier) {
    if (!pending) return
    const now = Date.now()
    for (const [key, expires] of pending) if (expires <= now) pending.delete(key)
    if (pending.size >= 32) pending.delete(pending.keys().next().value)
    pending.set(digest(verifier), now + signinWindow * 1000)
  }
  function claim(verifier) {
    if (!pending) return true
    const expires = pending.get(digest(verifier))
    pending.delete(digest(verifier))
    return expires > Date.now()
  }

  // Supabase's PKCE flow: it sends the browser to Google and back to our callback with a one-time
  // code, which only the verifier in this browser's cookie can redeem. That binding is what stops a
  // forged or cross-site callback, so no separate state value is needed.
  function beginSignIn(query, cookies) {
    const verifier = random()
    remember(verifier)
    // Lax, not Strict: the callback arrives as a cross-site top-level navigation.
    cookies.push(`${oauthCookie}=${verifier}.${query.get('return') === 'close' ? 1 : 0}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${signinWindow}`)
    const target = new URL(production.auth + '/authorize')
    for (const [key, value] of Object.entries({
      provider: 'google', redirect_to: `${production.url.origin}/api/auth/callback`,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256',
      prompt: 'select_account',
    })) target.searchParams.set(key, value)
    return redirect(target.href)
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

  async function finishSignIn(request, query, cookies) {
    cookies.push(`${oauthCookie}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`)
    const [verifier, close] = readCookie(request, oauthCookie)?.split('.') ?? []
    const code = query.get('code')
    // The shared project turns away addresses that are not on its own list before we see a code.
    if (query.has('error')) return redirect(/denied/i.test(query.get('error_description') ?? '') ? '/?signin=denied' : '/?signin=failed')
    if (!code || !verifier || !claim(verifier)) return redirect('/?signin=failed')
    // The user record came straight from Supabase over TLS in exchange for the one-time code and
    // our verifier. It must be a Google identity with a confirmed address.
    const user = await exchange(code, verifier)
    const valid = isObject(user) && typeof user.email === 'string'
      && typeof user.email_confirmed_at === 'string' && user.email_confirmed_at !== ''
      && isObject(user.app_metadata) && user.app_metadata.provider === 'google'
    if (!valid) return redirect('/?signin=failed')
    // The same answer for every other account, so a stranger learns nothing about who is allowed.
    if (!production.owners.includes(user.email.toLowerCase())) return redirect('/?signin=denied')
    await createSession(cookies)
    if (close !== '1') return redirect('/')
    return { status: 200, headers: [['Content-Type', 'text/html; charset=utf-8']], body: signedInPage }
  }

  async function route(request, cookies) {
    if (!allowed(request)) fail(403, 'Forbidden')
    let path
    try { path = decodeURIComponent(request.url.split('?')[0]) } catch { fail(400, 'Invalid path') }
    if (!path.startsWith('/') || /[\\\0]|\/\.|\/\//.test(path)) fail(404, 'Not found')
    if (path !== '/api' && !path.startsWith('/api/')) {
      if (!serve) fail(404, 'Not found')
      return serve(request, path)
    }
    if (request.method === 'GET' && path === '/api/today') {
      const { data } = await store.read()
      return json({ complete: goalMet(JSON.parse(data)) }, [['Access-Control-Allow-Origin', '*'], ['Cross-Origin-Resource-Policy', 'cross-origin']])
    }
    // Before the same-site guard: the redirect back is a cross-site navigation without Origin.
    if (authPaths.includes(path)) {
      if (request.method !== 'GET') fail(405, 'Method not allowed', [['Allow', 'GET']])
      if (local) return redirect('/')
      const query = new URL(request.url, 'http://x').searchParams
      return path === authPaths[0] ? beginSignIn(query, cookies) : finishSignIn(request, query, cookies)
    }
    const site = request.headers['sec-fetch-site']
    if (site && site !== 'same-origin' && site !== 'none') fail(403, 'Forbidden')
    const token = readCookie(request, cookieName)
    const authenticated = async () => local || (token !== undefined && await store.hasSession(digest(token)))
    const action = `${request.method} ${path}`
    if (action === 'GET /api/session') return json({ authenticated: await authenticated(), local })
    if (action === 'POST /api/logout') {
      if (token !== undefined) await store.dropSession(digest(token))
      if (!local) cookies.push(`${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`)
      return json({ authenticated: local, local })
    }
    if (path !== '/api/state') fail(404, 'Not found')
    if (request.method === 'GET') {
      const [signedIn, state] = await Promise.all([authenticated(), store.read()])
      if (!signedIn) fail(401, 'Sign in required')
      return json({ version: Number(state.version), data: JSON.parse(state.data), local })
    }
    if (!await authenticated()) fail(401, 'Sign in required')
    if (request.method !== 'PUT') fail(405, 'Method not allowed')
    const { version, data } = await readObject(request)
    if (!Number.isSafeInteger(version) || version < 0 || !isObject(data)) fail(400, 'Invalid version or data')
    let text
    try { text = JSON.stringify(data) } catch { fail(400, 'Profile too deeply nested') }
    if (Buffer.byteLength(text) > limit) fail(413, 'Profile too large')
    if (!await store.save(text, version)) fail(409, 'Profile changed; reload before saving')
    return json({ version: version + 1 })
  }

  return async function handle(request) {
    const cookies = []
    let answer
    try { answer = await route(request, cookies) } catch (error) {
      const missing = ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)
      answer = json({ error: error.status ? error.message : missing ? 'Not found' : 'Server error' }, error.headers ?? [])
      answer.status = error.status ?? (missing ? 404 : 500)
      if (answer.status === 500) console.error(error.message)
    }
    return {
      status: answer.status, body: answer.body,
      headers: [['Cache-Control', 'no-store'], ...securityHeaders, ['Cross-Origin-Resource-Policy', 'same-origin'],
        ...answer.headers, ...cookies.map(cookie => ['Set-Cookie', cookie])],
    }
  }
}
