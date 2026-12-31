import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { hosted } from './hosted.mjs'

const origin = 'https://verbatim.example'
const apiKey = 'sb_publishable_' + randomBytes(12).toString('base64url')
const secret = randomBytes(32).toString('base64url')

// Stands in for the Supabase project: its Auth redeems a code once for the matching PKCE verifier,
// and its verbatim() database function does what supabase/verbatim.sql does.
async function fakeSupabase(t) {
  const codes = new Map(), sessions = new Map()
  const fake = { profile: { version: 0, data: null }, sessions, calls: [], down: false }
  const rpc = ({ secret: given, action, args = {} }) => {
    if (given !== secret) return [403, { code: '42501' }]
    fake.calls.push(action)
    if (action === 'read') return [200, { ...fake.profile }]
    if (action === 'save') {
      if (args.version !== fake.profile.version) return [200, false]
      fake.profile = { version: args.version + 1, data: args.data }
      return [200, true]
    }
    if (action === 'has') return [200, sessions.get(args.hash) > Date.now()]
    if (action === 'add') return sessions.set(args.hash, args.expires), [200, true]
    if (action === 'drop') return sessions.delete(args.hash), [200, true]
    return [400, { code: '22023' }]
  }
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    res.setHeader('Content-Type', 'application/json')
    let status = 404, answer = {}
    if (fake.down) status = 503
    else if (req.method !== 'POST' || req.headers.apikey !== apiKey) status = 401
    else if (req.url === '/rest/v1/rpc/verbatim') [status, answer] = rpc(body)
    else if (req.url === '/auth/v1/token?grant_type=pkce') {
      const challenge = codes.get(body.auth_code)
      codes.delete(body.auth_code)
      const ok = challenge && createHash('sha256').update(String(body.code_verifier)).digest('base64url') === challenge
      status = ok ? 200 : 400
      if (ok) answer = { user: { email: 'owner@example.com', email_confirmed_at: '2026-09-08T13:00:00Z', app_metadata: { provider: 'google' } } }
    }
    res.statusCode = status
    res.end(JSON.stringify(answer))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  fake.url = `http://127.0.0.1:${server.address().port}`
  fake.issue = challenge => {
    const code = randomBytes(18).toString('hex')
    codes.set(code, challenge)
    return code
  }
  return fake
}

async function fixture(t, env = {}) {
  const fake = await fakeSupabase(t)
  const handler = hosted({ APP_ORIGIN: origin, SUPABASE_URL: fake.url, SUPABASE_PUBLISHABLE_KEY: apiKey, OWNER_EMAIL: 'owner@example.com', STORE_SECRET: secret, ...env })
  // What Vercel hands the function: the address the visitor asked for, and its proxy headers.
  const call = (method, path, value, headers = {}) => handler(new Request(origin + path, {
    method, body: value === undefined ? undefined : JSON.stringify(value),
    headers: {
      host: new URL(origin).host, 'x-forwarded-proto': 'https',
      ...(value !== undefined && { 'content-type': 'application/json' }),
      ...(method !== 'GET' && { origin }), ...headers,
    },
  }))
  const login = async () => {
    const start = await call('GET', '/api/auth/google')
    const code = fake.issue(new URL(start.headers.get('location')).searchParams.get('code_challenge'))
    const back = await call('GET', '/api/auth/callback?code=' + code, undefined, { cookie: start.headers.getSetCookie()[0].split(';')[0] })
    assert.equal(back.status, 302)
    assert.equal(back.headers.get('location'), '/')
    const cookie = back.headers.getSetCookie().find(c => c.startsWith('__Host-verbatim='))
    assert.match(cookie, /^__Host-verbatim=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=5184000$/)
    return { cookie: cookie.split(';')[0] }
  }
  return { call, login, fake }
}

test('hosted: sign-in, saving, conflicts and logout go through the database function', async t => {
  const { call, login, fake } = await fixture(t)
  assert.deepEqual(await (await call('GET', '/api/session')).json(), { authenticated: false, local: false })
  assert.equal((await call('GET', '/api/state')).status, 401)
  assert.equal((await call('PUT', '/api/state', { version: 0, data: {} })).status, 401)
  const auth = await login()
  assert.equal(fake.sessions.size, 1)
  assert.match([...fake.sessions.keys()][0], /^[0-9a-f]{64}$/, 'only a hash of the session is stored')
  assert.deepEqual(await (await call('GET', '/api/session', undefined, auth)).json(), { authenticated: true, local: false })
  assert.deepEqual(await (await call('GET', '/api/state', undefined, auth)).json(), { version: 0, data: null, local: false })
  const data = { words: ['café'], mark: '\u0000' }
  const saved = await call('PUT', '/api/state', { version: 0, data }, auth)
  assert.deepEqual(await saved.json(), { version: 1 })
  assert.equal(saved.headers.get('cache-control'), 'no-store')
  assert.equal((await call('PUT', '/api/state', { version: 0, data: {} }, auth)).status, 409)
  assert.deepEqual(await (await call('GET', '/api/state', undefined, auth)).json(), { version: 1, data, local: false })
  assert.equal((await call('PUT', '/api/state', { version: 1, data }, { ...auth, origin: 'https://elsewhere.example' })).status, 403)
  assert.equal((await call('GET', '/api/state', undefined, { ...auth, host: 'verbatim-abc.vercel.app' })).status, 403)
  await call('POST', '/api/logout', undefined, auth)
  assert.equal(fake.sessions.size, 0)
  assert.equal((await call('GET', '/api/state', undefined, auth)).status, 401)
  assert.equal((await call('GET', '/index.html')).status, 404, 'the page itself is the host’s to serve')
})

test('hosted: the public goal reads the saved profile, and storage trouble is a plain 500', async t => {
  const { call, login, fake } = await fixture(t)
  assert.deepEqual(await (await call('GET', '/api/today')).json(), { complete: false })
  const zone = 'America/Costa_Rica', today = new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format()
  const auth = await login()
  await call('PUT', '/api/state', { version: 0, data: { settings: { zone }, days: { [today]: 600000 } } }, auth)
  const open = await call('GET', '/api/today', undefined, { origin: 'https://elsewhere.example' })
  assert.deepEqual(await open.json(), { complete: true })
  assert.equal(open.headers.get('access-control-allow-origin'), '*')
  fake.down = true
  const errors = t.mock.method(console, 'error', () => {})
  const broken = await call('GET', '/api/state', undefined, auth)
  assert.equal(broken.status, 500)
  assert.deepEqual(await broken.json(), { error: 'Server error' })
  assert.doesNotMatch(JSON.stringify(errors.mock.calls), new RegExp(secret))
})

test('hosted: unfinished setup answers 500 without saying what is missing', async t => {
  const errors = t.mock.method(console, 'error', () => {})
  for (const env of [{ STORE_SECRET: undefined }, { STORE_SECRET: 'short' }, { OWNER_EMAIL: '' }, { APP_ORIGIN: 'http://verbatim.example' }]) {
    const { call } = await fixture(t, env)
    const res = await call('GET', '/api/session')
    assert.equal(res.status, 500)
    assert.deepEqual(await res.json(), { error: 'Server not configured' })
  }
  assert.equal(errors.mock.callCount(), 4)
})
