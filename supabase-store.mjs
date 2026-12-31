// The profile and session hashes in the Supabase project that also handles sign-in. Everything goes
// through one database function (see supabase/verbatim.sql), called with the project's publishable
// key plus a secret only this server holds. The tables themselves are closed to every API key, so
// this app never needs the project's secret key, and its own secret opens nothing but its own rows.
export function supabaseStore({ url, key, secret }) {
  const endpoint = new URL('/rest/v1/rpc/verbatim', url).href
  async function call(action, args = {}) {
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { accept: 'application/json', 'content-type': 'application/json', apikey: key },
        body: JSON.stringify({ secret, action, args }),
      })
    } catch { throw new Error('Storage unreachable') }
    // Never pass the answer on: it could quote what was sent.
    if (!response.ok) throw new Error(`Storage answered ${response.status}`)
    return response.json()
  }
  return {
    read: () => call('read'),
    save: async (text, version) => (await call('save', { version, data: text })) === true,
    hasSession: async hash => (await call('has', { hash })) === true,
    addSession: (hash, expires) => call('add', { hash, expires }),
    dropSession: hash => call('drop', { hash }),
  }
}
