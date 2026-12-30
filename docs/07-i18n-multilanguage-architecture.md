# 07 — Multi-Language & Localization Architecture (`en` & `id` First)

> **Owner Tracks**: `SHARED`, `FE`, `BE`, `CONTENT`  
> **Scope**: End-to-end bilingual architecture launching with **English (`en`)** and **Indonesian (`id`)**, architected cleanly so future locales (e.g., `zh-CN`, `ms`, `th`, `vi`) plug in without code rewrites.

---

## 1. Localization Pillars

PlanetLogi treats localization across **5 distinct layers** — UI translation alone is not enough for an elementary math platform:

1. **UI Chrome & Copy**: Navigation, buttons, modals, tooltips, error messages, notifications, emails, and gamification labels.
2. **Curriculum & Math Content**: Topic titles, skill names, question stems, hints, step-by-step worked solutions, HOTS heuristic names, and Self-Check objectives.
3. **Math Notation, Units & Currency Conventions**: Number formatting, decimal input tolerance, and culturally appropriate word-problem units/currency.
4. **Spoken Audio (TTS)**: Natural child-friendly read-aloud voices (`en` & `id`) with math-symbol verbalization.
5. **Rich Media**: Planet Stories 20-page narration/text overlays, Space Academy video tracks/subtitles, and Daily Star Badge trivia cards.

---

## 2. Routing, Locale Persistence & Resolution

- **URL Prefix Routing**: All web routes are locale-prefixed via TanStack Router (`apps/web/src/routes/$locale/...`), supporting `/en/...` and `/id/...` with **`i18next` (`react-i18next`)** bundled cleanly for static Cloudflare Pages deployment (Cloudflare Pages built-in SPA fallback; no `_redirects` catch-all rule).
- **Locale Resolution Priority**:
  1. Explicit URL prefix (`/en/` or `/id/`)
  2. Logged-in user's saved `preferredLocale` (from Parent/Student Settings)
  3. Cookie (`NEXT_LOCALE`)
  4. Browser `Accept-Language` header (`id*` → `id`, default fallback → `en`)
- **Seamless Switching**: Changing language in Settings or Login Screen updates the cookie, persists `PATCH /api/v1/profile/settings`, and preserves the user's current route without losing in-progress form state.

---

## 3. Conflict-Free Namespaced Translation Files

To enable multiple parallel frontend agents to add UI copy without merge conflicts, translation bundles in `packages/i18n/locales/` are split by domain namespace:

```text
packages/i18n/
├── config.ts                 # Supported locales: ['en', 'id'], defaultLocale: 'en'
├── scripts/check-i18n.ts     # CI validator: fails build on missing/extra keys or broken ICU vars
└── locales/
    ├── en/
    │   ├── common.json       # Nav, buttons, currencies, errors, dates
    │   ├── auth.json         # Login, OTP, password reset
    │   ├── dashboard.json    # 4-pillar hub, XP ranks, notifications
    │   ├── daily-orbit.json  # Daily Orbit, tiers, streaks, Cryo Shields
    │   ├── training.json     # Curricula, HOTS wheel, mastery tiers
    │   ├── player.json       # Question player, 4 math tools, feedback
    │   ├── academy.json      # Space Academy, Do & Learn, Self-Check
    │   ├── stories.json      # Planet Stories, 6 world names, reader controls
    │   ├── astro-quiz.json   # Exam categories, Supply Pods, print headers
    │   ├── social.json       # Star Duels, Star Crew, Leaderboards, Events
    │   ├── brain-galaxy.json # 5 zones, 25-min healthy cap notices
    │   ├── portals.json      # Parent, Teacher, Admin CMS copy
    │   └── billing.json      # Pricing, checkout, subscription management
    └── id/
        └── (exact mirror of all JSON namespaces above)
```

- **ICU MessageFormat** is mandatory for plurals, counts, and interpolation (e.g., `{count, plural, =1 {1 Star Point} other {# Star Points}}` in `en`, `{count} Poin Bintang` in `id`).
- **UI Layout Resilience**: Indonesian copy is typically **15–25% longer** than English. All buttons, nav pills, and badges MUST allow wrapping or responsive padding without clipping at `375px` mobile widths.

