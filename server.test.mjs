import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startServer } from './server.mjs'

const origin = 'https://verbatim.example'
const apiKey = 'sb_publishable_' + randomBytes(12).toString('base64url')
const owners = ' Owner@Example.com, second@example.org '

// Stands in for the Supabase project's Auth: redeems each issued code once, and only with the
// project's publishable key and a PKCE verifier matching the challenge the server sent.
async function fakeSupabase(t) {
  const codes = new Map()
  const fake = { requests: 0, fail: false, codes }
  const server = createServer(async (req, res) => {
    fake.requests++
    let body = ''
    for await (const chunk of req) body += chunk
    let form = {}
    try { form = JSON.parse(body) } catch {}
    const grant = codes.get(form.auth_code)
    codes.delete(form.auth_code)
    const ok = !fake.fail && grant && req.method === 'POST' && req.url === '/auth/v1/token?grant_type=pkce'
      && /^application\/json/.test(req.headers['content-type']) && req.headers.apikey === apiKey
      && createHash('sha256').update(String(form.code_verifier ?? '')).digest('base64url') === grant.challenge
    res.setHeader('Content-Type', 'application/json')
    if (!ok) {
      res.statusCode = fake.fail ? 500 : 400
      return res.end('{"error":"invalid_grant"}')
    }
    const user = {
      id: 'b7c1', aud: 'authenticated', email: 'owner@example.com', email_confirmed_at: '2026-09-08T13:00:00Z',
      app_metadata: { provider: 'google', providers: ['google'] }, ...grant.identity,
    }
    res.end(JSON.stringify({ access_token: 'eyJ.x.y', refresh_token: 'r', token_type: 'bearer', user }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  fake.url = `http://127.0.0.1:${server.address().port}`
  fake.issue = (params, identity = {}) => {
    const code = randomBytes(18).toString('hex')
    codes.set(code, { challenge: params.get('code_challenge'), identity })
    return code
  }
  return fake
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'verbatim-'))
  const dist = join(dir, 'dist')
  const dataDir = join(dir, 'db')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(dist, 'index.html'), '<main>Practice</main>')
  writeFileSync(join(dist, 'assets', 'index-Ab3d_6f0.js'), 'export default 1')
  writeFileSync(join(dist, 'assets', 'big-Ab3d_6f0.js'), 'let a = 1;'.repeat(400))
  writeFileSync(join(dir, 'private.json'), '{}')
  symlinkSync(join(dir, 'private.json'), join(dist, 'link.json'))
  let server, fake
  const close = async () => {
    if (server?.listening) {
      server.close()
      await once(server, 'close')
    }
  }
  t.after(async () => {
    await close()
    rmSync(dir, { recursive: true, force: true })
  })
  return async (local = false) => {
    await close()
    fake ??= await fakeSupabase(t)
    server = startServer({ local, origin, owners, supabase: { url: fake.url, key: apiKey }, port: 0, dist, dataDir })
    await once(server, 'listening')
    const { address, port } = server.address()
    assert.equal(address, '127.0.0.1')
    const host = local ? `127.0.0.1:${port}` : new URL(origin).host
    const defaults = local ? { host } : { host, 'x-forwarded-proto': 'https' }
    // Node's HTTP client preserves literal paths and lets us simulate a TLS proxy.
    const call = (method, path, value, headers = {}) => new Promise((resolve, reject) => {
      const body = typeof value === 'string' ? value : JSON.stringify(value)
      const fields = { ...defaults, ...headers }
      if (method === 'PUT' || method === 'POST') fields.origin ??= local ? `http://${host}` : origin
      if (body !== undefined) fields['content-type'] ??= 'application/json'
      const req = request({ host: address, port, path, method, headers: fields, agent: false }, res => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({
          status: res.statusCode, headers: res.headers, text,
          json: () => JSON.parse(text),
        }))
        res.on('error', reject)
      })
      req.on('error', reject)
      req.end(body)
    })
    call.supabase = fake
    return call
  }
}

// What a browser sends when the page navigates to sign in, and when the provider redirects back.
const sameSite = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }
const crossSite = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }
const cookieNamed = (res, name) => res.headers['set-cookie']?.find(c => c.startsWith(name + '='))

async function begin(call, query = '') {
  const res = await call('GET', '/api/auth/google' + query, undefined, sameSite)
  assert.equal(res.status, 302)
  const location = new URL(res.headers.location)
  assert.equal(location.origin + location.pathname, call.supabase.url + '/auth/v1/authorize')
  const cookie = cookieNamed(res, '__Host-verbatim-oauth')
  assert.ok(cookie)
  return { params: location.searchParams, cookie, oauth: cookie.split(';')[0] }
}

