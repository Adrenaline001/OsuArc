import farmStreamSeedData from "../../assets/farm-stream-seed.json";
import { COLLECTOR_CATEGORY_SEED } from "../../app/ipc/collector-category-seed";

// Hinamizawa uses a different label order for two farm combos.
const PP_MOD_KEYS: Record<string, string> = { HDDTHR: "HDHRDT", FLHDDT: "HDDTFL" };
export const ppModKey = (mod: string) => PP_MOD_KEYS[mod] || mod;

// The bundled farm index keeps the filter server's original key names, so the
// picker's user-friendly HDHRDT label has to be translated back before lookup.
const INDEX_PP_KEYS: Record<string, string> = {
  HDHRDT: "HDDTHR",
  HDDTHR: "HDDTHR",
  FLHDDT: "HDDTFL",
};
export const indexPpKey = (mod: string) => INDEX_PP_KEYS[mod] || mod;

export const FARM_MODS = [
  "NM", "HD", "HR", "DT", "FL", "HT",
  "HDHR", "HDDT", "HRDT", "HDDTHR",
  "HDHRFL", "HDDTFL", "HDHRDTFL",
] as const;

export const LOCKED_CARD_MODS = ["NM", "HD", "HR", "HDHR", "DT", "HDDT"] as const;

export const FARM_TYPE_OPTIONS = [
  { id: "stream", label: "Stream", emoji: "🏃", note: "Collector stream lists" },
  { id: "jump", label: "Jump", emoji: "🦘", note: "Collector jump lists" },
  { id: "speed", label: "Speed", emoji: "⚡", note: "Collector speed lists" },
  { id: "mostPlayed", label: "Popular maps", emoji: "🔥", note: "Top plays + favourites" },
] as const;

export type FarmTypeId = (typeof FARM_TYPE_OPTIONS)[number]["id"];
export type FarmSort = "random" | "fit" | "pp" | "newest";
export type FarmMapSource = "all" | "owned" | "missing";

export interface FarmDifficulty {
  id: number;
  version: string;
  stars: number;
  ar: number;
  bpm: number;
  length: number;
  tags: string[];
}

export interface FarmSet {
  setId: number;
  title: string;
  artist: string;
  creator: string;
  approved: string;
  approvedDate: number;
  playCount: number;
  favouriteCount: number;
  pp: Record<string, number>;
  bestDifficultyId: number;
  tags: string[];
  difficulties: FarmDifficulty[];
}

export interface FarmIndex {
  version: number;
  generatedAt: string;
  mods: string[];
  count: number;
  sets: FarmSet[];
}

export interface FarmRecommendation {
  set: FarmSet;
  difficulty: FarmDifficulty;
  pp: number;
  ppPerMin: number;
  fit: number;
  reasons: string[];
}

// The generated index can hold the whole osu! standard pool. The renderer asks
// the main process for it only when Farm Finder is opened, so the large JSON is
// never part of the startup bundle and no cards are rendered from it directly.
let farmIndexState: FarmIndex | null = null;
let farmIndexPromise: Promise<FarmIndex> | null = null;
let maxPlayCount = 1;
let maxFavouriteCount = 1;
export let POPULAR_THRESHOLD = 0;

const applyFarmIndex = (data: FarmIndex) => {
  farmIndexState = data;
  maxPlayCount = data.sets.reduce(
    (max, set) => Math.max(max, Number(set.playCount) || 0),
    1,
  );
  maxFavouriteCount = data.sets.reduce(
    (max, set) => Math.max(max, Number(set.favouriteCount) || 0),
    1,
  );
  const sortedPopularity = data.sets.map(popularityScore).sort((a, b) => b - a);
  POPULAR_THRESHOLD = sortedPopularity[Math.floor(sortedPopularity.length * 0.1)] || 0;
  resolveTypeSets(data);
};

export const loadFarmIndex = (): Promise<FarmIndex> => {
  if (farmIndexState) return Promise.resolve(farmIndexState);
  if (!farmIndexPromise) {
    farmIndexPromise = window.electron.getFarmIndex()
      .then((data) => {
        const index = data as FarmIndex;
        applyFarmIndex(index);
        return index;
      })
      .catch((error) => {
        farmIndexPromise = null;
        throw error;
      });
  }
  return farmIndexPromise;
};

export const getFarmIndex = (): FarmIndex | null => farmIndexState;

