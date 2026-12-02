import React from "react";

type IconFrameSize = "sm" | "md" | "lg";
type IconFrameTone = "pink" | "neutral";

const iconFrameSizes: Record<IconFrameSize, string> = {
  sm: "h-8 w-8 rounded-lg [&>svg]:!h-4 [&>svg]:!w-4",
  md: "h-10 w-10 rounded-xl [&>svg]:!h-[18px] [&>svg]:!w-[18px]",
  lg: "h-12 w-12 rounded-2xl [&>svg]:!h-5 [&>svg]:!w-5",
};

const iconFrameTones: Record<IconFrameTone, string> = {
  pink: "osuarc-icon-frame osuarc-icon-frame--pink bbd-icon-frame bbd-icon-frame--pink border-pink-400/25 bg-pink-500/10 text-white",
  neutral: "osuarc-icon-frame osuarc-icon-frame--neutral bbd-icon-frame bbd-icon-frame--neutral border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] text-slate-300",
};

export const IconFrame: React.FC<{
  children: React.ReactNode;
  size?: IconFrameSize;
  tone?: IconFrameTone;
  className?: string;
}> = ({ children, size = "md", tone = "pink", className = "" }) => (
  <span
    aria-hidden="true"
    className={`grid shrink-0 place-items-center border shadow-[inset_0_1px_0_rgba(255,255,255,.08)] ${iconFrameTones[tone]} ${iconFrameSizes[size]} ${className}`}
  >
    {children}
  </span>
);

// Explicit RGBA avoids the accent-remap rule matching `hover:bg-pink-*` and
// tinting every action button pink even when it is idle.
export const glassButtonClass =
  "osuarc-glass-button bbd-glass-button inline-flex items-center justify-center gap-2 rounded-xl border border-[rgba(244,114,182,0.25)] bg-black/25 px-3.5 py-2 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,.04)] transition duration-200 hover:border-[rgba(244,114,182,0.45)] hover:bg-[rgba(244,114,182,0.10)] disabled:cursor-not-allowed disabled:opacity-40";

// Explicit RGBA keeps the theme's `[class*="border-pink-"]` / `bg-pink-`
// accent-remap from tinting inactive chips pink through their hover classes.
export const chipClass = (active: boolean) =>
  `osuarc-chip bbd-chip ${active ? "osuarc-chip--active bbd-chip--active" : "osuarc-chip--idle bbd-chip--idle"} rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
    active
      ? "border-[rgba(244,114,182,0.42)] bg-[rgba(244,114,182,0.15)] text-white shadow-[0_0_16px_rgba(244,114,182,.08)]"
      : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-[rgba(244,114,182,0.25)] hover:bg-[rgba(244,114,182,0.06)] hover:text-white"
  }`;

export const largeChipClass = (active: boolean) =>
  `osuarc-chip osuarc-large-chip bbd-chip bbd-large-chip ${active ? "osuarc-chip--active bbd-chip--active" : "osuarc-chip--idle bbd-chip--idle"} rounded-xl border px-3.5 py-2 text-sm font-medium transition-all ${
    active
      ? "border-[rgba(244,114,182,0.42)] bg-[rgba(244,114,182,0.15)] text-white shadow-[0_0_18px_rgba(244,114,182,.1)]"
      : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-[rgba(244,114,182,0.25)] hover:bg-[rgba(244,114,182,0.06)] hover:text-white"
  }`;

// Keep the pink identity, but at a low alpha so white text stays readable.
// Explicit RGBA avoids the accent-remap CSS replacing these stops with the
// full-strength rose accent.
export const pageHeaderTint =
  "osuarc-page-header bbd-page-header page-header-neutral bg-gradient-to-br from-[rgba(244,114,182,0.38)] via-[rgba(236,72,153,0.18)] to-transparent";

export const pageHeaderGlow =
  "osuarc-page-glow bbd-page-glow pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[rgba(244,114,182,0.18)] blur-3xl";

export const sectionClass =
  "osuarc-section bbd-section theme-surface rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent p-5 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-sm sm:p-6";

export const labelClass =
  "osuarc-label bbd-label font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500";

export const SectionHeading: React.FC<{
  icon: React.ReactNode;
  iconTone?: "pink" | "neutral";
  eyebrow?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}> = ({ icon, iconTone = "pink", eyebrow, title, subtitle, right }) => (
  <div className="mb-5 flex items-start justify-between gap-3">
    <div className="flex min-w-0 items-start gap-3">
      <IconFrame tone={iconTone}>{icon}</IconFrame>
      <div className="min-w-0">
        {eyebrow && <p className={labelClass}>{eyebrow}</p>}
        <h2 className="osuarc-section-title bbd-section-title truncate text-base font-bold text-white">{title}</h2>
        {subtitle && <p className="osuarc-section-subtitle bbd-section-subtitle mt-0.5 text-xs text-slate-400">{subtitle}</p>}
      </div>
    </div>
    {right}
  </div>
);

export const MiniStat: React.FC<{
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  accent?: string;
}> = ({ label, value, icon, accent = "text-white" }) => (
  <div className="osuarc-mini-stat bbd-mini-stat min-w-0 rounded-2xl border border-white/[0.07] bg-black/20 px-3.5 py-3">
    <div className="flex items-center gap-2">
      {icon && <IconFrame size="sm">{icon}</IconFrame>}
      <p className={labelClass}>{label}</p>
    </div>
    <p className={`mt-2 truncate text-lg font-black leading-tight ${accent}`}>{value}</p>
  </div>
);
