# Google Drive sync

## Dev configuration

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), select the existing Cubing project and its Web application client. Enable Drive API and add `https://cubing.kiranjoshi.dev` to **Authorized JavaScript origins**. Retain the production origins. The [Google popup code flow](https://developers.google.com/identity/oauth2/web/guides/use-code-model) uses the calling origin for the code exchange. It needs no callback page.
2. For an external consent screen in Testing, add your account as a test user. Google [expires refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration) in this mode when requesting Drive access. Leave publishing changes for a separate decision.
3. Deploy `dev` to **cubing-dev** using the existing Worker build and `wrangler deploy --env dev`. A static-assets-only deployment must receive the Worker script before the dashboard offers runtime secrets.
4. In [Worker settings](https://developers.cloudflare.com/workers/configuration/secrets/), under **Variables and Secrets**, add these two **Secret** bindings and deploy. Keep them out of source control, build variables, previews, logs and chat.

| Runtime binding | Value |
| --- | --- |
| `GOOGLE_CLIENT_SECRET` | Secret for the existing Web client in `src/services/googleClient.js` |
| `CUBING_SESSION_KEY` | A unique 64-character hexadecimal string from `openssl rand -hex 32`. Keep a copy in a password manager. Rotating it requires reconnecting. |

The public ID defaults to the shared client. For a future separate project, configure both `VITE_GOOGLE_CLIENT_ID` at build time and `CUBING_GOOGLE_CLIENT_ID` at Worker runtime with the new public client ID and replace the corresponding secret. Keep the origin allowlist in Wrangler.

## What runs where

- The app runs locally and uses IndexedDB for history. Users can export a JSON backup before connecting. First sign-in merges the current device’s data into the selected account.
- Only same-origin HTTPS requests from configured sites reach the OAuth operations. The Worker exchanges the popup code, checks the Google account, and encrypts the refresh token in an HttpOnly cookie. The cookie requires a second random value from browser storage. Access tokens stay in memory. The browser sends solves and settings directly to Drive.
- Automatic sync waits for local storage to load. It debounces edits, checks on startup, focus, visibility and reconnect, and polls every two minutes while visible. A busy timer or sprint defers application of downloaded data. Temporary failures back off. A Drive 401 gets one retry with renewed access. Revoked access prompts a deliberate reconnect. No scheduled Worker or closed-app sync runs.
- Dev writes `dev-` files. Localhost uses `local-` and previews use `preview-`. Production keeps its historical names. This separates files within one Google project. The Google permissions and hidden app folder are shared, so deleting hidden app data or revoking access at Google can affect all environments. Sign out in the app to disconnect only this browser.
- The old Dev build used production filenames. The new build leaves those files alone. Its first sync starts with the device’s existing local data and any previously created Dev files. Use a JSON backup to seed another device if needed.
- On static www hosting, a missing endpoint allows browser-only sign-in. Local development and preview domains also use browser-only sign-in. The deployment supplies the Google client ID. Older browser overrides are ignored.

## Verification

Run `npm run verify` for the unit, build and browser suites. The tests simulate Google. Worker readiness checks only for secret presence and session key format. Real Google consent validates the client secret.

On Dev, verify the separate-files notice, connect Google and wait for the first successful sync. Reload the app, then add a solve offline and reconnect. Confirm a second Dev device receives the solve. Leave the app open for over an hour and check another solve syncs without a popup. Turn off automatic sync and verify that **Sync Now** stays disabled until you edit data. Reload before syncing and confirm the button remains available. Sync once and confirm it disables again. Make a change on another device and reopen Cloud Sync to check the Drive manifest’s modification time. Signing out should preserve local solves.

To test an update, sign in before installing the new build, update the service worker, then hard reload the same origin without clearing cookies or site data. A temporary gateway error should leave the connection intact for retry. Confirmed expiry, a missing browser session or revoked Google access can require reconnection.

## Production cutover after approval

Keep Vercel and DNS unchanged during Dev testing. After Dev acceptance and explicit approval, merge the feature branch directly into main. Configure the **cubing** Worker with its own session key and matching Google client secret. Verify `https://cubing.kiranjoshi.com` first. Keep `https://www.cubing.cc` canonical to preserve browser storage and installed apps. Before switching traffic, prepare a Cloudflare 308 redirect from the apex to www preserving paths and query strings. Attach the www custom domain, check TLS, PWA updates, offline operation, Google sync and indexing. Keep the old Vercel deployment available for rollback until verified.