async function callback(call, { params, oauth }, identity, query) {
  const search = new URLSearchParams(query ?? { code: call.supabase.issue(params, identity) })
  const res = await call('GET', '/api/auth/callback?' + search, undefined, { ...crossSite, ...(oauth && { cookie: oauth }) })
  assert.match(cookieNamed(res, '__Host-verbatim-oauth'), /^__Host-verbatim-oauth=; .*Max-Age=0/)
  return res
}

const login = async (call, identity) => {
  const res = await callback(call, await begin(call), identity)
  assert.equal(res.status, 302)
  assert.equal(res.headers.location, '/')
  const cookie = cookieNamed(res, '__Host-verbatim')
  for (const flag of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', `Max-Age=${60 * 86400}`]) assert.ok(cookie.split('; ').includes(flag))
  assert.match(cookie, /^__Host-verbatim=[\w-]{43};/)
  return { cookie: cookie.split(';')[0] }
}

const refused = (res, reason) => {
  assert.equal(res.status, 302)
  assert.equal(res.headers.location, `/?signin=${reason}`)
  assert.equal(cookieNamed(res, '__Host-verbatim'), undefined)
}

test('production refuses missing or malformed configuration', () => {
  const supabase = { url: 'https://project.supabase.co', key: apiKey }
  const ok = { origin, supabase, owners }
  assert.throws(() => startServer(), /APP_ORIGIN/)
  assert.throws(() => startServer({ ...ok, origin: 'http://verbatim.example' }), /APP_ORIGIN/)
  assert.throws(() => startServer({ ...ok, origin: origin + '/app' }), /APP_ORIGIN/)
  for (const bad of [undefined, {}, { url: supabase.url }, { key: apiKey }, { url: 'project', key: apiKey }, { url: supabase.url, key: ' ' }]) {
    assert.throws(() => startServer({ ...ok, supabase: bad }), /SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY/)
  }
  for (const bad of [undefined, '', ' , ', 'owner', 'a@b.com c@d.com', [], ['owner@example.com', 'nope']]) {
    assert.throws(() => startServer({ ...ok, owners: bad }), /OWNER_EMAIL/)
  }
  const env = { PATH: process.env.PATH, APP_ORIGIN: origin, OWNER_EMAIL: 'owner@example.com', DATA_DIR: join(tmpdir(), 'verbatim-unused') }
  const run = (args, extra = {}) => spawnSync(process.execPath, [join(import.meta.dirname, 'server.mjs'), ...args], { encoding: 'utf8', env: { ...env, ...extra } })
  const missing = run([])
  assert.equal(missing.status, 1)
  assert.equal(missing.stdout, '')
  assert.match(missing.stderr, /SUPABASE_URL/)
  assert.doesNotMatch(missing.stderr, /owner@example/)
  assert.match(run([], { SUPABASE_URL: supabase.url, SUPABASE_PUBLISHABLE_KEY: apiKey, OWNER_EMAIL: '' }).stderr, /OWNER_EMAIL/)
  assert.match(run(['--make-verifier']).stderr, /Usage: node server\.mjs \[--local\]/)
})

test('sign-in redirects to the Supabase project with PKCE and a short-lived, single-purpose cookie', async t => {
  const call = await fixture(t)()
  const { params, cookie } = await begin(call)
  assert.equal(params.get('provider'), 'google')
  assert.equal(params.get('redirect_to'), `${origin}/api/auth/callback`)
  assert.equal(params.get('code_challenge_method'), 's256')
  assert.equal(params.get('prompt'), 'select_account')
  assert.match(params.get('code_challenge'), /^[\w-]{43}$/)
  assert.ok(![...params.values()].includes(apiKey))
  assert.notEqual(params.get('code_challenge'), (await begin(call)).params.get('code_challenge'))
  const flags = cookie.split('; ')
  for (const flag of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax', 'Max-Age=600']) assert.ok(flags.includes(flag))
  assert.ok(!cookie.includes(params.get('code_challenge')))
  assert.equal((await call('POST', '/api/auth/google', {})).status, 405)
  assert.equal((await call('POST', '/api/auth/callback', {}, { origin: 'https://project.supabase.co' })).status, 405)
  assert.equal((await call('POST', '/api/login', { password: 'x' })).status, 404)
})

test('the owner signs in through Google; any listed address matches case-insensitively', async t => {
  const call = await fixture(t)()
  const anonymous = await call('GET', '/api/session')
  assert.deepEqual(anonymous.json(), { authenticated: false, local: false })
  for (const email of ['owner@example.com', 'OWNER@example.COM', 'Second@Example.org']) {
    const auth = await login(call, { email })
    assert.deepEqual((await call('GET', '/api/session', undefined, auth)).json(), { authenticated: true, local: false })
  }
  assert.equal(call.supabase.codes.size, 0)
})

test('return=close answers a static page and still signs the owner in', async t => {
  const call = await fixture(t)()
  const res = await callback(call, await begin(call, '?return=close'))
  assert.equal(res.status, 200)
  assert.match(res.headers['content-type'], /^text\/html/)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.match(res.text, /close this tab/)
  assert.doesNotMatch(res.text, /<script/i)
  assert.match(res.headers['content-security-policy'], /default-src 'self'/)
  const auth = { cookie: cookieNamed(res, '__Host-verbatim').split(';')[0] }
  assert.deepEqual((await call('GET', '/api/state', undefined, auth)).json(), { version: 0, data: null, local: false })
})

test('strangers, unconfirmed or non-Google accounts, forged or replayed callbacks and failures get no session', async t => {
  const call = await fixture(t)()
  const stranger = await callback(call, await begin(call), { email: 'someone@example.net' })
  refused(stranger, 'denied')
  assert.equal(stranger.text, '')
  assert.doesNotMatch(JSON.stringify(stranger.headers), /owner@|example\.org|example\.net/i)
  for (const identity of [
    { email_confirmed_at: null }, { email_confirmed_at: '' }, { email: undefined }, { email: 7 },
    { app_metadata: { provider: 'email' } }, { app_metadata: undefined },
  ]) refused(await callback(call, await begin(call), identity), 'failed')
  // A code issued for another browser's sign-in cannot be redeemed with this one's verifier.
  const other = await begin(call)
  refused(await callback(call, await begin(call), {}, { code: call.supabase.issue(other.params) }), 'failed')
  refused(await callback(call, { ...(await begin(call)), oauth: undefined }), 'failed')
  refused(await callback(call, { ...(await begin(call)), oauth: '__Host-verbatim-oauth=' + 'A'.repeat(43) + '.0' }), 'failed')
  // What the shared project sends back when its own allow-list turns an address away, and other errors.
  refused(await callback(call, await begin(call), {}, { error: 'server_error', error_code: 'unexpected_failure', error_description: 'Access denied' }), 'denied')
  refused(await callback(call, await begin(call), {}, { error: 'access_denied' }), 'failed')
  const flow = await begin(call)
  assert.ok(cookieNamed(await callback(call, flow), '__Host-verbatim'))
  const before = call.supabase.requests
  refused(await callback(call, flow), 'failed')
  assert.equal(call.supabase.requests, before, 'a replayed sign-in never reaches Supabase')
  call.supabase.fail = true
  refused(await callback(call, await begin(call)), 'failed')
  call.supabase.fail = false
  refused(await callback(call, await begin(call), {}, {}), 'failed')
  assert.deepEqual((await call('GET', '/api/session')).json(), { authenticated: false, local: false })
})

test('public goal reports one boolean for the owner’s date, without cookies or historical queries', async t => {
  const restart=fixture(t), call=await restart(), other={origin:'https://elsewhere.example','sec-fetch-site':'cross-site'}
  const get=()=>call('GET','/api/today?date=2001-01-01',undefined,other)
  const empty=await get()
  assert.deepEqual(empty.json(),{complete:false})
  assert.equal(empty.headers['access-control-allow-origin'],'*')
  assert.equal(empty.headers['cache-control'],'no-store')
  const zone='America/Costa_Rica', today=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format()
  const auth=await login(call)
  assert.equal((await call('GET','/api/state',undefined,{...other,...auth})).status,403)
  for(const [version,ms] of [599999,600000].entries()){
    const data={settings:{zone},days:{'2001-01-01':900000,[today]:ms},private:'not public'}
    assert.equal((await call('PUT','/api/state',{version,data},auth)).status,200)
    assert.deepEqual((await get()).json(),{complete:ms>=600000})
  }
  assert.deepEqual((await (await restart())('GET','/api/today')).json(),{complete:true})
})

test('one owner, protected reads and writes, and immediate logout', async t => {
  const call = await fixture(t)()
  assert.equal((await call('GET', '/api/state')).status, 401)
  assert.equal((await call('PUT', '/api/state', { version: 0, data: {} })).status, 401)
  assert.equal((await call('POST', '/api/signup', {})).status, 404)
  const auth = await login(call)
  assert.deepEqual((await call('GET', '/api/state', undefined, auth)).json(), { version: 0, data: null, local: false })
  const out = await call('POST', '/api/logout', undefined, auth)
  assert.match(out.headers['set-cookie'][0], /^__Host-verbatim=; .*Max-Age=0/)
  assert.equal((await call('GET', '/api/state', undefined, auth)).status, 401)
})

test('concurrent updates cannot overwrite one another; the profile and sign-in survive a restart', async t => {
  const start = fixture(t)
  let call = await start()
  const auth = await login(call)
  const profiles = [{ words: ['café'], score: 1 }, { words: ['typing'], score: 2 }]
  const writes = await Promise.all(profiles.map(data => call('PUT', '/api/state', { version: 0, data }, auth)))
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409])
  const winner = writes.findIndex(r => r.status === 200)
  assert.deepEqual(writes[winner].json(), { version: 1 })
  call = await start()
  assert.deepEqual((await call('GET', '/api/state', undefined, auth)).json(), { version: 1, data: profiles[winner], local: false })
  assert.equal((await call('GET', '/api/state', undefined, { cookie: '__Host-verbatim=' + 'A'.repeat(43) })).status, 401)
  await call('POST', '/api/logout', undefined, auth)
  call = await start()
  assert.equal((await call('GET', '/api/state', undefined, auth)).status, 401)
  call = await start(true)
  assert.deepEqual((await call('GET', '/api/state')).json(), { version: 0, data: null, local: true })
})

