import React from "react";
import CheckCircleOutlineRoundedIcon from "@mui/icons-material/CheckCircleOutlineRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import LayersRoundedIcon from "@mui/icons-material/LayersRounded";
import type { ChangeLogItem } from "../assets/changelog";
import { IconFrame, labelClass } from "./util/ModernUI";

export type ChangeLogGroup = ChangeLogItem["changes"][number];

export const formatChangeLogDate = (date: number) =>
  new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(new Date(date));

const countGroupItems = (groups: ChangeLogGroup[]) =>
  groups.reduce((total, group) => total + group.changes.length, 0);

interface PropTypes {
  item: ChangeLogItem;
  groups: ChangeLogGroup[];
  expanded: boolean;
  latest?: boolean;
  onToggle: () => void;
}

export const ChangeLogVersion = ({ item, groups, expanded, latest = false, onToggle }: PropTypes) => {
  const suffix = item.version.replace(/[^a-z0-9]/gi, "-");
  const headerId = `changelog-header-${suffix}`;
  const panelId = `changelog-panel-${suffix}`;

  return (
    <article className="theme-surface rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.035] to-transparent shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-sm">
      <button
        id={headerId}
        type="button"
        aria-label={`Toggle version ${item.version}`}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full items-start justify-between gap-4 rounded-t-3xl p-4 text-left transition hover:bg-white/[0.03] sm:p-5"
      >
        <div className="flex min-w-0 items-start gap-3">
          <IconFrame size="lg" tone={latest ? "pink" : "neutral"}>
            <LayersRoundedIcon />
          </IconFrame>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className={labelClass}>Release</p>
              {latest && (
                <span className="rounded-md border border-[rgba(244,114,182,0.35)] bg-[rgba(244,114,182,0.12)] px-2 py-0.5 text-[9px] font-bold text-white">
                  Latest
                </span>
              )}
            </div>
            <h3 className="mt-1 text-lg font-bold text-white">v{item.version}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{formatChangeLogDate(item.date)}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <div className="hidden text-right sm:block">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{groups.length} groups</p>
            <p className="mt-0.5 text-xs font-bold text-white">{countGroupItems(groups)} changes</p>
          </div>
          <ExpandMoreRoundedIcon
            className={`text-slate-500 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
            fontSize="small"
          />
        </div>
      </button>

      <div
        id={panelId}
        role="region"
        aria-labelledby={headerId}
        hidden={!expanded}
        className="border-t border-white/[0.08] p-4 sm:p-5"
      >
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((group, groupIndex) => (
            <div
              key={`${group.title}-${groupIndex}`}
              className="rounded-2xl border border-white/[0.08] bg-black/20 p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <IconFrame size="sm" tone="neutral">
                    <CheckCircleOutlineRoundedIcon />
                  </IconFrame>
                  <h4 className="truncate text-sm font-bold text-white">{group.title}</h4>
                </div>
                <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                  {group.changes.length}
                </span>
              </div>
              <ul className="mt-3 space-y-2">
                {group.changes.map((text, changeIndex) => (
                  <li key={changeIndex} className="flex gap-2.5 text-xs leading-relaxed text-slate-300">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
};
