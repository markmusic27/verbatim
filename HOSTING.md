# Hosting Verbatim

There are two ways to host it. Both sign the owner in with Google through a Supabase project and keep one private profile; they differ in where the profile lives.

- **On Vercel** (how verbatim.day runs): Vercel serves the built page and runs the API as one function, and the profile lives in the Supabase project, because a function has no disk.
- **On a machine of your own**: one Node process serves the page and the API, and the profile lives in a SQLite file beside it.

A static host serving only `dist/` cannot sign anyone in or store progress. Never upload a database or the server's environment to one.

## On Vercel

1. **Storage.** Make a secret and keep it: `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`. Take its hash with `printf %s "$STORE_SECRET" | shasum -a 256`, put that hash in place of `STORE_SECRET_SHA256` on the last lines of [`supabase/verbatim.sql`](supabase/verbatim.sql), and run the file once in the Supabase project's SQL editor. It adds three tables (`verbatim_profile`, `verbatim_sessions`, `verbatim_key`) that no API key can read, and one function, `verbatim()`, that reads and writes them for whoever presents the secret. The project's own secret key is never used, so a leak of Verbatim's settings opens nothing but Verbatim's rows. Running the file again is safe and only replaces the hash.
2. **Sign-in.** In the same project, under Authentication > URL Configuration, add `https://verbatim.day/api/auth/callback` to the Redirect URLs. The Google provider must be enabled, and if the project restricts who may sign up, your address must be on its list.
3. **Settings.** In the Vercel project, under Environment Variables, set `APP_ORIGIN` (`https://verbatim.day`, exactly, no path), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `OWNER_EMAIL` (the Google address allowed in; several may be separated by commas) and `STORE_SECRET` (the secret from step 1, as a Secret). Redeploy after changing any of them.
4. **Deploy.** Import the repository with the Vite preset. [`vercel.json`](vercel.json) sends every `/api/...` request to [`api/index.mjs`](api/index.mjs) and adds the security headers to the page. Point the domain at the project. `vercel.json` also runs the function in `sfo1`, next to a Supabase project in West US; if yours is elsewhere, change `regions` to the Vercel region nearest it, since every load and save is a round trip between the two.

The API answers only on the address in `APP_ORIGIN`; on the project's `vercel.app` address it answers 403, so use the real domain. A fresh `GET /api/session` should return `{"authenticated":false,"local":false}`. If it returns `{"error":"Server not configured"}`, a setting is missing or malformed and the function's log says which. A saved profile may be up to 4 MiB there (Vercel's request limit), which is over a hundred times what years of practice take.

To end every session at once, run `delete from public.verbatim_sessions;` in the SQL editor. For a backup, `select data from public.verbatim_profile;` is the whole profile as JSON, the same file as Export data on the profile page.

## Local use

Use Node 25 with built-in `node:sqlite` (an experimental warning is normal). From the project directory:

```sh
npm ci
npm run build
npm run local
```

Open `http://127.0.0.1:4178`. This explicitly runs `node server.mjs --local` **without login**, using a separate `~/.verbatim/local.sqlite`. Google is not contacted; the sign-in route just returns to the page. Only use it on a trusted computer; other local processes can access it. Never tunnel, publish or reverse-proxy this mode. For live development, run `npm run local` and `npm run dev` in separate terminals and use the Vite URL. Its `/api` proxy expects port 4178 and preserves the browser's Host header. Run `npm test` for isolated tests of the API in both forms; they use a stand-in for Supabase.

## On a machine of your own

1. Build with `npm ci && npm run build`. The runtime needs only `server.mjs`, the adjacent `dist/` directory and Node. Run as an unprivileged service user.
2. Point sign-in at the Supabase project. Google sign-in goes through a Supabase project's Auth, so this server needs no Google client or secret of its own. In that project, under Authentication > URL Configuration, add `https://verbatim.day/api/auth/callback` to the Redirect URLs (without it, sign-in lands on the project's Site URL instead of here). The project's Google provider must be enabled, and if it restricts who may sign up, your address must be on its list.
3. Set the service's environment, in the host's settings or in a `.env` file beside `server.mjs` (`npm start` reads it; see `.env.example`). `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` come from the Supabase project (Project Settings > API); the publishable key is not a secret, and the secret key is never needed. `OWNER_EMAIL` is the Google address allowed in; separate several with commas. Case does not matter. `APP_ORIGIN` is the exact public HTTPS origin, `https://verbatim.day`, without a path; the callback address is derived from it and must match the one added in step 2. Set `DATA_DIR` to a private, persistent directory outside the site, e.g. `/var/lib/verbatim` owned by the service user with mode `0700`; the default is `~/.verbatim` under the service account. Set `PORT` only to override `4178`.
4. With those set, run `node server.mjs` under a process manager. **Do not pass `--local`.** Missing or invalid sign-in settings stop startup. Node listens on `127.0.0.1` only. Use a reverse proxy on the same machine for TLS and redirect HTTP to HTTPS. Keep the original Host and Origin, overwrite `X-Forwarded-Proto` with the actual scheme, allow at least 9 MiB per request and never cache `/api/` or log cookies, query strings on `/api/auth/` or bodies. The server must be able to reach the Supabase project over HTTPS.

