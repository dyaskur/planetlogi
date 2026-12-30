# Learn portal and family apps runbook (Phase 9 / #274)

`https://learn.planetlogi.yaskur.net` serves `dist-portals/student` from the `planetlogi-student` Pages project. It proxies `/api/*` to the shared Go API and keeps its own host-only session. The old site stays live, so nobody is forced to move.

## What the old site does

Each behaviour below starts when that portal's URL variable is set for `deploy-web.yml`.

| Visitor | Result |
|---|---|
| Signed out, opens a student, parent or teacher bookmark | Redirected to the same page on the new host. Only known parameters are kept. If they are signed out there too, that page opens after signing in. A page left open from before the last sign-out on the device is not reopened, so the next person starts at their own home. This needs browser storage; with storage blocked, only the same tab is covered. |
| Signed out, device holds unsent Star Duel answers | Stays here, because those answers exist only in this browser. |
| Signed in | Stays here. Their home page shows a notice with a link and install steps. Activity pages never show it. |
| Session check fails offline | Stays here. The check runs again on reconnecting. Someone who has gone to login by then is not moved. |
| Opens `/report`, `/assignments`, `/profile-settings`, `/help/tickets` or `/report/print` without `childId` | Stays here, because more than one role uses them. |
| Opens `/login`, or starts the old installed app | Sees links to the new sign-in pages above the existing form. |

Saved progress lives in PostgreSQL and appears after signing in. Unsent duel answers, practice filters, the curriculum choice and dismissed tours stay in the old browser storage. See the [storage inventory](./portal-route-inventory.md#5-browser-origin-scoped-storage--cookie-inventory).

## App identity

| | Learn | Parent |
|---|---|---|
| Manifest ID | `/?portal=student` | `/?portal=parent` |
| Cache prefix | `planetlogi-student` | `planetlogi-parent` |
| Home-screen icon | `planetlogi-student-180.png` | `planetlogi-parent-180.png` |

The PNGs are full-bleed renders of each portal's `icon.svg`. Render them again if the SVG changes. Only static files are precached. `verify-web-portals.mjs` fails if a portal shares an icon or caches `/api/`.

## Release order

1. (Done 2026-12-30.) Create the Pages project, custom domain and DNS record. Set `STUDENT_API_UPSTREAM_ORIGIN`, `STUDENT_EXPECTED_ORIGIN` and `STUDENT_DEPLOY_ENV=production` on it.
2. (Done 2026-12-30.) Add the host to `ALLOWED_ORIGINS` on the VPS and recreate the API container.
3. (Done 2026-12-30.) Set the GitHub variables `CF_STUDENT_PAGES_PROJECT`, `STUDENT_SITE_ORIGIN` and `STUDENT_API_UPSTREAM_ORIGIN`. Run `deploy-portals.yml` for `student`.
4. (Done 2026-12-30.) Test the new host with a throwaway account.
5. (Done 2026-12-30.) Set `VITE_STUDENT_URL`. Run `deploy-web.yml`, then `deploy-portals.yml` for `parent` and `teacher`, plus `public` once it is deployed. Every one of these builds contains the link. This moves the public links.

## Rollback

- **Stop moving students:** delete `VITE_STUDENT_URL` and rerun every deploy in step 5. Deleting the variable changes nothing until then. Afterwards, check that the student link on the old site, Parent and Teacher no longer opens Learn. Accounts and progress work on both hosts throughout.
- **Bad Learn release:** promote the previous deployment of `planetlogi-student` in Cloudflare Pages, or redeploy the `portal-student-bundle-<sha>` artifact. Other portals are unaffected.
- **Isolation failure:** delete `VITE_STUDENT_URL`, then restrict the Pages project. Keep host-only cookies in place.

## Live check, 2026-12-30

Run against the first Learn deploy (`f8944e6`) with a throwaway family, deleted afterwards:

- The student signs in on Learn while the parent stays signed in on the parent host. Signing out of Learn leaves the parent signed in.
- Cookies are host-only, `HttpOnly` and `Secure`. A student gets 403 from the parent overview. Foreign and sibling origins get 403.
- Ten student pages open in Indonesian at 820 px without overflow.
- The offline cache holds 20 static files and no API responses. Opening offline shows the retry message and recovers.

Repeated on `a83fd45` after the links moved:

- Old student and parent bookmarks open on the new hosts, and unknown parameters are dropped. The old site still signs a student in and shows the link to Learn. The parent site links to Learn.
- A browser holding the previous release of the old site opened it, updated through its service worker, then followed a student bookmark to Learn.
- Learn recovers by itself on reconnecting.

The reviews after release found that these checks missed four things, fixed in the follow-up to #264: bookmarks lost their page when the visitor also had to sign in, a reconnection during a pending check was ignored, `teacher` was not redeployed in step 5, and `/report` moved parents to Learn. `/dashboard` still moves to Learn, because it is the student home.
