import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Check, Palette } from "lucide-react";
import {
  PLANETLOGI_THEMES,
  getThemeDefinition,
  type ThemeDefinition,
  type ThemeGroup,
  type ThemeId,
} from "@planetlogi/ui/themes";
import { useThemeStore } from "../../store/themeStore";

const GROUPS: readonly ThemeGroup[] = ["cosmic", "bright"] as const;
const ORDERED_THEMES: readonly ThemeDefinition[] = GROUPS.flatMap((group) =>
  PLANETLOGI_THEMES.filter((item) => item.group === group)
);

function ThemeSwatchDot({ theme }: { theme: ThemeDefinition }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 shrink-0 rounded-full border border-white/50 shadow-sm"
      style={{
        background: `linear-gradient(135deg, ${theme.swatch.bg} 42%, ${theme.swatch.primary} 42%, ${theme.swatch.accent} 100%)`,
      }}
    />
  );
}

export interface ThemeSwitcherProps {
  variant?: "popover" | "grid";
  className?: string;
  align?: "left" | "right";
}

export function ThemeSwitcher({
  variant = "popover",
  className = "",
  align = "right",
}: ThemeSwitcherProps) {
  const { t } = useTranslation("common");
  const { theme: activeTheme, saving, saveError, savedNonce, selectTheme } = useThemeStore();
  const [open, setOpen] = useState(false);
  const [resolvedAlign, setResolvedAlign] = useState<"left" | "right">(align);
  const [showSaved, setShowSaved] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const radioRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelId = useId();
  const initialNonceRef = useRef(savedNonce);

  useEffect(() => {
    if (savedNonce === initialNonceRef.current) return;
    initialNonceRef.current = savedNonce;
    setShowSaved(true);
    const timer = window.setTimeout(() => setShowSaved(false), 2500);
    return () => window.clearTimeout(timer);
  }, [savedNonce]);

  useEffect(() => {
    if (!open || variant !== "popover") return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, variant]);

  const activeDef = getThemeDefinition(activeTheme);
  const focusRing =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#22D3EE)]";

  function handleSelect(id: ThemeId, closePopover = true) {
    if (saving && id === activeTheme) return;
    void selectTheme(id);
    if (variant === "popover" && closePopover) {
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  function handleRadioKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentId: ThemeId) {
    const idx = ORDERED_THEMES.findIndex((item) => item.id === currentId);
    if (idx === -1) return;

    let nextIdx: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIdx = (idx + 1) % ORDERED_THEMES.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + ORDERED_THEMES.length) % ORDERED_THEMES.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = ORDERED_THEMES.length - 1;
    }

    if (nextIdx === null) return;
    event.preventDefault();
    const nextTheme = ORDERED_THEMES[nextIdx]!;
    handleSelect(nextTheme.id, false);
    radioRefs.current[nextTheme.id]?.focus();
  }

  function togglePopover() {
    setOpen((prev) => {
      const nextOpen = !prev;
      if (nextOpen && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        // On desktop popovers (288px wide), flip alignment if right-aligning would clip the left edge.
        if (align === "right" && rect.right < 304) {
          setResolvedAlign("left");
        } else if (align === "left" && typeof window !== "undefined" && window.innerWidth - rect.left < 304) {
          setResolvedAlign("right");
        } else {
          setResolvedAlign(align);
        }
      }
      return nextOpen;
    });
  }

  if (variant === "grid") {
    return (
      <div className={`space-y-4 ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[var(--pl-fg)]">
              <Palette className="h-5 w-5 text-[var(--pl-accent)]" aria-hidden="true" />
              <span>{t("theme.title")}</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--pl-fg-muted)]">{t("theme.subtitle")}</p>
          </div>
          {showSaved && !saveError ? (
            <span
              role="status"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {t("theme.saved")}
            </span>
          ) : null}
        </div>

        <div role="radiogroup" aria-label={t("theme.title")} className="space-y-4">
          {GROUPS.map((group) => {
            const items = ORDERED_THEMES.filter((item) => item.group === group);
            const groupHeadingId = `${panelId}-grid-group-${group}`;
            return (
              <div key={group} role="group" aria-labelledby={groupHeadingId} className="space-y-2">
                <p
                  id={groupHeadingId}
                  className="text-xs font-bold uppercase tracking-wider text-[var(--pl-fg-subtle)]"
                >
                  {t(`theme.groups.${group}`)}
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {items.map((item) => {
                    const selected = item.id === activeTheme;
                    const isLight = item.mode === "light";
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          radioRefs.current[item.id] = el;
                        }}
                        type="button"
                        role="radio"
                        tabIndex={selected ? 0 : -1}
                        aria-checked={selected}
                        onClick={() => handleSelect(item.id)}
                        onKeyDown={(e) => handleRadioKeyDown(e, item.id)}
                        data-theme-keep-dark={isLight ? undefined : ""}
                        className={`group flex min-h-14 flex-col gap-2 rounded-2xl border-2 p-3.5 text-left transition cursor-pointer ${focusRing}`}
                        style={{
                          backgroundColor: item.swatch.bg,
                          borderColor: selected ? item.swatch.primary : item.swatch.surface,
                          color: isLight ? "#0F172A" : "#F8FAFC",
                        }}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-sm font-extrabold">
                            <ThemeSwatchDot theme={item} />
                            <span>{t(`theme.names.${item.id}`)}</span>
                          </span>
                          {selected ? (
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: item.swatch.primary,
                                color: "#FFFFFF",
                              }}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </span>
                          ) : null}
                        </div>
                        <span
                          className="text-xs leading-snug"
                          style={{ color: isLight ? "#475569" : "#CBD5E1" }}
                        >
                          {t(`theme.descriptions.${item.id}`)}
                        </span>
                        <span className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
                          <span
                            className="h-3 w-6 rounded-full"
                            style={{ backgroundColor: item.swatch.primary }}
                          />
                          <span
                            className="h-3 w-4 rounded-full"
                            style={{ backgroundColor: item.swatch.accent }}
                          />
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{ backgroundColor: item.swatch.gold }}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {saveError ? (
          <p role="alert" className="text-xs font-semibold text-amber-300">
            {t("theme.saveError")}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t("theme.openPicker", { theme: t(`theme.names.${activeTheme}`) })}
        onClick={togglePopover}
        className={`flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-[var(--pl-border)] bg-[var(--pl-surface-elevated)]/60 px-2.5 text-xs font-bold text-[var(--pl-fg)] hover:bg-[var(--pl-surface-hover)] cursor-pointer ${focusRing}`}
      >
        <ThemeSwatchDot theme={activeDef} />
        <Palette className="h-4 w-4 shrink-0 text-[var(--pl-accent)]" aria-hidden="true" />
      </button>

      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label={t("theme.title")}
          className={`fixed inset-x-3 top-[4.25rem] z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-[var(--pl-border-strong)] bg-[var(--pl-surface-solid)] p-3 shadow-2xl sm:inset-x-auto sm:top-full sm:mt-2 sm:w-72 sm:absolute ${
            resolvedAlign === "left" ? "sm:left-0" : "sm:right-0"
          }`}
        >
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[var(--pl-fg-muted)]">
            {t("theme.title")}
          </p>
          <div role="radiogroup" aria-label={t("theme.title")} className="space-y-3">
            {GROUPS.map((group) => {
              const items = ORDERED_THEMES.filter((item) => item.group === group);
              const groupHeadingId = `${panelId}-popover-group-${group}`;
              return (
                <div key={group} role="group" aria-labelledby={groupHeadingId} className="space-y-1">
                  <p
                    id={groupHeadingId}
                    className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--pl-fg-subtle)]"
                  >
                    {t(`theme.groups.${group}`)}
                  </p>
                  <div className="grid grid-cols-1 gap-1">
                    {items.map((item) => {
                      const selected = item.id === activeTheme;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            radioRefs.current[item.id] = el;
                          }}
                          type="button"
                          role="radio"
                          tabIndex={selected ? 0 : -1}
                          aria-checked={selected}
                          onClick={() => handleSelect(item.id)}
                          onKeyDown={(e) => handleRadioKeyDown(e, item.id)}
                          className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-bold transition cursor-pointer ${focusRing} ${
                            selected
                              ? "bg-[var(--pl-primary)] text-[var(--pl-primary-fg)] planetlogi-keep-white"
                              : "text-[var(--pl-fg)] hover:bg-[var(--pl-surface-elevated)]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <ThemeSwatchDot theme={item} />
                            <span>{t(`theme.names.${item.id}`)}</span>
                          </span>
                          {selected ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {saveError ? (
            <p role="alert" className="mt-2 px-1 text-[11px] font-semibold text-amber-300">
              {t("theme.saveError")}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
