# Teacher portal runbook (Phase 10 / #275)

`https://teacher.planetlogi.yaskur.net` serves `dist-portals/teacher` from the `planetlogi-teacher` Pages project. It proxies `/api/*` to the shared Go API, keeps its own host-only session and has no installable app. The old site is [retired](./learn-portal-runbook.md#the-old-site).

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
5. (Done 2026-12-30.) Set `VITE_TEACHER_URL`. Run `deploy-portals.yml` for `public`, `student` and `parent`. This moves the public links.

## Rollback

- **Stop sending teachers:** delete `VITE_TEACHER_URL` and rerun every deploy in step 5. The old site is gone, so teachers can then only use the teacher host directly.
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

## Counting requests per site

The API log records which site sent each request that has an `Origin` header. Browsers leave it out when a page reads from its own host, so on the portals this covers sign-ins and changes, not reads:

```bash
journalctl CONTAINER_NAME=planetlogi-api-prod -o cat --since "-1 day" | jq -rR 'fromjson? | select(.origin)
  | [.origin, .method, .route // .path, .status] | @tsv' | sort | uniq -c
```
