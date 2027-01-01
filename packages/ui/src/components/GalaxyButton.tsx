import type { ButtonHTMLAttributes, ReactNode } from "react";

export type GalaxyButtonVariant = "primary" | "secondary" | "gold" | "ghost" | "danger";

export interface GalaxyButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GalaxyButtonVariant;
  size?: "md" | "lg";
  children: ReactNode;
}

const VARIANT_CLASSES: Record<GalaxyButtonVariant, string> = {
  primary:
    "bg-[var(--pl-primary,#6366F1)] hover:bg-[var(--pl-primary-hover,#5558E6)] text-[var(--pl-primary-fg,#FFFFFF)] planetlogi-keep-white shadow-lg border border-white/20",
  secondary:
    "bg-[var(--pl-secondary-bg,#1E2A55)] hover:bg-[var(--pl-secondary-hover,#2A3A73)] text-[var(--pl-secondary-fg,#F1F5F9)] border border-[var(--pl-border,rgba(129,140,248,0.24))]",
  gold:
    "bg-[#FBBF24] hover:bg-[#F59E0B] text-slate-950 font-bold shadow-lg shadow-amber-400/20",
  ghost:
    "bg-transparent hover:bg-[var(--pl-ghost-hover,rgba(255,255,255,0.1))] text-[var(--pl-ghost-fg,#E2E8F0)] border border-transparent",
  danger:
    "bg-[#EF4444] hover:bg-[#DC2626] text-white planetlogi-keep-white border border-red-400/30",
};

const SIZE_CLASSES = {
  // Minimum 44px touch target enforced for elementary kids (Grades 1-6)
  md: "min-h-11 px-4 py-2 text-sm rounded-xl",
  lg: "min-h-12 px-6 py-3 text-base rounded-2xl",
};

export function galaxyButtonClass(
  variant: GalaxyButtonVariant = "primary",
  size: "md" | "lg" = "md",
  className = ""
): string {
  return `inline-flex items-center justify-center gap-2 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pl-focus-ring,#22D3EE)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim();
}

export function GalaxyButton({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  children,
  ...props
}: GalaxyButtonProps) {
  return (
    <button
      type={type}
      className={galaxyButtonClass(variant, size, className)}
      {...props}
    >
      {children}
    </button>
  );
}
