// Verbatim's API as one Vercel function (api/index.mjs). Vercel serves the built page itself and
// sends every /api/... request here; progress lives in Supabase because a function has no disk.
import { createApp, productionConfig } from './app.mjs'
import { supabaseStore } from './supabase-store.mjs'

// Vercel refuses request bodies over 4.5 MB.
const limit = 4 * 1024 * 1024

export function hosted(env) {
  let handle
  try {
    const production = productionConfig(env.APP_ORIGIN, { url: env.SUPABASE_URL, key: env.SUPABASE_PUBLISHABLE_KEY }, env.OWNER_EMAIL)
    const secret = typeof env.STORE_SECRET === 'string' ? env.STORE_SECRET.trim() : ''
    if (secret.length < 32) throw new Error('Set STORE_SECRET to the secret whose hash supabase/verbatim.sql stored.')
    handle = createApp({ production, store: supabaseStore({ url: production.base, key: production.key, secret }), oneProcess: false, limit })
  } catch (error) {
    // The reason goes to the function's log; a visitor only learns that setup is unfinished.
    console.error(error.message)
    return () => Response.json({ error: 'Server not configured' }, { status: 500, headers: { 'Cache-Control': 'no-store' } })
  }
  return async request => {
    const url = new URL(request.url)
    const headers = Object.fromEntries(request.headers)
    headers.host ??= url.host
    const answer = await handle({
      method: request.method, url: url.pathname + url.search, headers,
      async body(max) {
        const bytes = Buffer.from(await request.arrayBuffer())
        if (bytes.length > max) throw Object.assign(new Error('Request too large'), { status: 413 })
        return bytes
      },
    })
    const out = new Headers()
    for (const [name, value] of answer.headers) name === 'Set-Cookie' ? out.append(name, value) : out.set(name, String(value))
    return new Response(answer.body, { status: answer.status, headers: out })
  }
}
