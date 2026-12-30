# Learn portal and family apps runbook (Phase 9 / #274)

`https://learn.planetlogi.yaskur.net` serves `dist-portals/student` from the `planetlogi-student` Pages project. It proxies `/api/*` to the shared Go API and keeps its own host-only session.

## The old site

`planetlogi.yaskur.net` used to serve the combined build with every portal in it. It had no real users, so it was retired without a waiting period. The address now serves the `public` build from the same `planetlogi` Pages project: landing, pricing, help, what's new and a page to choose a portal.

- `/login`, `/register` and pages shared by several roles show the portal chooser. `/admin` redirects to the admin site. Other old addresses show "not found".
- `/sw.js` on that address removes the copy that the old site saved in browsers. Keep it: a browser may come back much later.
- Progress lives in PostgreSQL and appears after signing in on the new site. Unsent duel answers, practice filters and dismissed tours stayed in the old site's browser storage and are not copied.
- **Set up:** the GitHub variables `CF_PUBLIC_PAGES_PROJECT=planetlogi`, `PUBLIC_SITE_ORIGIN=https://planetlogi.yaskur.net` and `PUBLIC_API_UPSTREAM_ORIGIN=https://api.yaskur.net`. `deploy-portals.yml` deploys it.
- **Rollback:** promote the last combined deployment of `planetlogi` in Cloudflare Pages. It lasts until the next `public` deploy, so also delete `CF_PUBLIC_PAGES_PROJECT`.

The combined build still exists for local development (`pnpm dev`) and tests. It is not deployed.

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
5. (Done 2026-12-30.) Set `VITE_STUDENT_URL`. Run `deploy-portals.yml` for `public`, `parent` and `teacher`. Every one of these builds contains the link. This moves the public links.

## Rollback

- **Stop moving students:** delete `VITE_STUDENT_URL` and rerun every deploy in step 5. Deleting the variable changes nothing until then. Afterwards, check that the public site's portal chooser marks the student card as unavailable, and that Parent and Teacher no longer link to Learn. This does not bring student pages back to the public site: students can then only use the Learn address directly.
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