---

## 4. Bilingual Math Content & Notation Rules

### 4.1 Database Localization Pattern
- Dynamic content tables (`Question`, `Skill`, `Topic`, `StoryChapter`, `BadgeTrivia`, `Event`) store localized fields in a structured JSONB column (`translations: Record<LocaleCode, LocalizedPayload>`) validated by Zod schemas on write, indexed with GIN if full-text search is needed.
- **Publish Gate**: A Question, Lesson, or Story CANNOT transition from `IN_REVIEW` → `PUBLISHED` in Admin CMS unless **both `en` and `id`** payloads pass schema validation.
- **Runtime Fallback**: If a newly added future locale (e.g., `ms`) lacks a translation for a specific record, the API falls back gracefully to `en` and attaches `fallbackLocaleUsed: "en"` metadata for CMS tracking.

### 4.2 Math Number, Decimal & Currency Localization
| Convention | English (`en`) | Indonesian (`id`) | Grader Behavior |
|---|---|---|---|
| **Decimal Display** | `3.5` | `3,5` | **Grader accepts BOTH `3.5` and `3,5`** for single-decimal answers so students using either mobile keyboard are never penalized! |
| **Thousands Separator** | `1,250` or `1 250` | `1.250` or `1 250` | Display uses locale-appropriate separator; strip spaces; disambiguate via `inputType` (`integer` vs `decimal`) |
| **Currency in Word Problems** | `$12` (or `12 dollars`) | `Rp12.000` (localized realistic denominations via template multiplier!) | Procedural templates define locale-specific currency multipliers (e.g., `$1` ↔ `Rp10.000` or `Rp5.000`) so Indonesian money problems feel natural |
| **Units** | Metric (`cm`, `m`, `kg`, `l`, `ml`) across both `en` & `id` | Metric (`cm`, `m`, `kg`, `l`, `ml`) | Consistent metric standard across Kurikulum Merdeka, Singapore MOE, and Cambridge |
| **Character Names** | Culturally inclusive names (*Rina, Budi, Maya, Lucas, Siti, Ethan*) | Same inclusive names | Shared cleanly across both locales |

---

## 5. Bilingual Text-to-Speech (TTS) & Video Strategy

### 5.1 TTS Read-Aloud Pipeline
- **Phase 1 (Immediate)**: Browser `window.speechSynthesis` selecting `en-US`/`en-GB` or `id-ID` voices with gentle speed (`rate: 0.92` for Grades 1–2, `1.0` for Grades 3–6).
- **Phase 4 (Production Neural TTS)**: Server endpoint `POST /api/v1/tts/synthesize` hashes `(locale, normalizedTtsText, voiceId)` → serves cached MP3/Opus audio from S3/R2 CDN.
- **Math Verbalizer** (`apps/api/internal/mathengine/tts_verbalizer.go`, mirrored helper for browser fallback): Converts symbols prior to speech synthesis:
  - `+` → `"plus"` (`en`) / `"ditambah"` (`id`)
  - `−` → `"minus"` (`en`) / `"dikurangi"` (`id`)
  - `×` → `"times"` (`en`) / `"dikali"` (`id`)
  - `÷` → `"divided by"` (`en`) / `"dibagi"` (`id`)
  - `=` → `"equals"` (`en`) / `"sama dengan"` (`id`)
  - `3/4` → `"three quarters"` (`en`) / `"tiga per empat"` (`id`)

### 5.2 Space Academy Videos & Planet Stories
- **Videos**: Support dual audio tracks or separate `videoUrl.en` / `videoUrl.id` with mandatory WebVTT closed captions (`en.vtt` & `id.vtt`) for noisy classrooms or hearing accessibility.
- **Planet Stories**: Illustrations stay completely **text-free** inside the artwork images; dialogue bubbles and narration panels render dynamically as crisp HTML/SVG overlays per locale so one artwork set powers unlimited languages!

---

## 6. Translation QA Workflow

