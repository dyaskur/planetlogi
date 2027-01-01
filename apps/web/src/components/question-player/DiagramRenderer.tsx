import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { DiagramSpec } from "@planetlogi/api-client";

const ICON_GLYPHS: Record<string, string> = {
  star: "★",
  planet: "🪐",
  rocket: "🚀",
  gem: "◆",
  cube: "■",
};

const SLICE_FALLBACK_COLORS = ["#6366F1", "#22D3EE", "#FBBF24", "#10B981", "#F97316", "#EC4899"];

function boxInViewBox(minX: number, minY: number, maxX: number, maxY: number) {
  return minX >= 4 && maxX <= 276 && minY >= 8 && maxY <= 146;
}

function boxIntersectsSegment(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - minX, maxX - x1, y1 - minY, maxY - y1];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i += 1) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (pi === 0) {
      if (qi < 0) return false;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function TallyMarks({ count }: { count: number }) {
  const groups = Math.ceil(count / 5);
  const width = Math.max(24, groups * 28 + 4);
  const marks: ReactNode[] = [];
  for (let g = 0; g < groups; g += 1) {
    const inGroup = Math.min(5, count - g * 5);
    const x0 = 4 + g * 28;
    const verticals = Math.min(4, inGroup);
    for (let i = 0; i < verticals; i += 1) {
      const x = x0 + i * 4;
      marks.push(
        <line key={`v-${g}-${i}`} x1={x} y1={4} x2={x} y2={24} stroke="#B45309" strokeWidth="2" strokeLinecap="round" />,
      );
    }
    if (inGroup === 5) {
      marks.push(
        <line key={`d-${g}`} x1={x0 - 2} y1={22} x2={x0 + 16} y2={6} stroke="#B45309" strokeWidth="2" strokeLinecap="round" />,
      );
    }
  }
  return (
    <svg
      viewBox={`0 0 ${width} 28`}
      className="h-7"
      style={{ width: `${width}px` }}
      aria-hidden="true"
      data-testid="tally-marks"
    >
      {marks}
    </svg>
  );
}

type ChartBar = { label: string; value: number };

function ScaledBarChart({
  bars,
  horizontal,
  tickStep,
  tickCount,
}: {
  bars: ChartBar[];
  horizontal: boolean;
  tickStep: number;
  tickCount: number;
}) {
  const { t } = useTranslation("player");
  const left = 38;
  const top = 15;
  const right = 290;
  const bottom = 164;
  const valueExtent = horizontal ? right - left : bottom - top;
  const categoryExtent = horizontal ? bottom - top : right - left;
  const slot = categoryExtent / bars.length;
  const thickness = Math.min(slot * 0.62, 34);
  const scale = valueExtent / (tickStep * tickCount);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * tickStep);
  // Values are left out on purpose: reading them is the exercise. An empty
  // category is named, because its "0" is printed on the chart too.
  const summary = bars
    .map(({ label, value }) => (value === 0 ? t("diagram.barChartZero", { label, defaultValue: `${label} (0)` }) : label))
    .join(", ");
  const label = horizontal
    ? t("diagram.barChartScaledHorizontal", {
        step: tickStep,
        bars: summary,
        defaultValue: `Horizontal bar chart, axis in steps of ${tickStep}. ${summary}`,
      })
    : t("diagram.barChartScaledVertical", {
        step: tickStep,
        bars: summary,
        defaultValue: `Vertical bar chart, axis in steps of ${tickStep}. ${summary}`,
      });

  return (
    <svg
      viewBox="0 0 312 191"
      className="w-full max-w-md rounded-xl border border-slate-200 bg-slate-50 p-2"
      role="img"
      aria-label={label}
    >
      {ticks.map((value) => {
        const x = left + value * scale;
        const y = bottom - value * scale;
        return horizontal ? (
          <g key={value}>
            <line x1={x} x2={x} y1={top} y2={bottom} stroke="#CBD5E1" />
            <text x={x} y={bottom + 18} textAnchor="middle" fontSize="14" fill="#334155">
              {value}
            </text>
          </g>
        ) : (
          <g key={value}>
            <line x1={left} x2={right} y1={y} y2={y} stroke="#CBD5E1" />
            <text x={left - 7} y={y + 5} textAnchor="end" fontSize="14" fill="#334155">
              {value}
            </text>
          </g>
        );
      })}
      <path d={`M ${left} ${top} V ${bottom} H ${right}`} fill="none" stroke="#334155" strokeWidth="2" />
      {bars.map(({ label, value }, i) => {
        const center = (horizontal ? top : left) + (i + 0.5) * slot;
        const length = value * scale;
        return (
          <g key={label}>
            <rect
              x={horizontal ? left : center - thickness / 2}
              y={horizontal ? center - thickness / 2 : bottom - length}
              width={horizontal ? length : thickness}
              height={horizontal ? thickness : length}
              rx="3"
              fill={SLICE_FALLBACK_COLORS[i % SLICE_FALLBACK_COLORS.length]}
            />
            {value === 0 ? (
              <g data-testid="zero-bar">
                <line
                  x1={horizontal ? left : center - thickness / 2}
                  x2={horizontal ? left : center + thickness / 2}
                  y1={horizontal ? center - thickness / 2 : bottom}
                  y2={horizontal ? center + thickness / 2 : bottom}
                  stroke={SLICE_FALLBACK_COLORS[i % SLICE_FALLBACK_COLORS.length]}
                  strokeWidth="6"
                />
                <text
                  x={horizontal ? left + 8 : center}
                  y={horizontal ? center + 5 : bottom - 7}
                  textAnchor={horizontal ? "start" : "middle"}
                  fontSize="14"
                  fontWeight="700"
                  fill="#0F172A"
                >
                  0
                </text>
              </g>
            ) : null}
            <text
              x={horizontal ? left - 7 : center}
              y={horizontal ? center + 5 : bottom + 18}
              textAnchor={horizontal ? "end" : "middle"}
              fontSize="14"
              fontWeight="700"
              fill="#0F172A"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DiagramRenderer({ diagram }: { diagram?: DiagramSpec }) {
  const { t } = useTranslation("player");
  if (!diagram) return null;

  if (diagram.type === "fraction_compare") {
    const rows = diagram.params.fractions;
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 3 ||
        !rows.every(row => Array.isArray(row) && row.length === 2 &&
          row.every(Number.isInteger) && row[1] >= 1 && row[1] <= 24 &&
          row[0] >= 0 && row[0] <= row[1])) return null;
    const description = rows.map(([num, den]) => t("diagram.fractionBar", { num, den })).join(". ");
    return (
      <svg role="img" aria-label={description} viewBox={`0 0 320 ${rows.length * 44}`} className="w-full max-w-md">
        {rows.map(([num, den], index) => (
          <g key={index}>
            <text x="28" y={28 + 44 * index} textAnchor="middle" fontSize="16" fill="#312e81">{num}/{den}</text>
            {Array.from({ length: den }, (_, j) => (
              <rect key={j} x={60 + j * 252 / den} y={7 + 44 * index} width={252 / den} height="30"
                stroke="#312e81" fill={j < num ? "#818cf8" : "#f8fafc"} />
            ))}
          </g>
        ))}
      </svg>
    );
  }

  if (diagram.type === "place_value_blocks") {
    const tens = Number(diagram.params.tens);
    const ones = Number(diagram.params.ones);
    if (![tens, ones].every(n => Number.isInteger(n) && n >= 0 && n <= 9)) return null;
    return (
      <svg role="img" aria-label={t("diagram.blocks", { tens, ones })}
        viewBox="0 0 300 176" className="w-full max-w-md">
        {Array.from({ length: tens }, (_, i) => (
          <g key={i} transform={`translate(${10 + i * 22} 8)`}>
            {Array.from({ length: 10 }, (_, j) => (
              <rect key={j} y={16 * j} width="16" height="16" fill="#a5b4fc" stroke="#3730a3" />
            ))}
          </g>
        ))}
        {Array.from({ length: ones }, (_, i) => (
          <rect key={i} x={222 + i % 3 * 24} y={8 + Math.floor(i / 3) * 24}
            width="16" height="16" fill="#fde68a" stroke="#92400e" />
        ))}
      </svg>
    );
  }

  if (diagram.type === "number_line") {
    const start = Number(diagram.params.start ?? 0);
    const jump = Number(diagram.params.jump ?? 0);
    const rawEnd = diagram.params.end;
    const endLabel =
      rawEnd !== undefined && rawEnd !== null && String(rawEnd).trim() !== ""
        ? String(rawEnd)
        : "?";
    return (
      <svg
        viewBox="0 0 360 90"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.numberLine", {
          start,
          jump,
          end: endLabel,
          defaultValue: `Number line from ${start} jumping ${jump} to ${endLabel}`,
        })}
      >
        <line x1="30" y1="60" x2="330" y2="60" stroke="#334155" strokeWidth="3" />
        <path
          d="M 90 58 Q 180 8 270 58"
          fill="none"
          stroke="#6366F1"
          strokeWidth="3"
          strokeDasharray="6 4"
        />
        <text x="180" y="24" textAnchor="middle" fontSize="14" fontWeight="700" fill="#4F46E5">
          +{jump}
        </text>
        <circle cx="90" cy="60" r="6" fill="#0EA5E9" />
        <text x="90" y="82" textAnchor="middle" fontSize="14" fontWeight="700" fill="#0F172A">
          {start}
        </text>
        <circle cx="270" cy="60" r="6" fill="#10B981" />
        <text x="270" y="82" textAnchor="middle" fontSize="14" fontWeight="700" fill="#0F172A">
          {endLabel}
        </text>
      </svg>
    );
  }

  if (diagram.type === "bar_model") {
    const bars = (diagram.params.bars as Array<{ label: string; units?: number; value: string; parts?: number[]; relativeWidth?: number; whole?: boolean; remainingShare?: boolean }>) ?? [];
    const shares = bars.filter(bar => bar.remainingShare).length;
    const used = bars.reduce((sum, bar) => sum + (bar.relativeWidth ?? 0), 0);
    const remaining = shares ? Math.max(0, 1 - used) / shares : 0;
    const width = (bar: typeof bars[number]) => {
      if (bar.whole) return 1;
      if (bar.remainingShare) return remaining;
      return bar.relativeWidth ?? bar.parts?.reduce((sum, part) => sum + part, 0) ?? bar.units ?? 0;
    };
    const maxUnits = Math.max(1, ...bars.map(width));
    // An unknown bar's length must not be read out as the answer.
    const barSummary = bars
      .map((bar) =>
        bar.value === "?" || bar.units === undefined ? t("diagram.barLabel", { label: bar.label, value: bar.value, defaultValue: `${bar.label}: ${bar.value}` }) :
        t("diagram.barModelBar", {
          label: bar.label,
          value: bar.value,
          units: bar.units,
          defaultValue: `${bar.label}: ${bar.value}, ${bar.units} units long`,
        })
      )
      .join(", ");
    return (
      <div
        className="w-full max-w-md space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
        role="img"
        aria-label={t("diagram.barModel", {
          bars: barSummary,
          defaultValue: `Bar model: ${barSummary}`,
        })}
      >
        {bars.map((bar, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-xs font-bold text-slate-700 sm:w-16">{bar.label}</span>
            {/* The track takes the space left by the label, so every bar starts
                on the same line and its width is a share of the same length. */}
            <div className="min-w-0 flex-1">
              <div
                className="flex h-8 min-w-6 items-center justify-center whitespace-nowrap rounded-lg border-2 border-indigo-500 bg-indigo-100 text-xs font-extrabold text-indigo-900"
                style={{ width: `${(width(bar) / maxUnits) * 100}%` }}
              >
                {bar.value}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (diagram.type === "fraction_bar") {
    const num = Math.max(0, Number(diagram.params.numerator ?? 1));
    const den = Math.max(1, Number(diagram.params.denominator ?? 4));
    return (
      <div
        className="flex w-full max-w-xs gap-1 rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.fractionBar", {
          num: Math.min(num, den),
          den,
          defaultValue: `Fraction bar: ${Math.min(num, den)} of ${den} equal parts are shaded`,
        })}
      >
        {Array.from({ length: den }).map((_, i) => (
          <div
            key={i}
            className={`h-8 flex-1 rounded border border-slate-400 ${
              i < num ? "bg-[#6366F1]" : "bg-white"
            }`}
          />
        ))}
      </div>
    );
  }

  if (diagram.type === "rectangle_grid") {
    const length = Number(diagram.params.length ?? 6);
    const width = Number(diagram.params.width ?? 4);
    const unit = String(diagram.params.unit ?? "cm");
    return (
      <svg
        viewBox="0 0 260 130"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.rectangle", {
          length,
          width,
          unit,
          defaultValue: `Rectangle ${length} ${unit} by ${width} ${unit}`,
        })}
      >
        <rect x="30" y="25" width="160" height="80" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" />
        <text x="110" y="18" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
          {length} {unit}
        </text>
        <text x="200" y="70" textAnchor="start" fontSize="13" fontWeight="700" fill="#0F172A">
          {width} {unit}
        </text>
      </svg>
    );
  }

  if (diagram.type === "object_count") {
    const iconKey = String(diagram.params.icon ?? "star");
    const glyph = ICON_GLYPHS[iconKey] ?? "★";
    const count = Math.max(0, Math.min(40, Number(diagram.params.count ?? 0)));
    const groups = Math.max(0, Number(diagram.params.groups ?? 0));
    const perGroup = Math.max(0, Number(diagram.params.perGroup ?? 0));
    if (groups > 0 && perGroup > 0) {
      return (
        <div
          className="flex w-full max-w-md flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
          role="img"
          aria-label={t("diagram.objectGroups", {
            groups,
            perGroup,
            defaultValue: `${groups} equal groups with ${perGroup} objects in each group`,
          })}
        >
          {Array.from({ length: groups }).map((_, g) => (
            <div
              key={g}
              className="flex flex-wrap gap-1 rounded-xl border-2 border-dashed border-indigo-400 bg-white px-2.5 py-2"
            >
              {Array.from({ length: perGroup }).map((__, i) => (
                <span key={i} className="text-xl leading-none text-indigo-600" aria-hidden="true">
                  {glyph}
                </span>
              ))}
            </div>
          ))}
        </div>
      );
    }
    const objects = Array.isArray(diagram.params.objects)
      ? diagram.params.objects.slice(0, 40)
      : Array.from({ length: count }, () => iconKey);
    return (
      <div
        className="flex w-full max-w-md flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
        role="group"
        aria-label={t("diagram.objectCount")}
      >
        {objects.map((icon, i) => (
          <span key={i} className="text-2xl leading-none text-amber-500" role="img"
            aria-label={t("diagram.singleObject")}>
            {ICON_GLYPHS[String(icon)] ?? "★"}
          </span>
        ))}
      </div>
    );
  }

  if (diagram.type === "clock") {
    const hour = ((Number(diagram.params.hour ?? 12) % 12) + 12) % 12;
    const minute = ((Number(diagram.params.minute ?? 0) % 60) + 60) % 60;
    const minAngle = minute * 6;
    const hrAngle = (hour + minute / 60) * 30;
    // Describe where the hands point, not the time itself: reading the
    // clock stays the student's job, as it is from the picture.
    const displayHour = hour === 0 ? 12 : hour;
    const nextHour = hour === 11 ? 12 : hour + 1;
    const shortHand =
      minute === 0
        ? t("diagram.clockShortExact", {
            hour: displayHour,
            defaultValue: `short hand points exactly at ${displayHour}`,
          })
        : minute <= 20
          ? t("diagram.clockShortJustPast", {
              hour: displayHour,
              defaultValue: `short hand is just past ${displayHour}`,
            })
          : minute <= 40
            ? t("diagram.clockShortHalfway", {
                hour: displayHour,
                nextHour,
                defaultValue: `short hand is about halfway between ${displayHour} and ${nextHour}`,
              })
            : t("diagram.clockShortCloseTo", {
                nextHour,
                defaultValue: `short hand is close to ${nextHour}`,
              });
    const longNumber = Math.floor(minute / 5);
    const longHand =
      minute % 5 === 0
        ? t("diagram.clockLongOn", {
            number: longNumber === 0 ? 12 : longNumber,
            defaultValue: `long hand points at ${longNumber === 0 ? 12 : longNumber}`,
          })
        : t("diagram.clockLongBetween", {
            number: longNumber === 0 ? 12 : longNumber,
            nextNumber: longNumber + 1,
            defaultValue: `long hand is between ${longNumber === 0 ? 12 : longNumber} and ${longNumber + 1}`,
          });
    return (
      <svg
        viewBox="0 0 180 180"
        className="h-44 w-44 rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.clock", {
          shortHand,
          longHand,
          defaultValue: `Analog clock face: ${shortHand}; ${longHand}`,
        })}
      >
        <circle cx="90" cy="90" r="76" fill="#FFFFFF" stroke="#334155" strokeWidth="4" />
        {Array.from({ length: 12 }).map((_, i) => {
          const n = i + 1;
          const rad = ((n * 30 - 90) * Math.PI) / 180;
          const x = 90 + Math.cos(rad) * 58;
          const y = 90 + Math.sin(rad) * 58;
          return (
            <text
              key={n}
              x={x}
              y={y + 4}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill="#0F172A"
            >
              {n}
            </text>
          );
        })}
        <line
          x1="90"
          y1="90"
          x2={90 + Math.sin((hrAngle * Math.PI) / 180) * 36}
          y2={90 - Math.cos((hrAngle * Math.PI) / 180) * 36}
          stroke="#1E293B"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <line
          x1="90"
          y1="90"
          x2={90 + Math.sin((minAngle * Math.PI) / 180) * 52}
          y2={90 - Math.cos((minAngle * Math.PI) / 180) * 52}
          stroke="#4F46E5"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="90" cy="90" r="5" fill="#F97316" />
      </svg>
    );
  }

  if (diagram.type === "shape_figure") {
    const shape = String(diagram.params.shape ?? "square");
    const label = diagram.params.label ? String(diagram.params.label) : "";
    return (
      <svg
        viewBox="0 0 220 150"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={
          label
            ? t("diagram.shapeLabeled", { label, defaultValue: `Geometric shape labeled ${label}` })
            : t("diagram.shape", { defaultValue: "Geometric shape diagram" })
        }
      >
        {shape === "triangle" ? (
          <polygon points="110,18 40,126 180,126" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "equilateral_triangle" ? (
          // Side length 120, height 60*sqrt(3) ≈ 103.92 so all three sides are equal.
          <polygon points="110,20 50,123.92 170,123.92" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "square" ? (
          <rect x="60" y="25" width="100" height="100" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "rectangle" ? (
          <rect x="36" y="34" width="148" height="82" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "circle" ? (
          <circle cx="110" cy="75" r="52" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "pentagon" ? (
          <polygon points="110,16 168,58 146,126 74,126 52,58" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "hexagon" ? (
          <polygon points="164,75 137,121.8 83,121.8 56,75 83,28.2 137,28.2" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "parallelogram" ? (
          <polygon points="62,32 182,32 158,118 38,118" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "trapezium" ? (
          <polygon points="72,32 148,32 180,118 40,118" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
        ) : shape === "cube" ? (
          <g fill="#E0E7FF" stroke="#4F46E5" strokeWidth="2.8" strokeLinejoin="round">
            <polygon points="62,48 134,48 134,120 62,120" />
            <polygon points="62,48 92,22 164,22 134,48" fill="#C7D2FE" />
            <polygon points="134,48 164,22 164,94 134,120" fill="#A5B4FC" />
          </g>
        ) : (
          <g fill="#E0E7FF" stroke="#4F46E5" strokeWidth="2.8" strokeLinejoin="round">
            <polygon points="44,56 144,56 144,118 44,118" />
            <polygon points="44,56 76,30 176,30 144,56" fill="#C7D2FE" />
            <polygon points="144,56 176,30 176,92 144,118" fill="#A5B4FC" />
          </g>
        )}
        {label ? (
          <text x="110" y="143" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
            {label}
          </text>
        ) : null}
      </svg>
    );
  }

  if (diagram.type === "pictograph") {
    const rows = (diagram.params.rows as Array<{ label: string; count: number; tally?: boolean; missing?: boolean }>) ?? [];
    const scale = Number(diagram.params.scale ?? 1);
    const unit = String(diagram.params.unit ?? "★");
    const rowSummary = rows
      .map((row) => {
        if (row.missing) {
          return `${row.label}: ?`;
        }
        const n = Math.max(0, Math.min(12, Number(row.count ?? 0)));
        return row.tally ? `${row.label}: ${n}` : `${row.label}: ${n} ${unit}`;
      })
      .join(", ");
    return (
      <div
        className="w-full max-w-md space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
        role="img"
        aria-label={t("diagram.pictograph", {
          scale,
          rows: rowSummary,
          defaultValue: `Picture graph (1 symbol = ${scale}): ${rowSummary}`,
        })}
      >
        {rows.map((row, i) => {
          const n = Math.max(0, Math.min(12, Number(row.count ?? 0)));
          return (
            <div key={i} className="flex items-center gap-3 border-b border-slate-200 pb-1.5 last:border-b-0 last:pb-0">
              <span className="w-20 text-xs font-bold text-slate-700">{row.label}</span>
              {row.missing ? (
                <span className="text-lg font-bold leading-none text-slate-500" aria-hidden="true">
                  ?
                </span>
              ) : row.tally ? (
                <TallyMarks count={n} />
              ) : (
                <div className="flex flex-wrap gap-1.5 text-lg leading-none text-amber-500">
                  {Array.from({ length: n }).map((_, idx) => (
                    <span key={idx} aria-hidden="true">
                      {unit}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className="pt-1 text-right text-xs font-semibold text-slate-600">
          {unit} = {scale}
        </p>
      </div>
    );
  }

  if (diagram.type === "bar_chart") {
    const bars = (diagram.params.bars as ChartBar[]) ?? [];
    const yLabel = String(diagram.params.yLabel ?? "");
    const maxVal = Math.max(1, ...bars.map((b) => Number(b.value ?? 0)));
    const tickStep = Number(diagram.params.tickStep);
    const tickCount = Math.ceil(maxVal / tickStep);
    if (bars.length > 0 && Number.isInteger(tickStep) && tickStep > 0 && tickCount <= 8) {
      return (
        <ScaledBarChart
          bars={bars}
          horizontal={diagram.params.orientation === "horizontal"}
          tickStep={tickStep}
          tickCount={tickCount}
        />
      );
    }

    const slotW = bars.length > 0 ? 220 / bars.length : 60;
    const barSummary = bars.map((b) => `${b.label}: ${Math.max(0, Number(b.value ?? 0))}`).join(", ");
    return (
      <svg
        viewBox="0 0 300 175"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={
          yLabel
            ? t("diagram.barChartLabeled", {
                yLabel,
                bars: barSummary,
                defaultValue: `Bar chart (${yLabel}): ${barSummary}`,
              })
            : t("diagram.barChart", {
                bars: barSummary,
                defaultValue: `Bar chart: ${barSummary}`,
              })
        }
      >
        <line x1="42" y1="20" x2="42" y2="140" stroke="#334155" strokeWidth="2.5" />
        <line x1="42" y1="140" x2="282" y2="140" stroke="#334155" strokeWidth="2.5" />
        {yLabel ? (
          <text x="42" y="14" fontSize="11" fontWeight="700" fill="#334155">
            {yLabel}
          </text>
        ) : null}
        {bars.map((bar, i) => {
          const val = Math.max(0, Number(bar.value ?? 0));
          const h = Math.round((val / maxVal) * 105);
          const barW = Math.max(24, slotW - 18);
          const x = 52 + i * slotW + (slotW - barW) / 2;
          const y = 140 - h;
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx="4"
                fill={SLICE_FALLBACK_COLORS[i % SLICE_FALLBACK_COLORS.length]}
              />
              <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
                {val}
              </text>
              <text x={x + barW / 2} y="158" textAnchor="middle" fontSize="11" fontWeight="700" fill="#334155">
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (diagram.type === "angle_figure") {
    const kind = String(diagram.params.kind ?? "straight_line");
    const angles = ((diagram.params.angles as Array<string | number>) ?? []).map((a) => String(a));
    const a0 = angles[0] ?? "?";
    const a1 = angles[1] ?? "?";
    const a2 = angles[2] ?? "?";
    const angleSummary = angles.length > 0 ? angles.join(", ") : "?";
    const notToScale = t("diagram.notDrawnToScale", { defaultValue: "Not drawn to scale" });
    const vx = 140;
    const vy = 120;

    if (
      kind === "straight_line" ||
      kind === "right_angle" ||
      kind === "triangle" ||
      kind === "point_360"
    ) {
      const schematicLabel =
        kind === "straight_line"
          ? t("diagram.angleOnLine", {
              angles: angleSummary,
              defaultValue: `Angle diagram on a line with labeled angles ${angleSummary}`,
            })
          : kind === "right_angle"
            ? t("diagram.angleCorner", {
                angles: angleSummary,
                defaultValue: `Angle diagram at a corner with labeled angles ${angleSummary}`,
              })
            : kind === "triangle"
              ? t("diagram.angleThreeCorners", {
                  angles: angleSummary,
                  defaultValue: `Angle diagram with three corners labeled ${angleSummary}`,
                })
              : t("diagram.angleAroundPoint", {
                  angles: angleSummary,
                  defaultValue: `Angle diagram around a point with labeled angles ${angleSummary}`,
                });
      return (
        <svg
          viewBox="0 0 280 155"
          className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
          role="img"
          aria-label={schematicLabel}
        >
          {kind === "straight_line" ? (
            <g>
              <line x1="25" y1="115" x2="255" y2="115" stroke="#1E293B" strokeWidth="3.5" />
              <line x1="140" y1="115" x2="205" y2="38" stroke="#4F46E5" strokeWidth="3.5" />
              <circle cx="140" cy="115" r="4" fill="#F97316" />
              <text x="104" y="96" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text>
              <text x="172" y="102" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text>
            </g>
          ) : kind === "right_angle" ? (
            <g>
              <line x1="65" y1="25" x2="65" y2="125" stroke="#1E293B" strokeWidth="3.5" />
              <line x1="65" y1="125" x2="215" y2="125" stroke="#1E293B" strokeWidth="3.5" />
              <line x1="65" y1="125" x2="175" y2="48" stroke="#4F46E5" strokeWidth="3.5" />
              <rect x="65" y="109" width="16" height="16" fill="none" stroke="#64748B" strokeWidth="2" />
              <text x="98" y="68" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text>
              <text x="135" y="114" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text>
            </g>
          ) : kind === "triangle" ? (
            <g>
              <polygon points="140,22 45,126 235,126" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" />
              <text x="140" y="54" textAnchor="middle" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text>
              <text x="78" y="117" textAnchor="middle" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text>
              <text x="202" y="117" textAnchor="middle" fontSize="13" fontWeight="800" fill="#4F46E5">{a2}</text>
            </g>
          ) : (
            <g>
              <circle cx="140" cy="78" r="24" fill="none" stroke="#CBD5E1" strokeWidth="2" strokeDasharray="4 3" />
              <line x1="140" y1="78" x2="140" y2="18" stroke="#1E293B" strokeWidth="3" />
              <line x1="140" y1="78" x2="210" y2="112" stroke="#1E293B" strokeWidth="3" />
              <line x1="140" y1="78" x2="72" y2="115" stroke="#4F46E5" strokeWidth="3" />
              <circle cx="140" cy="78" r="4.5" fill="#F97316" />
              <text x="174" y="58" fontSize="12" fontWeight="800" fill="#0F172A">{a0}</text>
              <text x="140" y="132" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">{a1}</text>
              <text x="86" y="58" fontSize="12" fontWeight="800" fill="#4F46E5">{a2}</text>
            </g>
          )}
          <text x="140" y="147" textAnchor="middle" fontSize="10" fontWeight="600" fill="#64748B">
            {notToScale}
          </text>
        </svg>
      );
    }

    const rawAngle = a0.trim();
    const angleMatch = /^(\d{1,3}(?:\.\d{1,4})?)\s*(°)?$/.exec(rawAngle);
    const parsedDeg = angleMatch ? Number(angleMatch[1]) : Number.NaN;
    const classifyDeg =
      Number.isFinite(parsedDeg) && parsedDeg > 0 && parsedDeg < 180 ? parsedDeg : null;
    const displayAngle =
      classifyDeg !== null && angleMatch ? `${angleMatch[1]}${angleMatch[2] ?? ""}` : "?";
    const drawnDeg = classifyDeg ?? 40;
    const theta = (drawnDeg * Math.PI) / 180;
    const rayLen = 100;
    const rayX = vx + Math.cos(theta) * rayLen;
    const rayY = vy - Math.sin(theta) * rayLen;
    const isRightAngle = classifyDeg === 90;
    const arcRadius = 28;
    const arcEndX = vx + Math.cos(theta) * arcRadius;
    const arcEndY = vy - Math.sin(theta) * arcRadius;
    const bisector = theta / 2;
    const labelHalfWidth = Math.max(16, Math.ceil(displayAngle.length * 4.5));
    const labelHalfHeight = 8;
    const squareMinX = vx;
    const squareMinY = vy - 16;
    const squareMaxX = vx + 16;
    const squareMaxY = vy;
    const candidateFits = (x: number, y: number) => {
      const minX = x - labelHalfWidth;
      const maxX = x + labelHalfWidth;
      const minY = y - labelHalfHeight;
      const maxY = y + labelHalfHeight;
      if (!boxInViewBox(minX, minY, maxX, maxY)) return false;
      if (boxIntersectsSegment(minX, minY, maxX, maxY, vx, vy, vx + rayLen, vy)) return false;
      if (boxIntersectsSegment(minX, minY, maxX, maxY, vx, vy, rayX, rayY)) return false;
      if (
        isRightAngle &&
        minX <= squareMaxX &&
        maxX >= squareMinX &&
        minY <= squareMaxY &&
        maxY >= squareMinY
      ) {
        return false;
      }
      return true;
    };
    const candidates: Array<{ x: number; y: number }> = [];
    if (drawnDeg >= 30) {
      const labelRadius = drawnDeg < 55 ? 76 : 56;
      candidates.push({
        x: vx + Math.cos(bisector) * labelRadius,
        y: vy - Math.sin(bisector) * labelRadius,
      });
    }
    if (drawnDeg < 90) {
      const x = clamp(vx + 58, labelHalfWidth + 4, 280 - labelHalfWidth - 4);
      candidates.push({
        x,
        y: Math.max(
          labelHalfHeight + 6,
          vy - Math.max(0, x + labelHalfWidth - vx) * Math.tan(theta) - labelHalfHeight - 6
        ),
      });
      candidates.push({
        x: clamp(vx + 72, labelHalfWidth + 4, 280 - labelHalfWidth - 4),
        y: vy - 24,
      });
      candidates.push({ x: 140, y: 18 });
    } else {
      candidates.push({ x: vx + 54, y: vy - 54 });
      candidates.push({ x: vx - 54, y: vy - 54 });
      candidates.push({ x: 140, y: 18 });
    }
    const chosen = candidates.find(({ x, y }) => candidateFits(x, y)) ?? candidates[candidates.length - 1]!;
    const labelX = chosen.x;
    const labelY = chosen.y;
    const classifyLabel = t("diagram.angleClassify", {
      angle: displayAngle,
      defaultValue: `Angle diagram with labeled angle ${displayAngle}`,
    });
    return (
      <svg
        viewBox="0 0 280 155"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={classifyLabel}
      >
        <line x1={vx} y1={vy} x2={vx + rayLen} y2={vy} stroke="#1E293B" strokeWidth="3.5" />
        <line x1={vx} y1={vy} x2={rayX} y2={rayY} stroke="#4F46E5" strokeWidth="3.5" />
        {isRightAngle ? (
          <rect x={vx} y={vy - 16} width="16" height="16" fill="none" stroke="#64748B" strokeWidth="2" />
        ) : (
          <path
            d={`M ${vx + arcRadius} ${vy} A ${arcRadius} ${arcRadius} 0 0 0 ${arcEndX} ${arcEndY}`}
            fill="none"
            stroke="#64748B"
            strokeWidth="2"
          />
        )}
        <circle cx={vx} cy={vy} r="4" fill="#F97316" />
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="14"
          fontWeight="800"
          fill="#4F46E5"
        >
          {displayAngle}
        </text>
        {classifyDeg === null ? (
          <text x="140" y="147" textAnchor="middle" fontSize="10" fontWeight="600" fill="#64748B">
            {notToScale}
          </text>
        ) : null}
      </svg>
    );
  }

  if (diagram.type === "circle_figure") {
    const mode = String(diagram.params.mode ?? "full");
    const radiusLabel = diagram.params.radiusLabel ? String(diagram.params.radiusLabel) : "";
    const diameterLabel = diagram.params.diameterLabel ? String(diagram.params.diameterLabel) : "";
    return (
      <svg
        viewBox="0 0 240 155"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.circle", {
          label: radiusLabel || diameterLabel,
          defaultValue: `Circle diagram ${radiusLabel || diameterLabel}`,
        }).trim()}
      >
        {mode === "semicircle" ? (
          <g>
            <path d="M 45 112 A 75 75 0 0 1 195 112 Z" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
            <circle cx="120" cy="112" r="4" fill="#F97316" />
            <text x="120" y="136" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
              {diameterLabel || radiusLabel}
            </text>
          </g>
        ) : mode === "quarter" ? (
          <g>
            <path d="M 75 122 L 75 30 A 92 92 0 0 1 167 122 Z" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
            <text x="122" y="142" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
              {radiusLabel}
            </text>
          </g>
        ) : (
          <g>
            <circle cx="120" cy="76" r="56" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3.5" />
            <circle cx="120" cy="76" r="4" fill="#F97316" />
            <line x1="120" y1="76" x2="176" y2="76" stroke="#1E293B" strokeWidth="2.5" />
            <text x="148" y="68" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
              {radiusLabel || diameterLabel}
            </text>
          </g>
        )}
      </svg>
    );
  }

  if (diagram.type === "pie_with_table") {
    const { slices, columns, rows } = diagram.params;
    const pieTitle = String(diagram.params.pieTitle ?? "");
    return (
      <div className="flex w-full max-w-2xl flex-col gap-3 md:flex-row md:items-start print:flex-row">
        <figure className="min-w-0 flex-1">
          <figcaption className="mb-2 text-center text-sm font-extrabold">{pieTitle}</figcaption>
          <DiagramRenderer diagram={{ type: "pie_chart", params: { slices } }} />
        </figure>
        <div className="min-w-0 flex-1">
          <DiagramRenderer
            diagram={{ type: "data_table", params: { title: diagram.params.tableTitle, columns, rows } }}
          />
        </div>
      </div>
    );
  }

  if (diagram.type === "pie_chart") {
    const slices = (diagram.params.slices as Array<{ label: string; pct: number; valueLabel?: string; color?: string }>) ?? [];
    const totalPct = Math.max(1, slices.reduce((sum, s) => sum + Math.max(0, Number(s.pct ?? 0)), 0));
    const cx = 78;
    const cy = 78;
    const r = 60;
    const { paths } = slices.reduce<{
      deg: number;
      paths: Array<{ d: string; color: string; label: string; displayValue: string }>;
    }>(
      (acc, s, i) => {
        const pct = Math.max(0, Number(s.pct ?? 0));
        const displayValue = s.valueLabel ? String(s.valueLabel) : `${pct}%`;
        const sweepDeg = (pct / totalPct) * 360;
        const endDeg = acc.deg + sweepDeg;
        const sRad = (acc.deg * Math.PI) / 180;
        const eRad = (endDeg * Math.PI) / 180;
        const x1 = cx + r * Math.cos(sRad);
        const y1 = cy + r * Math.sin(sRad);
        const x2 = cx + r * Math.cos(eRad);
        const y2 = cy + r * Math.sin(eRad);
        const largeArc = sweepDeg > 180 ? 1 : 0;
        const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
        return {
          deg: endDeg,
          paths: [
            ...acc.paths,
            {
              d,
              color: s.color || SLICE_FALLBACK_COLORS[i % SLICE_FALLBACK_COLORS.length]!,
              label: s.label,
              displayValue,
            },
          ],
        };
      },
      { deg: -90, paths: [] }
    );

    const sliceSummary = slices
      .map((s) => `${s.label} ${s.valueLabel ? String(s.valueLabel) : `${s.pct}%`}`)
      .join(", ");
    return (
      <div
        className="flex w-full max-w-md flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3"
        role="img"
        aria-label={t("diagram.pieChart", {
          slices: sliceSummary,
          defaultValue: `Pie chart: ${sliceSummary}`,
        })}
      >
        <svg viewBox="0 0 156 156" className="h-36 w-36 shrink-0">
          {paths.map((p, i) => (
            <path key={i} d={p.d} fill={p.color} stroke="#FFFFFF" strokeWidth="2" />
          ))}
        </svg>
        <ul className="space-y-1.5 text-xs font-bold text-slate-700">
          {paths.map((p, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: p.color }} />
              <span>
                {p.label}: {p.displayValue}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (diagram.type === "composite_rect") {
    const p = diagram.params;
    const unit = String(p.unit ?? "m");
    const shape = String(p.shape ?? "l_shape");
    const hasVal = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
    const fmtEdge = (v: unknown) => (hasVal(v) ? `${String(v).trim()} ${unit}` : "");
    const safePos = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };

    if (shape === "t_step") {
      const leftStep = safePos(p.leftStep, 4);
      const topW = safePos(p.topW, 4);
      const rightStep = safePos(p.rightStep, 4);
      const topH = safePos(p.topH, 4);
      const baseH = safePos(p.baseH, 8);
      const fullW = leftStep + topW + rightStep;
      const fullH = topH + baseH;
      const scale = Math.min(172 / Math.max(1, fullW), 112 / Math.max(1, fullH));
      const ox = 140 - (fullW * scale) / 2;
      const oy = 144;
      const x1 = ox + leftStep * scale;
      const x2 = ox + (leftStep + topW) * scale;
      const x3 = ox + fullW * scale;
      const yBase = oy - baseH * scale;
      const yTop = oy - fullH * scale;
      const points = `${ox},${yBase} ${x1},${yBase} ${x1},${yTop} ${x2},${yTop} ${x2},${yBase} ${x3},${yBase} ${x3},${oy} ${ox},${oy}`;

      const sides = [
        hasVal(p.topW) ? `${t("diagram.edges.top")} ${fmtEdge(p.topW)}` : "",
        hasVal(p.topH) ? `${t("diagram.edges.top_side")} ${fmtEdge(p.topH)}` : "",
        hasVal(p.leftStep) ? `${t("diagram.edges.left_step")} ${fmtEdge(p.leftStep)}` : "",
        hasVal(p.rightStep) ? `${t("diagram.edges.right_step")} ${fmtEdge(p.rightStep)}` : "",
        hasVal(p.baseH) ? `${t("diagram.edges.base_height")} ${fmtEdge(p.baseH)}` : "",
        hasVal(p.bottomW) ? `${t("diagram.edges.bottom")} ${fmtEdge(p.bottomW)}` : "",
      ]
        .filter(Boolean)
        .join(", ");

      return (
        <svg
          viewBox="0 0 280 180"
          className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
          role="img"
          aria-label={t("diagram.compositeRect", {
            unit,
            sides,
            defaultValue: `Composite figure (${unit}): ${sides}`,
          })}
        >
          <polygon points={points} fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" strokeLinejoin="round" />
          {hasVal(p.topW) ? (
            <text x={(x1 + x2) / 2} y={yTop - 7} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.topW)}
            </text>
          ) : null}
          {hasVal(p.topH) ? (
            <text x={x1 - 7} y={(yTop + yBase) / 2 + 4} textAnchor="end" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.topH)}
            </text>
          ) : null}
          {hasVal(p.leftStep) ? (
            <text x={(ox + x1) / 2} y={yBase + 17} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.leftStep)}
            </text>
          ) : null}
          {hasVal(p.rightStep) ? (
            <text x={(x2 + x3) / 2} y={yBase - 7} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.rightStep)}
            </text>
          ) : null}
          {hasVal(p.baseH) ? (
            <text x={x3 + 7} y={(yBase + oy) / 2 + 4} textAnchor="start" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.baseH)}
            </text>
          ) : null}
          {hasVal(p.bottomW) ? (
            <text x={(ox + x3) / 2} y={oy + 19} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
              {fmtEdge(p.bottomW)}
            </text>
          ) : null}
        </svg>
      );
    }

    const leftH = safePos(p.leftH, 10);
    const rightH = Math.min(leftH - 0.5, safePos(p.rightH, 4));
    const topW = safePos(p.topW, 4);
    const bottomW = Math.max(topW + 1, safePos(p.bottomW, topW + safePos(p.stepW, 6)));
    const scale = Math.min(168 / Math.max(1, bottomW), 114 / Math.max(1, leftH));
    const ox = 140 - (bottomW * scale) / 2;
    const oy = 144;
    const xMid = ox + topW * scale;
    const xRight = ox + bottomW * scale;
    const yTop = oy - leftH * scale;
    const yStep = oy - rightH * scale;
    const points = `${ox},${yTop} ${xMid},${yTop} ${xMid},${yStep} ${xRight},${yStep} ${xRight},${oy} ${ox},${oy}`;

    const sides = [
      hasVal(p.leftH) ? `${t("diagram.edges.left")} ${fmtEdge(p.leftH)}` : "",
      hasVal(p.topW) ? `${t("diagram.edges.top")} ${fmtEdge(p.topW)}` : "",
      hasVal(p.innerH) ? `${t("diagram.edges.inner")} ${fmtEdge(p.innerH)}` : "",
      hasVal(p.stepW) ? `${t("diagram.edges.step")} ${fmtEdge(p.stepW)}` : "",
      hasVal(p.rightH) ? `${t("diagram.edges.right")} ${fmtEdge(p.rightH)}` : "",
      hasVal(p.bottomW) ? `${t("diagram.edges.bottom")} ${fmtEdge(p.bottomW)}` : "",
    ]
      .filter(Boolean)
      .join(", ");

    return (
      <svg
        viewBox="0 0 280 180"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.compositeRect", {
          unit,
          sides,
          defaultValue: `Composite figure (${unit}): ${sides}`,
        })}
      >
        <polygon points={points} fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" strokeLinejoin="round" />
        {hasVal(p.leftH) ? (
          <text x={ox - 7} y={(yTop + oy) / 2 + 4} textAnchor="end" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.leftH)}
          </text>
        ) : null}
        {hasVal(p.topW) ? (
          <text x={(ox + xMid) / 2} y={yTop - 7} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.topW)}
          </text>
        ) : null}
        {hasVal(p.innerH) ? (
          <text x={xMid + 7} y={(yTop + yStep) / 2 + 4} textAnchor="start" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.innerH)}
          </text>
        ) : null}
        {hasVal(p.stepW) ? (
          <text x={(xMid + xRight) / 2} y={yStep - 7} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.stepW)}
          </text>
        ) : null}
        {hasVal(p.rightH) ? (
          <text x={xRight + 7} y={(yStep + oy) / 2 + 4} textAnchor="start" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.rightH)}
          </text>
        ) : null}
        {hasVal(p.bottomW) ? (
          <text x={(ox + xRight) / 2} y={oy + 19} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">
            {fmtEdge(p.bottomW)}
          </text>
        ) : null}
      </svg>
    );
  }

  if (diagram.type === "composite_circle") {
    const variant = String(diagram.params.variant ?? "square_minus_quadrant");
    const sideLabel = diagram.params.sideLabel ? String(diagram.params.sideLabel) : "";
    return (
      <svg
        viewBox="0 0 240 160"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.compositeCircle", {
          side: sideLabel,
          defaultValue: `Composite circle figure with side ${sideLabel}`,
        }).trim()}
      >
        {variant === "rugby_ball" ? (
          <g>
            <rect x="60" y="14" width="120" height="120" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="3" />
            <path
              d="M 60 14 A 120 120 0 0 1 180 134 A 120 120 0 0 1 60 14 Z"
              fill="#A5B4FC"
              stroke="#4F46E5"
              strokeWidth="2.5"
            />
            {sideLabel ? (
              <text x="120" y="152" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
                {sideLabel}
              </text>
            ) : null}
          </g>
        ) : variant === "two_quadrants_rect" ? (
          <g>
            <rect x="20" y="24" width="200" height="100" fill="#A5B4FC" stroke="#4F46E5" strokeWidth="3" />
            <path d="M 20 124 L 20 24 A 100 100 0 0 1 120 124 Z" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="2.5" />
            <path d="M 220 124 L 120 124 A 100 100 0 0 1 220 24 Z" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="2.5" />
            <line x1="120" y1="24" x2="120" y2="124" stroke="#64748B" strokeWidth="2" strokeDasharray="5 4" />
            <rect x="20" y="24" width="200" height="100" fill="none" stroke="#4F46E5" strokeWidth="3" />
            {sideLabel ? (
              <>
                <text x="70" y="146" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0F172A">
                  {sideLabel}
                </text>
                <text x="170" y="146" textAnchor="middle" fontSize="12" fontWeight="700" fill="#0F172A">
                  {sideLabel}
                </text>
              </>
            ) : null}
          </g>
        ) : (
          <g>
            <rect x="60" y="14" width="120" height="120" fill="#A5B4FC" stroke="#4F46E5" strokeWidth="3" />
            <path d="M 60 134 L 60 14 A 120 120 0 0 1 180 134 Z" fill="#FFFFFF" stroke="#4F46E5" strokeWidth="2.5" />
            <rect x="60" y="14" width="120" height="120" fill="none" stroke="#4F46E5" strokeWidth="3" />
            {sideLabel ? (
              <text x="120" y="152" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">
                {sideLabel}
              </text>
            ) : null}
          </g>
        )}
      </svg>
    );
  }

  if (diagram.type === "cube_net") {
    const layout = String(diagram.params.layout ?? "cross_141");
    const labels = (diagram.params.labels as Array<string>) ?? [];
    const layouts: Record<string, Array<[number, number]>> = {
      cross_141: [[0, 1], [1, 1], [2, 1], [3, 1], [1, 0], [1, 2]],
      stair_222: [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]],
      offset_132: [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2], [3, 2]],
      strip_16: [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1]],
    };
    const cells = layouts[layout] ?? layouts.cross_141!;
    const maxCol = Math.max(...cells.map((c) => c[0])) + 1;
    const maxRow = Math.max(...cells.map((c) => c[1])) + 1;
    const cell = maxCol > 4 ? 32 : 38;
    const totalW = maxCol * cell;
    const totalH = maxRow * cell;
    const offX = (240 - totalW) / 2;
    const offY = (146 - totalH) / 2;
    return (
      <svg
        viewBox="0 0 240 146"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.cubeNet", { defaultValue: "Unfolded 2D net diagram" })}
      >
        {cells.map(([cx, cy], i) => (
          <g key={i}>
            <rect
              x={offX + cx * cell}
              y={offY + cy * cell}
              width={cell}
              height={cell}
              fill={i % 2 === 0 ? "#E0E7FF" : "#C7D2FE"}
              stroke="#4F46E5"
              strokeWidth="2.5"
            />
            {labels[i] ? (
              <text
                x={offX + cx * cell + cell / 2}
                y={offY + cy * cell + cell / 2 + 5}
                textAnchor="middle"
                fontSize="14"
                fontWeight="800"
                fill="#0F172A"
              >
                {labels[i]}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    );
  }

  if (diagram.type === "quad_angle_figure") {
    const shape = String(diagram.params.shape ?? "parallelogram");
    const angles = ((diagram.params.angles as Array<string | number>) ?? []).map((a) => String(a));
    const a0 = angles[0] ?? "";
    const a1 = angles[1] ?? "";
    const a2 = angles[2] ?? "";
    const a3 = angles[3] ?? "";
    const summary = angles.filter(Boolean).join(", ");
    return (
      <svg
        viewBox="0 0 260 156"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.quadAngle", {
          angles: summary,
          defaultValue: `Quadrilateral angle diagram: ${summary}`,
        })}
      >
        {shape === "rhombus" ? (
          <g>
            <polygon points="82,26 198,26 178,126 62,126" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" />
            <line x1="138" y1="20" x2="142" y2="32" stroke="#1E293B" strokeWidth="2" />
            <line x1="118" y1="120" x2="122" y2="132" stroke="#1E293B" strokeWidth="2" />
            <line x1="66" y1="74" x2="78" y2="78" stroke="#1E293B" strokeWidth="2" />
            <line x1="182" y1="74" x2="194" y2="78" stroke="#1E293B" strokeWidth="2" />
            {a0 ? <text x="98" y="48" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text> : null}
            {a1 ? <text x="172" y="48" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text> : null}
            {a2 ? <text x="86" y="116" fontSize="13" fontWeight="800" fill="#0F172A">{a2}</text> : null}
            {a3 ? <text x="164" y="116" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a3}</text> : null}
          </g>
        ) : shape === "trapezium" ? (
          <g>
            <polygon points="78,26 182,26 220,126 40,126" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" />
            <polyline points="126,21 134,26 126,31" fill="none" stroke="#1E293B" strokeWidth="2" />
            <polyline points="126,121 134,126 126,131" fill="none" stroke="#1E293B" strokeWidth="2" />
            {a0 ? <text x="88" y="49" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text> : null}
            {a1 ? <text x="172" y="49" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text> : null}
            {a2 ? <text x="68" y="116" fontSize="13" fontWeight="800" fill="#0F172A">{a2}</text> : null}
            {a3 ? <text x="192" y="116" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a3}</text> : null}
          </g>
        ) : (
          <g>
            <polygon points="68,26 220,26 192,126 40,126" fill="#E0E7FF" stroke="#4F46E5" strokeWidth="3" />
            <polyline points="140,21 148,26 140,31" fill="none" stroke="#1E293B" strokeWidth="2" />
            <polyline points="112,121 120,126 112,131" fill="none" stroke="#1E293B" strokeWidth="2" />
            {a0 ? <text x="84" y="49" fontSize="13" fontWeight="800" fill="#0F172A">{a0}</text> : null}
            {a1 ? <text x="196" y="49" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a1}</text> : null}
            {a2 ? <text x="66" y="116" fontSize="13" fontWeight="800" fill="#0F172A">{a2}</text> : null}
            {a3 ? <text x="178" y="116" textAnchor="end" fontSize="13" fontWeight="800" fill="#4F46E5">{a3}</text> : null}
          </g>
        )}
      </svg>
    );
  }

  if (diagram.type === "coord_grid") {
    const maxX = Math.max(2, Math.min(10, Number(diagram.params.maxX ?? 6)));
    const maxY = Math.max(2, Math.min(10, Number(diagram.params.maxY ?? 6)));
    const points = (diagram.params.points as Array<{ label: string; x: number; y: number }>) ?? [];
    const left = 36;
    const right = 232;
    const top = 18;
    const bottom = 188;
    const stepX = (right - left) / maxX;
    const stepY = (bottom - top) / maxY;
    const ptLabels = points.map((p) => p.label).join(", ");
    return (
      <svg
        viewBox="0 0 260 220"
        className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 p-2"
        role="img"
        aria-label={t("diagram.coordGrid", {
          points: ptLabels,
          defaultValue: `Coordinate grid showing points ${ptLabels}`,
        })}
      >
        {Array.from({ length: maxX + 1 }).map((_, i) => {
          const x = left + i * stepX;
          return (
            <g key={`vx-${i}`}>
              <line x1={x} y1={top} x2={x} y2={bottom} stroke={i === 0 ? "#1E293B" : "#CBD5E1"} strokeWidth={i === 0 ? 2.5 : 1} />
              <text x={x} y={bottom + 15} textAnchor="middle" fontSize="10" fontWeight="700" fill="#334155">
                {i}
              </text>
            </g>
          );
        })}
        {Array.from({ length: maxY + 1 }).map((_, j) => {
          const y = bottom - j * stepY;
          return (
            <g key={`hy-${j}`}>
              <line x1={left} y1={y} x2={right} y2={y} stroke={j === 0 ? "#1E293B" : "#CBD5E1"} strokeWidth={j === 0 ? 2.5 : 1} />
              {j > 0 ? (
                <text x={left - 8} y={y + 4} textAnchor="end" fontSize="10" fontWeight="700" fill="#334155">
                  {j}
                </text>
              ) : null}
            </g>
          );
        })}
        <text x={right + 12} y={bottom + 4} fontSize="12" fontWeight="800" fill="#0F172A">x</text>
        <text x={left} y={top - 2} textAnchor="middle" fontSize="12" fontWeight="800" fill="#0F172A">y</text>
        {points.map((p, i) => {
          const px = left + Number(p.x) * stepX;
          const py = bottom - Number(p.y) * stepY;
          return (
            <g key={i}>
              <circle cx={px} cy={py} r="5.5" fill="#F97316" stroke="#FFFFFF" strokeWidth="1.5" />
              <text x={px + 8} y={py - 7} fontSize="12" fontWeight="800" fill="#4F46E5">
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (diagram.type === "data_table") {
    const title = typeof diagram.params.title === "string" ? diagram.params.title.trim() : "";
    const columns = Array.isArray(diagram.params.columns)
      ? diagram.params.columns.map((c) => String(c))
      : [];
    const rows = Array.isArray(diagram.params.rows)
      ? diagram.params.rows.map((r) => (Array.isArray(r) ? r.map((cell) => String(cell)) : []))
      : [];
    const rowHeader = diagram.params.rowHeader !== false;
    const caption = typeof diagram.params.caption === "string" ? diagram.params.caption.trim() : "";
    const colSummary = columns.join(", ");
    const tableAriaLabel = title
      ? t("diagram.dataTableTitled", {
          title,
          columns: colSummary,
          defaultValue: `Data table ${title} with columns ${colSummary}`,
        })
      : t("diagram.dataTable", {
          columns: colSummary,
          defaultValue: `Data table with columns ${colSummary}`,
        });

    return (
      <figure className="w-full max-w-lg rounded-xl border border-slate-200 bg-slate-50 p-3">
        {title ? (
          <figcaption className="mb-2 text-center text-sm font-extrabold text-slate-800">
            {title}
          </figcaption>
        ) : null}
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table
            className="min-w-full border-collapse text-left text-sm"
            aria-label={tableAriaLabel}
            data-testid="diagram-data-table"
          >
            {columns.length > 0 ? (
              <thead>
                <tr className="bg-indigo-50 text-indigo-950">
                  {columns.map((col, i) => (
                    <th
                      key={`${col}-${i}`}
                      scope="col"
                      className={`border-b border-slate-200 px-3 py-2 font-extrabold whitespace-nowrap ${
                        i > 0 ? "text-right" : "text-left"
                      }`}
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className={ri % 2 === 1 ? "bg-slate-50/80" : "bg-white"}
                >
                  {row.map((cell, ci) =>
                    rowHeader && ci === 0 ? (
                      <th
                        key={ci}
                        scope="row"
                        className="border-b border-slate-100 px-3 py-2 font-bold text-slate-800 whitespace-nowrap"
                      >
                        {cell}
                      </th>
                    ) : (
                      <td
                        key={ci}
                        className={`border-b border-slate-100 px-3 py-2 font-semibold tabular-nums text-slate-900 whitespace-nowrap ${
                          ci > 0 ? "text-right" : "text-left"
                        }`}
                      >
                        {cell}
                      </td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {caption ? (
          <p className="mt-1.5 text-center text-xs font-medium text-slate-600">{caption}</p>
        ) : null}
      </figure>
    );
  }

  if (diagram.type === "line_graph") {
    const title = typeof diagram.params.title === "string" ? diagram.params.title.trim() : "";
    const xLabel = typeof diagram.params.xLabel === "string" ? diagram.params.xLabel.trim() : "";
    const yLabel = typeof diagram.params.yLabel === "string" ? diagram.params.yLabel.trim() : "";
    const legend = typeof diagram.params.legend === "string" ? diagram.params.legend.trim() : "";
    const showValues = diagram.params.showValues === true;
    const rawPoints = Array.isArray(diagram.params.points)
      ? (diagram.params.points as Array<{ label?: unknown; value?: unknown }>)
      : [];
    const points = rawPoints
      .map((p) => ({
        label: String(p.label ?? ""),
        value: Number(p.value ?? 0),
      }))
      .filter((p) => p.label.length > 0 && Number.isFinite(p.value));

    if (points.length === 0) return null;

    const maxVal = Math.max(1, ...points.map((p) => p.value));
    const yMin = Number.isFinite(Number(diagram.params.yMin)) ? Number(diagram.params.yMin) : 0;
    const rawStep = Number(diagram.params.tickStep);
    const tickStep =
      Number.isFinite(rawStep) && rawStep > 0
        ? rawStep
        : Math.max(1, Math.ceil((maxVal - yMin) / 4));
    const rawCount = Number(diagram.params.tickCount);
    const tickCount =
      Number.isFinite(rawCount) && rawCount > 0
        ? Math.floor(rawCount)
        : Math.max(1, Math.ceil((maxVal - yMin) / tickStep));
    const yMax = yMin + tickStep * tickCount;

    const left = 46;
    const right = 332;
    const top = 22;
    const bottom = 172;
    const plotW = right - left;
    const plotH = bottom - top;
    const scaleY = (v: number) => bottom - ((v - yMin) / Math.max(1, yMax - yMin)) * plotH;
    const scaleX = (i: number) =>
      points.length === 1 ? (left + right) / 2 : left + (i / (points.length - 1)) * plotW;

    const ticks = Array.from({ length: tickCount + 1 }, (_, i) => yMin + i * tickStep);
    const polylinePoints = points.map((p, i) => `${scaleX(i)},${scaleY(p.value)}`).join(" ");
    // Include plotted input values in aria-label (matching bar_chart/pictograph) so
    // screen-reader users receive the same graph data as sighted students. Visual SVG
    // point-value labels remain hidden when showValues is false.
    const pointSummary = points.map((p) => `${p.label}: ${p.value}`).join(", ");
    const ariaLabel = title
      ? t("diagram.lineGraphTitled", {
          title,
          step: tickStep,
          points: pointSummary,
          defaultValue: `Line graph ${title} with axis in steps of ${tickStep}. Points: ${pointSummary}`,
        })
      : t("diagram.lineGraph", {
          step: tickStep,
          points: pointSummary,
          defaultValue: `Line graph with axis in steps of ${tickStep}. Points: ${pointSummary}`,
        });

    return (
      <figure className="w-full max-w-lg rounded-xl border border-slate-200 bg-slate-50 p-3">
        {title ? (
          <figcaption className="mb-1.5 text-center text-sm font-extrabold text-slate-800">
            {title}
          </figcaption>
        ) : null}
        <svg
          viewBox="0 0 360 214"
          className="h-auto w-full rounded-lg bg-white"
          role="img"
          aria-label={ariaLabel}
          data-testid="diagram-line-graph"
        >
          {yLabel ? (
            <text
              x={left}
              y={13}
              textAnchor="start"
              fontSize="11"
              fontWeight="700"
              fill="#475569"
            >
              {yLabel}
            </text>
          ) : null}
          {ticks.map((tick) => {
            const y = scaleY(tick);
            return (
              <g key={`tick-${tick}`}>
                <line
                  x1={left}
                  x2={right}
                  y1={y}
                  y2={y}
                  stroke={tick === yMin ? "#334155" : "#E2E8F0"}
                  strokeWidth={tick === yMin ? 2 : 1}
                />
                <text
                  x={left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  fontWeight="600"
                  fill="#334155"
                >
                  {tick}
                </text>
              </g>
            );
          })}
          {points.map((p, i) => {
            const x = scaleX(i);
            return (
              <g key={`x-${p.label}-${i}`}>
                <line
                  x1={x}
                  x2={x}
                  y1={top}
                  y2={bottom}
                  stroke="#F1F5F9"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={x}
                  y={bottom + 18}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="#0F172A"
                >
                  {p.label}
                </text>
              </g>
            );
          })}
          <path
            d={`M ${left} ${top} V ${bottom} H ${right}`}
            fill="none"
            stroke="#334155"
            strokeWidth="2"
          />
          {xLabel ? (
            <text
              x={(left + right) / 2}
              y={206}
              textAnchor="middle"
              fontSize="11"
              fontWeight="700"
              fill="#475569"
            >
              {xLabel}
            </text>
          ) : null}
          <polyline
            fill="none"
            stroke="#4F46E5"
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />
          {points.map((p, i) => {
            const cx = scaleX(i);
            const cy = scaleY(p.value);
            return (
              <g key={`pt-${p.label}-${i}`}>
                <circle
                  cx={cx}
                  cy={cy}
                  r="5.5"
                  fill="#4F46E5"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                {showValues ? (
                  <text
                    x={cx}
                    y={cy - 10}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="800"
                    fill="#312E81"
                  >
                    {p.value}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {legend ? (
          <div className="mt-2 flex items-center justify-center gap-2 text-xs font-semibold text-slate-700">
            <span className="inline-block h-0.5 w-5 rounded bg-indigo-600" aria-hidden="true" />
            <span>
              {t("diagram.lineGraphLegend", {
                label: legend,
                defaultValue: `Series: ${legend}`,
              })}
            </span>
          </div>
        ) : null}
      </figure>
    );
  }

  return null;
}