// Jump/Speed use the same osu!Collector lists as the Collector tab. Stream uses
// the filter server's native Stream column, bundled at build time, because the
// Collector snapshot has no Stream seed. Popular maps are derived from the
// bundled farm index instead of a Collector list.
//
// Collector seed IDs can be either set IDs or difficulty IDs. Resolve them to
// set IDs once the farm index is loaded so type filtering is accurate.
const rawTypeIds = new Map<FarmTypeId, Set<number>>();
const resolvedTypeSets = new Map<FarmTypeId, Set<number>>();
const streamSets = new Set((farmStreamSeedData as { setIds: number[] }).setIds);
for (const option of FARM_TYPE_OPTIONS) {
  const raw = option.id === "stream" ? streamSets : new Set<number>(COLLECTOR_CATEGORY_SEED[option.id] || []);
  rawTypeIds.set(option.id, raw);
  resolvedTypeSets.set(option.id, new Set<number>());
}

const resolveTypeSets = (data: FarmIndex) => {
  const idToSetId = new Map<number, number>();
  for (const set of data.sets) {
    idToSetId.set(set.setId, set.setId);
    for (const diff of set.difficulties || []) {
      idToSetId.set(diff.id, set.setId);
    }
    if (Number.isFinite(set.bestDifficultyId)) {
      idToSetId.set(set.bestDifficultyId, set.setId);
    }
  }

  for (const option of FARM_TYPE_OPTIONS) {
    if (option.id === "mostPlayed") {
      resolvedTypeSets.set(option.id, new Set<number>());
      continue;
    }
    const raw = rawTypeIds.get(option.id) || new Set<number>();
    const resolved = new Set<number>();
    Array.from(raw).forEach((id) => {
      const setId = idToSetId.get(id);
      if (setId) resolved.add(setId);
    });
    resolvedTypeSets.set(option.id, resolved);
  }
};

// Popularity blends plays and favourites so famous maps are not decided by plays alone.
const popularityScore = (set: FarmSet): number =>
  ((Number(set.playCount) || 0) / maxPlayCount) * 0.8 +
  ((Number(set.favouriteCount) || 0) / maxFavouriteCount) * 0.2;

const isPopular = (set: FarmSet): boolean => popularityScore(set) >= POPULAR_THRESHOLD;

const baseDifficulty = (set: FarmSet): FarmDifficulty | undefined => set.difficulties[0];

export const matchesFarmType = (set: FarmSet, id: FarmTypeId): boolean => {
  if (id === "mostPlayed") return isPopular(set);
  const resolved = resolvedTypeSets.get(id);
  if (resolved && resolved.size > 0) return resolved.has(set.setId);
  const raw = rawTypeIds.get(id);
  return raw?.has(set.setId) ?? false;
};

export const tagsForSet = (setId: number): string[] =>
  FARM_TYPE_OPTIONS.filter((option) => {
    if (option.id === "mostPlayed") return false;
    const resolved = resolvedTypeSets.get(option.id);
    if (resolved && resolved.size > 0) return resolved.has(setId);
    return rawTypeIds.get(option.id)?.has(setId) ?? false;
  }).map((option) => option.label);

export const allTagsForSet = (set: FarmSet): string[] => {
  const collector = tagsForSet(set.setId);
  const derived: string[] = [];
  if (isPopular(set)) derived.push("Popular maps");
  return Array.from(new Set([...set.tags, ...collector, ...derived])).filter((tag) => tag !== "Mixed");
};