Example Caddy configuration for a dedicated domain with DNS pointed at the host:

```caddyfile
verbatim.day {
    reverse_proxy 127.0.0.1:4178
}
```

Caddy supplies the forwarded scheme by default. Use the HTTPS URL, not the internal HTTP port. A fresh `GET /api/session` should return `{"authenticated":false,"local":false}`; `GET /api/state` should return 401 until sign-in. Writes require the same browser Origin.

Signing in goes to `/api/auth/google`, which sends the browser to the Supabase project, on to Google's account chooser, and back to `/api/auth/callback` with a one-time code. The server redeems that code itself (PKCE: only the browser that started the sign-in holds the matching verifier), requires a Google identity with a confirmed address, and only then compares the address with `OWNER_EMAIL`. The Supabase session is not kept; the server issues its own. There is no signup. Any other Google account is refused without a session, and the refusal never reveals the owner's address. To change the owner, edit `OWNER_EMAIL` and restart. Existing sessions stay valid until they expire or log out; to end them all at once, stop the server, delete the rows of the `sessions` table in `DATA_DIR/owner.sqlite`, and start it again.

Sessions last 60 days and survive restarts (only their hashes are stored, in the same database). Logout revokes the current session. If a session ends mid-practice, the page keeps what was typed and offers Sign in, which opens Google in a new tab; once that tab says you are signed in, close it, and the page saves what was queued.

## What the browser keeps

The page keeps the last saved profile and the vocabulary index in the browser's local storage, so opening it shows practice at once while it asks the server in the background. If the server has a newer profile (another device saved), the page switches to it; if the server says nobody is signed in, the copy is erased and the sign-in page shows. Logging out erases it too. Nothing is saved to the server until it has confirmed the copy on screen is current.

## Public daily status

`GET https://verbatim.day/api/today` needs no login and can be called from any site or script. It returns only `{"complete":true}` or `{"complete":false}`: whether today's active typing has reached 10 minutes. "Today" is the calendar day in the time zone chosen in Settings, and the route ignores query parameters, so it never exposes times, scores, words or earlier days.

## Storage and backups

The owner profile is one JSON object (up to 8 MiB) in `DATA_DIR/owner.sqlite`. Saving replaces the profile only if its version matches; a stale tab gets HTTP 409. Reload the latest state and reconcile changes instead of blindly retrying. Local and production databases are independent.

SQLite is not encrypted by the app. Restrict disk access, keep encrypted backups outside the host and keep the `.env` file out of version control. For a live snapshot, use the SQLite CLI with a new private destination, for example:

```sh
umask 077
sqlite3 /var/lib/verbatim/owner.sqlite ".backup '/private/backups/owner-YYYY-MM-DD.sqlite'"
sqlite3 /private/backups/owner-YYYY-MM-DD.sqlite 'PRAGMA integrity_check;'
```

Replace the paths and date; check for `ok`. Alternatively, stop Node before copying the database and any SQLite sidecar files together. To restore a snapshot, stop Node, move the current database and sidecars aside, put the snapshot at `DATA_DIR/owner.sqlite` with service-user ownership and mode `0600`, restart and sign in to verify progress. Test restores periodically.
