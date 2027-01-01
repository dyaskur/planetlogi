import type { HTMLAttributes, ReactNode } from "react";

export interface GalaxyCardProps extends HTMLAttributes<HTMLDivElement> {
  surface?: "space" | "paper";
  children: ReactNode;
}

export function GalaxyCard({
  surface = "space",
  className = "",
  children,
  ...props
}: GalaxyCardProps) {
  const surfaceClass =
    surface === "paper"
      ? "bg-[#FAFBFD] text-[#111827] border border-slate-200 shadow-lg"
      : "bg-[var(--pl-surface,rgba(19,27,58,0.9))] text-[var(--pl-fg,#F8FAFC)] border border-[var(--pl-border,rgba(129,140,248,0.24))] shadow-xl backdrop-blur";

  return (
    <div
      data-surface={surface}
      className={`rounded-2xl p-5 ${surfaceClass} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