1. **Automated CI Gate (`pnpm i18n:check`)**: Runs on every PR to verify 100% key parity between `locales/en/*.json` and `locales/id/*.json` and valid ICU syntax.
2. **Pedagogical Terminology Glossary**: Maintained in `packages/i18n/GLOSSARY.md` so math terms stay consistent across all agents and content editors (e.g., *Fraction* = *Pecahan*, *Remainder* = *Sisa*, *Perimeter* = *Keliling*, *Area* = *Luas*, *Bar Model* = *Model Batang*, *Place Value* = *Nilai Tempat*, *LCM/GCF* = *KPK/FPB*).

### 6.1 Names kept in English in Indonesian UI

The following names are intentionally kept in English when the locale is `id`:

- Brand: **PlanetLogi** (including the `PlanetLogi •` print footer and product/plan name **PlanetLogi Galaxy All-Access**).
- Mode and feature names: **Super Nova**, **Super Sight**, **Super Warp**, **Star Crew**.
- Acronym: **HOTS** (the Indonesian explanations around it are still translated).
- Compact symbols, units, and abbreviations: **SP**, **AC**, **Q** (question), **G** (grade), **cm/m/kg**, numeric place labels (`x`, `y`), and language codes/endonyms (**EN**, **ID**, **English**, **Bahasa Indonesia**).
- User-authored content: approved Creator Challenge entries stay in the language the student wrote; curated sample entries are localized by the API for the active locale.

Everything else a child sees on student pages must resolve through `packages/i18n/locales/{en,id}`.

### 6.2 Hardcoded JSX literal gate

`pnpm i18n:check:packages` (and `pnpm i18n:check`) also runs `packages/i18n/scripts/check-jsx-literals.mjs`, a TypeScript AST scanner over non-test `*.tsx` files in `apps/web/src` (with pinned legacy baseline) and `apps/admin/src` (zero legacy exemptions) for whichever app source directories are present (failing closed if neither exists):

