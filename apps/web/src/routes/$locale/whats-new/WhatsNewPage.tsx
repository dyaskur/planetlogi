import { useRef, useState } from "react";
import { BookOpen, CalendarDays, Check, ChevronsLeftRight, Link2, Maximize2, Rocket, Sparkles, Wrench, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import { buildPortalUrl, type PortalKey } from "../../../config/portalUrls";
import entries from "./entries.json";

export type WhatsNewPortalMode = "all" | "public" | "student" | "parent" | "teacher";

type ResolvedChangelogLink =
  | { kind: "local"; href: string }
  | { kind: "external"; href: string; owner: Exclude<PortalKey, "public" | "admin"> }
  | { kind: "chooser"; href: string }
  | { kind: "unavailable" };

const SHARED_CHANGELOG_ROUTES = new Set(["help", "whats-new"]);

function getChangelogRouteOwner(route: string): Exclude<PortalKey, "public" | "admin"> | "shared" {
  const top = route.split(/[/?#]/)[0] ?? "";
  if (SHARED_CHANGELOG_ROUTES.has(top)) return "shared";
  if (top === "teacher") return "teacher";
  if (top === "parent") return "parent";
  return "student";
}

function resolveChangelogLink(
  route: string,
  locale: Locale,
  portalMode: WhatsNewPortalMode
): ResolvedChangelogLink {
  const owner = getChangelogRouteOwner(route);
  if (portalMode === "all" || owner === "shared" || owner === portalMode) {
    return { kind: "local", href: `/${locale}/${route}` };
  }
  const externalUrl = buildPortalUrl(owner, locale, "home");
  if (externalUrl) {
    return { kind: "external", href: externalUrl, owner };
  }
  if (portalMode === "public") {
    return { kind: "chooser", href: `/${locale}/portals` };
  }
  return { kind: "unavailable" };
}

function portalTitleKey(owner: Exclude<PortalKey, "public" | "admin">): string {
  switch (owner) {
    case "student":
      return "portals:portalShell.learnTitle";
    case "parent":
      return "portals:portalShell.parentTitle";
    case "teacher":
      return "portals:portalShell.teacherTitle";
  }
}

type Picture = { src: string; alt: Record<Locale, string> };
type Media = Picture & { before?: Picture };
type ChangelogItem = {
  category: string;
  route: string;
  title: Record<Locale, string>;
  summary: Record<Locale, string>;
  helpLink?: string;
  media?: Media;
};
type ChangelogEntry = { id: string; date: string; kind: string; items: ChangelogItem[] };
const changelog = entries as unknown as ChangelogEntry[];
const filters = ["all", "content", "feature", "improvement", "fix"] as const;
const control = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-bold cursor-pointer hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300";

function Screenshot({ media, base, locale }: { media: Media; base: string; locale: Locale }) {
  const { t } = useTranslation("whats-new");
  const [split, setSplit] = useState(50);
  const dialog = useRef<HTMLDialogElement>(null);
  const before = media.before;
  const src = (picture: Picture) => base + picture.src + ".webp";
  const view = (large: boolean) => (
    <div className={large ? "min-w-[min(900px,150vw)]" : ""}>
      <div className="relative overflow-hidden rounded-xl border border-indigo-300/25">
        <img src={src(media)} alt={media.alt[locale]} width={1200} height={750} loading="lazy" className="block h-auto w-full" />
        {before && (
          <>
            <img src={src(before)} alt={before.alt[locale]} width={1200} height={750} loading="lazy" className="absolute inset-0 h-full w-full" style={{ clipPath: "inset(0 " + (100 - split) + "% 0 0)" }} />
            <span className="absolute inset-y-0 w-1 -translate-x-1/2 bg-white" style={{ left: split + "%" }}>
              <ChevronsLeftRight aria-hidden className="absolute top-1/2 left-1/2 size-9 -translate-1/2 rounded-full bg-white p-1 text-indigo-950 shadow" />
            </span>
            <input type="range" aria-label={t("compare.sliderLabel")} value={split}
              onChange={e => setSplit(e.target.valueAsNumber)}
              className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
          </>
        )}
        {!large && (
          <button className={control + " absolute right-2 bottom-2 bg-slate-950/90 text-white hover:bg-indigo-800!"}
            onClick={() => dialog.current?.showModal()}>
            <Maximize2 size={16} aria-hidden />{t("media.zoom")}
          </button>
        )}
      </div>
    </div>
  );
  const toggles = before && (
    <div className="flex justify-center gap-2">
      <button className={control + " aria-pressed:bg-indigo-600"} aria-pressed={split === 100} onClick={() => setSplit(100)}>{t("compare.before")}</button>
      <button className={control + " aria-pressed:bg-indigo-600"} aria-pressed={split === 0} onClick={() => setSplit(0)}>{t("compare.after")}</button>
    </div>
  );
  return (
    <div className="min-w-0 rounded-xl focus-within:ring-2 focus-within:ring-cyan-300">
      {view(false)}
      {toggles}
      <dialog ref={dialog} data-theme-keep-dark="" aria-label={media.alt[locale]} className="m-auto w-[96vw] max-w-6xl rounded-2xl bg-[#101733] p-3 text-white backdrop:bg-black/80">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm">{media.alt[locale]}</span>
          <button className={control} aria-label={t("media.close")} onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <div className="max-h-[70dvh] overflow-auto focus-within:ring-2">{view(true)}</div>
        {toggles}
      </dialog>
    </div>
  );
}

function Share({ id }: { id: string }) {
  const { t } = useTranslation("whats-new");
  const [status, setStatus] = useState("");
  async function copy() {
    const url = new URL(window.location.href);
    url.hash = id;
    url.search = "";
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus("copied");
    } catch {
      setStatus(url.href);
    }
  }
  return (
    <div className="min-w-0">
      <button className={control + " text-cyan-200"} onClick={copy} aria-live="polite">
        {status === "copied" ? <Check size={16} /> : <Link2 size={16} />}
        {t(status === "copied" ? "actions.copied" : "actions.copyLink")}
      </button>
      {status && status !== "copied" && <input readOnly aria-label={t("actions.copyLink")} className="block min-h-11 max-w-full bg-slate-900" value={status} onFocus={e => e.target.select()} />}
    </div>
  );
}

export function WhatsNewPage({
  locale,
  portalMode = "all",
}: {
  locale: Locale;
  portalMode?: WhatsNewPortalMode;
}) {
  const { t } = useTranslation(["whats-new", "portals"]);
  const [filter, setFilter] = useState<string>("all");
  const date = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-GB", { dateStyle: "long", timeZone: "UTC" });
  return (
    <div className="mx-auto max-w-5xl space-y-7 pb-12">
      <header className="relative isolate overflow-hidden rounded-3xl border border-indigo-300/25 bg-linear-to-br from-indigo-900 via-indigo-950 to-[#102542] p-6 sm:p-10">
        <Rocket className="absolute -right-4 -bottom-8 -z-10 size-52 -rotate-12 text-cyan-300/10 sm:right-10" aria-hidden />
        <h1 className="flex items-center gap-3 text-3xl font-black tracking-tight sm:text-5xl">
          <Sparkles className="shrink-0 text-amber-300" aria-hidden />{t("title")}
        </h1>
        <p className="mt-4 max-w-xl text-base text-indigo-100">{t("subtitle")}</p>
      </header>
      <div role="group" aria-label={t("filterLabel")} className="flex flex-wrap gap-2">
        {filters.filter(key => key === "all" || changelog.some(entry => entry.items.some(item => item.category === key))).map(key => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}
            className={control + " border border-indigo-300/20 bg-indigo-950 text-indigo-100 aria-pressed:bg-cyan-300 aria-pressed:text-slate-950"}>
            {t("filters." + key)}
          </button>
        ))}
      </div>
      {changelog.map(entry => {
        const items = entry.items.filter(item => filter === "all" || item.category === filter);
        if (!items.length) return null;
        const highlights = items.filter(item => item.media);
        const more = items.filter(item => !item.media && item.category !== "fix");
        const fixes = items.filter(item => !item.media && item.category === "fix");
        const list = (updates: typeof items) => (
          <ul className="divide-y divide-indigo-300/20">
            {updates.map(item => {
              const target = resolveChangelogLink(item.route, locale, portalMode);
              return (
                <li key={item.title.en} className="py-3">
                  {target.kind === "unavailable" ? (
                    <span className="inline-flex min-h-11 items-center font-bold text-slate-100">
                      {item.title[locale]}
                    </span>
                  ) : (
                    <a href={target.href} className="inline-flex min-h-11 items-center font-bold text-cyan-200 hover:underline">
                      {item.title[locale]} <span aria-hidden className="ml-2">→</span>
                    </a>
                  )}
                  <p className="leading-relaxed text-slate-300">{item.summary[locale]}</p>
                  {item.helpLink ? (
                    <a
                      data-testid="whats-new-help-link"
                      href={"/" + locale + "/" + item.helpLink}
                      className="inline-flex min-h-11 items-center text-sm font-bold text-cyan-200 hover:underline"
                    >
                      {t("actions.helpLink")}
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        );
        const fixList = (updates: typeof items) => (
          <ul className="space-y-2 py-3 text-sm leading-relaxed text-slate-300">
            {updates.map(item => (
              <li key={item.title.en} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-cyan-300" />
                <span><span className="font-semibold text-slate-100">{item.title[locale]}</span> — {item.summary[locale]}</span>
              </li>
            ))}
          </ul>
        );
        return (
          <section key={entry.id} id={entry.id} className="scroll-mt-28">
            <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-cyan-200"><CalendarDays size={16} />{t("kind." + entry.kind)} · {t("count", { count: items.length })}</p>
                <h2 className="mt-1 text-xl font-extrabold">{date.format(new Date(entry.date))}</h2>
              </div>
              <Share id={entry.id} />
            </header>
            <div className="space-y-5">
              {highlights.map(item => {
                const Icon = item.category === "content" ? BookOpen : item.category === "feature" ? Sparkles : Wrench;
                return (
                  <article key={item.title.en} className="grid items-center gap-5 rounded-3xl border border-indigo-300/20 bg-[#141c40] p-5 shadow-lg sm:p-7 md:has-[img]:grid-cols-[4fr_5fr]">
                    <div>
                      <p className="flex items-center gap-2 text-sm font-bold text-amber-200"><Icon size={17} aria-hidden />{t("filters." + item.category)}</p>
                      <h3 className="mt-3 text-2xl font-extrabold leading-tight">{item.title[locale]}</h3>
                      <p className="mt-3 leading-relaxed text-slate-300">{item.summary[locale]}</p>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        {(() => {
                          const target = resolveChangelogLink(item.route, locale, portalMode);
                          if (target.kind === "local") {
                            return (
                              <a className={control + " bg-indigo-600 text-white hover:bg-indigo-500!"} href={target.href}>
                                {t("actions.tryNow")}
                              </a>
                            );
                          }
                          if (target.kind === "external") {
                            return (
                              <a className={control + " bg-indigo-600 text-white hover:bg-indigo-500!"} href={target.href}>
                                {t("portals:portalShell.openExpectedPortal", {
                                  portal: t(portalTitleKey(target.owner)),
                                })}
                              </a>
                            );
                          }
                          if (target.kind === "chooser") {
                            return (
                              <a className={control + " bg-indigo-600 text-white hover:bg-indigo-500!"} href={target.href}>
                                {t("portals:portalChooser.badge")}
                              </a>
                            );
                          }
                          return null;
                        })()}
                        {item.helpLink ? (
                          <a
                            data-testid="whats-new-help-link"
                            className={control + " text-cyan-200"}
                            href={"/" + locale + "/" + item.helpLink}
                          >
                            {t("actions.helpLink")}
                          </a>
                        ) : null}
                      </div>
                    </div>
                    {item.media && <Screenshot media={item.media} locale={locale} base={"/changelog/" + entry.id + "/" + locale + "-"} />}
                  </article>
                );
              })}
              {more.length > 0 && (
                <div className="rounded-3xl border border-indigo-300/20 bg-[#141c40] p-5 sm:p-7">
                  <h3 className="text-xl font-extrabold">{t("more")}</h3>
                  {list(more)}
                </div>
              )}
              {fixes.length > 0 && (
                <details key={filter} open={filter === "fix"} className="rounded-3xl border border-indigo-300/20 bg-[#141c40] px-5 py-2 sm:px-7">
                  <summary className="min-h-11 cursor-pointer py-3 text-lg font-bold">{t("fixes", { count: fixes.length })}</summary>
                  {fixList(fixes)}
                </details>
              )}
            </div>
          </section>
        );
      })}
      <footer className="text-center text-sm text-slate-300">
        <p>{t("cadenceNote")}</p>
        <a className={control + " text-cyan-200"} href={"/" + locale + "/help"}>{t("footerHelpLink")}</a>
      </footer>
    </div>
  );
}