test('enforces HTTPS proxy, canonical host, same origin and loopback-only local access', async t => {
  const start = fixture(t)
  let call = await start()
  for (const headers of [{ host: 'other.example' }, { 'x-forwarded-proto': 'http' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }]) {
    assert.equal((await call('GET', '/api/session', undefined, headers)).status, 403)
  }
  for (const headers of [{ host: 'other.example' }, { 'x-forwarded-proto': 'http' }]) {
    assert.equal((await call('GET', '/api/auth/google', undefined, headers)).status, 403)
  }
  const auth = await login(call)
  for (const badOrigin of ['', 'https://other.example']) {
    assert.equal((await call('PUT', '/api/state', { version: 0, data: {} }, { ...auth, origin: badOrigin })).status, 403)
    assert.equal((await call('POST', '/api/logout', undefined, { ...auth, origin: badOrigin })).status, 403)
  }
  call = await start(true)
  assert.deepEqual((await call('GET', '/api/session')).json(), { authenticated: true, local: true })
  for (const path of ['/api/auth/google', '/api/auth/callback?code=x&state=y']) {
    const res = await call('GET', path)
    assert.equal(res.status, 302)
    assert.equal(res.headers.location, '/')
    assert.equal(res.headers['set-cookie'], undefined)
  }
  assert.equal((await call('GET', '/api/state', undefined, { host: 'rebound.example' })).status, 403)
  const update = { version: 0, data: { score: 42 } }
  assert.equal((await call('PUT', '/api/state', update, { origin: 'http://localhost:8000' })).status, 403)
  assert.deepEqual((await call('PUT', '/api/state', update)).json(), { version: 1 })
})