- It fails on alphabetic JSX text nodes, user-facing literal attributes (`placeholder`, `aria-label`, `aria-description`, `title`, `alt`, `label`, and related aria text attrs), and literal child expressions such as `{ok ? "Yes" : t("no")}`.
- The script keeps an explicit allowlist for the intentional kept-English names and symbols above (`KEPT_ENGLISH_NAMES`, `KEPT_SYMBOLS_AND_UNITS`), plus an exact file+kind+text `LEGACY_BASELINE` for pre-existing strings owned by other workstreams (for example, Issue #170's Orbit Streak page). New code must use `t()` or not add literals to the baseline.
- `<style>` and `<script>` blocks, comments, numbers, emoji, and punctuation-only symbols are ignored.
- `packages/i18n/scripts/check-jsx-literals.test.mjs` covers new-literal failures, allowed names/symbols, baseline scoping, and the current repository scan.

---

## 7. Landing page rendering and accessibility

The web build runs `scripts/prerender-marketing.mjs` after Vite. It renders the same `LandingView` and locale resources as the browser, using React static markup. Each locale gets `dist/{locale}/landing.html` and `dist/{locale}.html`. Cloudflare Pages serves those files at `/{locale}/landing` and `/{locale}` without a redirect, redirects `/{locale}/landing/` and `/{locale}/landing.html` to the slashless URL, and keeps unmatched routes on the built-in SPA fallback. Both files point to the canonical `/{locale}/landing` and include English, Indonesian and x-default alternates, Open Graph, Twitter and JSON-LD metadata. Set `SITE_ORIGIN` at build time to override `https://planetlogi.com`.

Do not restore the old `_redirects` catch-all: the repository no longer ships `apps/web/public/_redirects`. Wrangler rejects `/* /index.html 200` as an infinite redirect loop because Pages strips `/index.html`, and Cloudflare Pages already falls back to root `index.html` for unmatched paths such as `/id/dashboard` when no top-level `404.html` exists. Do not add a top-level 404 page without retesting that fallback.

The project registers TanStack routes manually in `src/router.tsx`. The locale index and landing routes both mount `LandingPage` from the marketing directory. The existing `createRoot` entry replaces the static HTML on startup. Standard anchors request each destination directly, so crawlers and direct visits get that page's metadata. Reading the prerendered landing HTML and standard navigation works without scripts; the interactive demo and app routes such as `/login` and `/pricing` require JavaScript.

The demo uses a visible localized label, a description linked to the question, native Enter submission and a persistent polite status region. The feedback child changes on each attempt. Grade labels use the shared grade translation. Narrow screens move secondary actions into the overflow menu.

The PWA service worker precaches only the root `index.html` shell, so the navigation fallback denies localized marketing document URLs (`/en`, `/id`, `/en/landing`, `/id/landing` and their `.html` variants) and lets Cloudflare Pages deliver their localized metadata. App routes such as `/en/daily-orbit` and the offline start URL `/` still use the precached shell.

### Deployment smoke test

Build with `pnpm --filter @planetlogi/web build`. Run `pnpm dlx wrangler pages dev apps/web/dist --port 8788` locally or set `E2E_BASE_URL` to the deployed preview. Use the same `SITE_ORIGIN` value for the test and build.

```sh
LANDING_SMOKE=1 E2E_BASE_URL=http://127.0.0.1:8788 pnpm test:e2e landing-a11y-seo --project=chromium-desktop --workers=1
```

The smoke run checks generated files and served HTML with JavaScript disabled, then exercises the interactive demo, locale links, client routing and navigation at 375, 768 and 1440 CSS pixels. Check spoken feedback separately with a screen reader on a touch device.

## PlanetLogi public changelog

Open `/id/whats-new` or `/en/whats-new`. Share one entry with its stable fragment, for example `/id/whats-new#update-2026-12-27`. UI strings live in both `whats-new.json` namespaces. Editorial content lives in `apps/web/src/routes/$locale/whats-new/entries.json`, newest first.

- For a regular update, copy the `update` entry and update its unique slug, publish date, and cards. Publish only when there is a substantial, meaningful batch of user-visible changes. There is no fixed schedule. Group related changes by what a learner, parent or teacher can do. Use three to five illustrated highlights, then include other user-visible changes as short entries without media. Use category `fix` for the collapsible list of resolved issues. Do not count content still awaiting approval as available. An AI assistant can draft both translations from merged changes. Check the claims and links against the shipped product before merging.
- Create a major release only on explicit request. There is no timer or minimum interval. Save one object like the example below outside the public directory and run `pnpm changelog:release /path/to/draft.json`. This validates and prepends the entry locally. Review the diff and screenshots in a PR. Neither this command nor the capture script deploys anything. Entries become public with the web build, regardless of their date.
- Run `pnpm i18n:check` for dates, unique IDs, bilingual copy, alt text and asset references. Preview the page in both languages at 375, 768 and 1440 pixels. Keep existing IDs and image paths stable.

Example draft structure (replace the sample content and date before use)

```json
{
  "id": "academy-tour",
  "kind": "release",
  "date": "2026-12-27",
  "items": [{
    "category": "feature",
    "route": "academy",
    "title": { "en": "Explore a lesson", "id": "Jelajahi pelajaran" },
    "summary": { "en": "Follow the example at your own pace.", "id": "Ikuti contoh sesuai kecepatanmu." },
    "media": {
      "src": "academy",
      "alt": { "en": "New lesson view", "id": "Tampilan pelajaran baru" },
      "before": { "src": "academy-old", "alt": { "en": "Previous lesson view", "id": "Tampilan pelajaran lama" } }
    }
  }]
}
```

For a new page omit `before`. For text alone omit `media`. Use real screenshots with synthetic accounts only. Capture both versions using the same scene, language and 1200 × 750 viewport. With Playwright Chromium installed and the web app running locally, run `node scripts/capture-changelog.mjs <slug> http://127.0.0.1:5173`. It writes Academy, clock movie, report, Brain Galaxy and Help images to `apps/web/public/changelog/<slug>/{en,id}-<scene>.webp`. Append a locale and scene such as `id-clock` as the last argument to recapture a single image. Rename the previous captures to `{en,id}-<scene>-old.webp` before repeating on the new build. Adapt the scene list for other routes. Inspect every image for personal information and remove unused captures before committing.
