# Teacher portal runbook (Phase 10 / #275)

`https://teacher.planetlogi.yaskur.net` serves `dist-portals/teacher` from the `planetlogi-teacher` Pages project. It proxies `/api/*` to the shared Go API, keeps its own host-only session and has no installable app. The old site stays live. [learn-portal-runbook.md](./learn-portal-runbook.md) describes how old links move.

## Access

| Role | Teacher pages and class reports | School onboarding |
|---|---|---|
| `TEACHER` | Own classes | No |
| `SCHOOL_ADMIN` | Classes in their schools | No |
| `ADMIN` | All classes | Yes, in the admin app only |
| `STUDENT`, `PARENT`, `CONTENT_EDITOR` | No | No |

The API enforces these rules. The portal's role gate only decides what to show.

## Release order

1. (Done 2026-12-30.) Create the Pages project, custom domain and DNS record. Set `TEACHER_API_UPSTREAM_ORIGIN`, `TEACHER_EXPECTED_ORIGIN` and `TEACHER_DEPLOY_ENV=production` on it.
2. (Done 2026-12-30.) Add the host to `ALLOWED_ORIGINS` on the VPS and recreate the API container.
3. (Done 2026-12-30.) Set the GitHub variables `CF_TEACHER_PAGES_PROJECT`, `TEACHER_SITE_ORIGIN` and `TEACHER_API_UPSTREAM_ORIGIN`. Run `deploy-portals.yml` for `teacher`.
4. (Done 2026-12-30.) Test the new host with a throwaway school.
5. (Done 2026-12-30.) Set `VITE_TEACHER_URL`. Run `deploy-web.yml`, then `deploy-portals.yml` for `student` and `parent`, plus `public` once it is deployed. This moves the public links.

## Rollback

- **Stop moving teachers:** delete `VITE_TEACHER_URL` and rerun every deploy in step 5. Classes and reports work on both hosts throughout.
- **Bad teacher release:** promote the previous deployment of `planetlogi-teacher` in Cloudflare Pages, or redeploy the `portal-teacher-bundle-<sha>` artifact. Other portals are unaffected.
  Rehearsed 2026-12-30: rolling back from `a83fd45` to `302df95` took about 2 seconds and passed the smoke checks. Learn and Parent kept their own versions. The new release was then restored.
- **Isolation failure:** delete `VITE_TEACHER_URL`, then restrict the Pages project. Keep host-only cookies in place.

## Live check, 2026-12-30

Run against `f8944e6` with a throwaway school, deleted afterwards. Row counts matched before and after.

- A teacher created a class, imported two students, opened the heatmap and assigned work. The student saw the assignment on Learn in the same browser, and each session survived the other.
- The home and report pages fit at 375, 820 and 1440 px in both languages. The report printed to A4.
- A teacher and a school admin each got 403 from school onboarding. A teacher without membership was refused the class. A student saw no class report and got 403 from class data.
- Cookies are host-only, `HttpOnly` and `Secure`. Foreign and sibling origins get 403.

Repeated on `a83fd45` after the links moved. Old teacher bookmarks and old report links open on the new host. The old site still signs a teacher in and links to the new one. An `ADMIN` can also sign in and open the teacher page. That was checked live later the same day, and its session is separate from the admin site.

## When to split a portal into its own app

Keep all portals in `apps/web`, with one repository, one Go API and the current hostnames. Extract a single portal to `apps/<portal>` only when one of these keeps happening:

- Its releases are blocked by unrelated work in `apps/web`.
- It needs a dependency or framework version the others cannot take.
- A separate team owns it and its changes regularly conflict with others.

Before extracting, the portal must pass the same browser tests on the same hostname. Changing the API, repository or hostnames needs its own decision.

## When to retire the old site

The combined build on `planetlogi.yaskur.net` still serves signed-in visitors, old installed apps, pages shared by several roles, and unsent duel answers. Remove its routes one portal at a time, when all of these hold for that portal:

- Its new host has been the public link for at least 30 days. The links moved on 2026-12-30, so not before 2027-01-29.
- Signed-in use of its old routes is near zero for 14 days. The old site calls the API directly, so its `Origin` header identifies all of its requests. Count them as shown below.
- Login failures and errors on the new host are no higher than on the old one.
- A rollback of the new host has been rehearsed, and the last combined build is kept.

Run this on the API server. Raise `--since` to 14 days once the logs go back that far:

```bash
journalctl CONTAINER_NAME=planetlogi-api-prod -o cat --since "-1 day" | jq -rR 'fromjson? | select(.origin)
  | (.route // .path | ltrimstr("/api/v1")) as $r
  | (if .method == "GET" and .status < 400 then
       (if $r == "/auth/me" then "session check"
        elif $r | test("^/teacher/|^/reports/classes/") then "teacher read"
        elif $r == "/parent/digest/unsubscribe" then "other read"
        elif $r | test("^/parent/|^/reports/parent-insights|^/billing/subscription$|^/profile/digest-preferences$") then "parent read"
        elif $r == "/leaderboards/challenges" then "other read"
        elif $r | test("^/(bonus-gift|notifications)$|^/leaderboards/") then "student, shared page"
        elif $r | test("^/(badges|brain-galaxy|crew|customization|daily-orbit|duels|events|stories)(/|$)|^/(practice/mistakes|super-nova/hub|training/sessions/active)$|^/astro-quiz/papers/[^/]+$") then "student read"
        else "other read" end)
     elif .method | IN("POST", "PUT", "PATCH", "DELETE") then
       (if $r == "/auth/login" or $r == "/auth/refresh" then $r else "change" end)
     else empty end) as $kind
  | [.origin, $kind, .status] | @tsv' | sort | uniq -c
```

These are numbers of requests, not of people.

- **Use of the old site:** `session check` and `/auth/refresh` with status `200` mean that someone of any role was signed in. A renewed session shows only as a refresh. `teacher read`, `parent read` and `student read` load data that belongs to those portals. The API refuses `student read` routes to parents and teachers. `student, shared page` is the bell, the gift button and the leaderboard, which are not limited to student pages. It means that a student was signed in, not that a student page was open. `other read` is everything else, including public data such as the activity feed on the login page. It does not show which portal was used or that anyone was signed in.
- **Login failures:** for `/auth/login` and `/auth/refresh`, compare the share of each status between sites, not the totals. A `401` on refresh is normal for a signed-out visitor.
- **Errors:** compare the share of `5xx` on `change` lines. Browsers do not send `Origin` when a page reads from its own host, so failed reads on the new sites have no `origin` field and cannot be compared this way. A request that never reaches the API, such as a `502` from a portal's proxy, is not in these logs at all. Cloudflare does not store the function logs that show them, so an empty list afterwards does not mean there were none. To catch them, save the output of `wrangler pages deployment tail --project-name <project> --environment production --format json` while measuring. It can miss events under heavy load, and must be restarted after each deploy. Redirects happen in the browser and are not in these logs either.

The journal keeps API logs across deploys, but it is shared with the rest of the server, drops the oldest entries at its size limit, and can skip entries during a flood. Before relying on 14 days, check the date of the oldest entry (`journalctl CONTAINER_NAME=planetlogi-api-prod -o short | head -1`) and that `journalctl -u systemd-journald --grep Suppressed` lists nothing for that time.

Keep redirects for old bookmarks after the routes go. Then `planetlogi.yaskur.net` can switch to the `public` build. Retirement is not part of #275.