test('rejects invalid JSON, types, and oversized profiles without changing the version', async t => {
  const call = await fixture(t)(true)
  const put = (body, fields) => call('PUT', '/api/state', body, fields)
  for (const body of ['{', null, {}, { version: 0, data: [] }, { version: -1, data: {} }, { version: '0', data: {} }]) {
    assert.equal((await put(body)).status, 400)
  }
  assert.equal((await put('{}', { 'content-type': 'text/plain' })).status, 415)
  const payload = 'x'.repeat(8 * 1024 * 1024 - Buffer.byteLength('{"text":""}'))
  assert.equal((await put({ version: 0, data: { text: payload + 'x' } })).status, 413)
  assert.deepEqual((await put({ version: 0, data: { text: payload } })).json(), { version: 1 })
})

test('serves only public build assets, protects the page, and caches hashed files', async t => {
  const call = await fixture(t)()
  const index = await call('GET', '/?start=1')
  assert.equal(index.status, 200)
  assert.equal(index.text, '<main>Practice</main>')
  assert.match(index.headers['content-security-policy'], /frame-ancestors 'none'/)
  assert.equal(index.headers['cache-control'], 'no-cache')
  const script = await call('HEAD', '/assets/index-Ab3d_6f0.js')
  assert.equal(script.status, 200)
  assert.match(script.headers['cache-control'], /immutable/)
  assert.equal(script.text, '')
  const big = await call('GET', '/assets/big-Ab3d_6f0.js', undefined, { 'accept-encoding': 'gzip, br' })
  assert.equal(big.headers['content-encoding'], 'br')
  assert.ok(Number(big.headers['content-length']) < 200)
  assert.equal((await call('GET', '/assets/big-Ab3d_6f0.js')).text, 'let a = 1;'.repeat(400))
  for (const path of ['/../private.json', '/%2e%2e%2fprivate.json', '/link.json', '/.env', '/missing.js', '/api/missing']) {
    assert.equal((await call('GET', path)).status, 404)
  }
  assert.equal((await call('GET', '/%XX')).status, 400)
})