const round = (value: number, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

// Approximate mod-adjusted stats. Hinamizawa gives exact PP but not per-mod
// star rating/AR/BPM in the bundled index, so mod-adjusted star/AR values are
// estimates and must be labelled as such in the UI. Prefer base stats when
// accuracy matters.
// Rough osu!standard accuracy->PP factor (used only for filtering/sorting when accuracy != 100).
// Real per-card PP at selected accuracy is fetched from Hinamizawa pp-calc in the UI.
export const ppAccuracyMultiplier = (accuracy: number): number => {
  const a = Math.min(100, Math.max(0, accuracy));
  if (a >= 100) return 1;
  // Conservative osu!standard accuracy->PP curve for range filtering.
  // Real per-card PP comes from Hinamizawa pp-calc in the UI when available;
  // this estimate is intentionally a bit strict to avoid showing below-min maps.
  const points: Array<[number, number]> = [[100,1],[99,0.94],[98,0.885],[97,0.83],[96,0.775],[95,0.72],[94,0.675],[93,0.63],[92,0.585],[90,0.52],[85,0.39],[80,0.29],[75,0.22],[70,0.16],[60,0.09],[50,0.045]];
  for (let i=0;i<points.length-1;i++){
    const [a1,m1]=points[i]; const [a2,m2]=points[i+1];
    if (a <= a1 && a >= a2) {
      const t=(a-a2)/(a1-a2); return m2 + t*(m1-m2);
    }
  }
  return 0.045;
};

export const adjustedStats = (difficulty: FarmDifficulty, mod: string) => {
  let ar = difficulty.ar;
  let bpm = difficulty.bpm;
  let stars = difficulty.stars;
  let length = difficulty.length;
  const hasHr = mod.includes("HR");
  const hasEz = mod.includes("EZ");
  const hasDt = mod.includes("DT") || mod.includes("NC");
  const hasHt = mod.includes("HT");

  // HR/EZ adjust the base AR first (osu! applies these before speed mods).
  if (hasHr) {
    ar = Math.min(10, ar * 1.4);
  } else if (hasEz) {
    ar = ar * 0.5;
  }

  // DT/HT then change approach timing. DT can push AR above 10 (AR10+DT = 11).
  if (hasDt) {
    bpm = bpm * 1.5;
    length = length / 1.5;
    const ms = ar <= 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    const dtMs = ms / 1.5;
    const dtAr = dtMs > 1200 ? (1800 - dtMs) / 120 : 5 + (1200 - dtMs) / 150;
    ar = Math.min(11, Math.max(-5, dtAr));
  } else if (hasHt) {
    bpm = bpm * 0.75;
    length = length / 0.75;
    const ms = ar <= 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    const htMs = ms / 0.75;
    const htAr = htMs > 1200 ? (1800 - htMs) / 120 : 5 + (1200 - htMs) / 150;
    ar = Math.min(11, Math.max(-5, htAr));
  }

  return {
    ar: round(ar, 2),
    bpm: round(bpm, 0),
    stars: round(stars, 2),
    length: round(length, 0),
    isEstimated: hasHr || hasEz || hasDt || hasHt || mod.includes("FL"),
  };
};

const inRange = (value: number, min: number | null, max: number | null) =>
  (!Number.isFinite(min) || value >= (min as number)) &&
  (!Number.isFinite(max) || value <= (max as number));

/** Deterministic Fisher-Yates so a seed gives the same random batch on re-render. */
const seededShuffle = <T,>(items: T[], seed: number): T[] => {
  const shuffled = [...items];
  let state = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const swap = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = swap;
  }
  return shuffled;
};

export interface FarmRecommendOptions {
  mod: string;
  minPp: number | null;
  maxPp: number | null;
  types: FarmTypeId[];
  minAr: number | null;
  maxAr: number | null;
  minBpm: number | null;
  maxBpm: number | null;
  minStars: number | null;
  maxStars: number | null;
  minLength?: number | null;
  maxLength?: number | null;
  modAdjusted: boolean;
  sort: FarmSort;
  randomSeed?: number;
  accuracy?: number;
  // When false, PP min/max matches 100% PP. Default true = match PP at selected accuracy.
  useAccuracyForRange?: boolean;
}

export interface SimilarFarmOptions {
  targetSetId: number;
  targetDifficultyId: number;
  mod: string;
  types: FarmTypeId[];
  minAr: number | null;
  maxAr: number | null;
  minBpm: number | null;
  maxBpm: number | null;
  minStars: number | null;
  maxStars: number | null;
  minLength?: number | null;
  maxLength?: number | null;
  modAdjusted: boolean;
  limit?: number;
}

