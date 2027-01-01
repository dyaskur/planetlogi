export type CurrencyKind = "SP" | "AC" | "XP" | "SCROLL";
export type CurrencyPillTone = "onDark" | "onLight";

export interface CurrencyPillProps {
  kind: CurrencyKind;
  value: string | number;
  label?: string;
  tone?: CurrencyPillTone;
}

const STYLE_MAP: Record<CurrencyKind, { icon: string; onDark: string; onLight: string }> = {
  SP: {
    icon: "★",
    onDark: "bg-amber-400/15 text-amber-300 border-amber-400/35",
    onLight: "bg-amber-100 text-amber-900 border-amber-400",
  },
  AC: {
    icon: "◉",
    onDark: "bg-cyan-400/15 text-cyan-300 border-cyan-400/35",
    onLight: "bg-cyan-100 text-cyan-900 border-cyan-400",
  },
  XP: {
    icon: "⚡",
    onDark: "bg-indigo-400/20 text-indigo-200 border-indigo-400/40",
    onLight: "bg-indigo-100 text-indigo-900 border-indigo-400",
  },
  SCROLL: {
    icon: "✦",
    onDark: "bg-emerald-400/15 text-emerald-300 border-emerald-400/35",
    onLight: "bg-emerald-100 text-emerald-900 border-emerald-400",
  },
};

export function CurrencyPill({ kind, value, label, tone = "onDark" }: CurrencyPillProps) {
  const style = STYLE_MAP[kind];
  const colorClass = tone === "onLight" ? style.onLight : style.onDark;
  return (
    <span
      data-kind={kind}
      className={`planetlogi-currency-pill inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-bold planetlogi-tabular ${colorClass}`}
    >
      <span aria-hidden="true">{style.icon}</span>
      <span>{value}</span>
      {label ? <span className="text-xs font-medium opacity-85">{label}</span> : null}
    </span>
  );
}