export interface SimilarFarmRecommendation extends FarmRecommendation {
  similarity: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const normDiff = (a: number, b: number, scale: number) => clamp01(1 - Math.abs(a - b) / Math.max(scale, 0.0001));
const formatLength = (seconds: number) => {
  const safe = Math.max(0, Math.round(seconds));
  return Math.floor(safe / 60) + ":" + String(safe % 60).padStart(2, "0");
};

const getDifficultyById = (set: FarmSet, id: number): FarmDifficulty | undefined =>
  (set.difficulties || []).find((d) => d.id === id) || baseDifficulty(set);

export const recommendSimilarFarmSets = (options: SimilarFarmOptions): SimilarFarmRecommendation[] => {
  const index = farmIndexState;
  if (!index) return [];
  const targetSet = index.sets.find((s) => s.setId === options.targetSetId);
  if (!targetSet) return [];
  const targetDiff = getDifficultyById(targetSet, options.targetDifficultyId);
  if (!targetDiff) return [];
  const key = indexPpKey(options.mod);
  const targetPp = targetSet.pp[key];
  if (!Number.isFinite(targetPp)) return [];

  const targetStats = options.modAdjusted
    ? adjustedStats(targetDiff, options.mod)
    : { ar: targetDiff.ar, bpm: targetDiff.bpm, stars: targetDiff.stars, length: targetDiff.length, isEstimated: false };
  const targetPpPerMin = (targetPp as number) / Math.max(1, targetStats.length / 60);
  const targetTagSet = new Set(allTagsForSet(targetSet));

  const out: SimilarFarmRecommendation[] = [];
  for (const set of index.sets) {
    if (set.setId === targetSet.setId) continue;
    const pp = set.pp[key];
    if (!Number.isFinite(pp)) continue;
    const difficulty = baseDifficulty(set);
    if (!difficulty) continue;

    const stats = options.modAdjusted
      ? adjustedStats(difficulty, options.mod)
      : { ar: difficulty.ar, bpm: difficulty.bpm, stars: difficulty.stars, length: difficulty.length, isEstimated: false };

    if (!inRange(stats.ar, options.minAr, options.maxAr)) continue;
    if (!inRange(stats.bpm, options.minBpm, options.maxBpm)) continue;
    if (!stats.isEstimated && !inRange(stats.stars, options.minStars, options.maxStars)) continue;
    if (stats.isEstimated && !inRange(difficulty.stars, options.minStars, options.maxStars)) continue;
    if (!inRange(stats.length, options.minLength ?? null, options.maxLength ?? null)) continue;
    if (options.types.length && !options.types.some((id) => matchesFarmType(set, id))) continue;

    const ppPerMin = pp / Math.max(1, stats.length / 60);

    // Gameplay-feel similarity (same mod/stats space): weighted distance.
    const starS = normDiff(stats.stars, targetStats.stars, 2.0);
    const arS = normDiff(stats.ar, targetStats.ar, 4.0);
    const bpmS = normDiff(stats.bpm, targetStats.bpm, 120);
    const lenS = normDiff(stats.length, targetStats.length, 180);
    const ppS = normDiff(pp, targetPp as number, Math.max(80, (targetPp as number) * 0.35));
    const ppmS = normDiff(ppPerMin, targetPpPerMin, Math.max(3, targetPpPerMin * 0.45));

    const tags = allTagsForSet(set);
    let tagOverlap = 0;
    for (const t of tags) if (targetTagSet.has(t)) tagOverlap++;
    const tagS = targetTagSet.size ? Math.min(1, tagOverlap / Math.min(3, targetTagSet.size)) : 0;

    const score = starS * 0.30 + ppS * 0.20 + ppmS * 0.15 + bpmS * 0.12 + arS * 0.08 + lenS * 0.10 + tagS * 0.05;
    const similarity = Math.round(clamp01(score) * 100);

    const reasons: string[] = [];
    reasons.push(similarity + "% similar");
    if (starS > 0.9) reasons.push("Stars " + stats.stars.toFixed(2));
    if (bpmS > 0.9) reasons.push("BPM " + Math.round(stats.bpm));
    if (arS > 0.9) reasons.push("AR " + stats.ar.toFixed(1));
    if (lenS > 0.9) reasons.push("Len " + formatLength(stats.length));
    if (ppS > 0.9) reasons.push(Math.round(pp) + "pp");
    if (ppmS > 0.9) reasons.push(Math.round(ppPerMin) + " pp/min");
    for (const t of tags) { if (targetTagSet.has(t) && reasons.length < 5) reasons.push(t); }
    if (set.creator === targetSet.creator && reasons.length < 5) reasons.push("Same mapper");
    if (reasons.length === 1) reasons.push("Closest gameplay stats");

    out.push({
      set,
      difficulty,
      pp: round(pp),
      ppPerMin: round(ppPerMin),
      fit: round(similarity),
      reasons: Array.from(new Set(reasons)).slice(0, 4),
      similarity,
    });
  }

  out.sort((a, b) => b.similarity - a.similarity || Math.abs(a.pp - (targetPp as number)) - Math.abs(b.pp - (targetPp as number)) || b.ppPerMin - a.ppPerMin);
  return out.slice(0, options.limit ?? 200);
};

export const recommendFarmSets = (options: FarmRecommendOptions): FarmRecommendation[] => {
  const index = farmIndexState;
  if (!index) return [];

  const key = indexPpKey(options.mod);
  const accMult = ppAccuracyMultiplier(options.accuracy ?? 100);
  const selectedTypes = new Set(options.types);

  type Rec = FarmRecommendation & { _typeMatched: boolean };
  const matched: Rec[] = [];
  const unmatched: Rec[] = [];

  for (const set of index.sets) {
    const ppRaw = set.pp[key];
    if (!Number.isFinite(ppRaw)) continue;
    const pp = (ppRaw as number) * accMult;

    const difficulty = baseDifficulty(set);
    if (!difficulty) continue;

    const typeMatched = !selectedTypes.size || options.types.some((id) => matchesFarmType(set, id));

    // PP range can match 100% PP or PP at selected accuracy.
    // Index/estimated PP can be off, so keep tolerance here; UI exact pp-calc post-filter removes real out-of-range maps.
    const ppForFilter = options.useAccuracyForRange === false ? (ppRaw as number) : pp;
    const tol = Math.max(10, (ppRaw as number) * 0.1);
    const minPp = options.minPp !== null ? (options.minPp as number) - tol : null;
    const maxPp = options.maxPp !== null ? (options.maxPp as number) + tol : null;
    if (!inRange(ppForFilter, minPp, maxPp)) continue;

    const stats = options.modAdjusted
      ? adjustedStats(difficulty, options.mod)
      : { ar: difficulty.ar, bpm: difficulty.bpm, stars: difficulty.stars, length: difficulty.length, isEstimated: false };

    if (!inRange(stats.ar, options.minAr, options.maxAr)) continue;
    if (!inRange(stats.bpm, options.minBpm, options.maxBpm)) continue;
    // Star rating adjustments are approximate; only filter by stars when using base stats.
    if (!stats.isEstimated && !inRange(stats.stars, options.minStars, options.maxStars)) continue;
    if (stats.isEstimated && !inRange(difficulty.stars, options.minStars, options.maxStars)) continue;
    if (!inRange(stats.length, options.minLength ?? null, options.maxLength ?? null)) continue;

    // Store raw 100% PP in the recommendation so the UI can apply accuracy once
    // (avoid double-multiplying acc on the card).
    const ppPerMin = (ppRaw as number) / Math.max(1, stats.length / 60);
    const mid = options.minPp !== null && options.maxPp !== null
      ? (options.minPp + options.maxPp) / 2
      : options.minPp ?? options.maxPp;
    const fit = mid && mid > 0
      ? Math.max(0, Math.min(100, 100 - (Math.abs(ppForFilter - mid) / mid) * 100))
      : 50;

    const reasons: string[] = [];
    for (const id of options.types) {
      if (!matchesFarmType(set, id)) continue;
      const option = FARM_TYPE_OPTIONS.find((candidate) => candidate.id === id);
      if (option) reasons.push(option.label);
    }
    if (!typeMatched && selectedTypes.size) reasons.push("More picks");
    if (isPopular(set)) reasons.push("Popular maps");
    if (ppPerMin >= 8) reasons.push("Fast PP/min");
    if (fit >= 90) reasons.push("Near your PP");
    const uniqueReasons = Array.from(new Set(reasons)).slice(0, 3);
    if (!uniqueReasons.length) uniqueReasons.push("Farm index pick");

    const rec: Rec = {
      set,
      difficulty,
      pp: round(ppRaw as number),
      ppPerMin: round(ppPerMin),
      fit: round(fit),
      reasons: uniqueReasons,
      _typeMatched: typeMatched,
    };
    (typeMatched ? matched : unmatched).push(rec);
  }

  const strip = (items: Rec[]): FarmRecommendation[] => items.map(({ _typeMatched, ...item }) => item);

  if (options.sort === "random") {
    const shuffledMatched = seededShuffle(matched, options.randomSeed ?? 1);
    const shuffledUnmatched = selectedTypes.size ? seededShuffle(unmatched, (options.randomSeed ?? 1) + 17) : [];
    return strip([...shuffledMatched, ...shuffledUnmatched]);
  }

  const comparators: Record<Exclude<FarmSort, "random">, (a: Rec, b: Rec) => number> = {
    fit: (a, b) => b.fit - a.fit || b.ppPerMin - a.ppPerMin,
    pp: (a, b) => b.pp - a.pp,
    newest: (a, b) => b.set.approvedDate - a.set.approvedDate,
  };
  const cmp = comparators[options.sort] || comparators.fit;
  matched.sort(cmp);
  if (selectedTypes.size) unmatched.sort(cmp);
  return strip([...matched, ...unmatched]);
};




