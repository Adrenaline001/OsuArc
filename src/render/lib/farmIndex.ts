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
  { id: "stream", label: "Stream", emoji: "🌊", note: "Collector stream lists" },
  { id: "jump", label: "Jump", emoji: "🦘", note: "Collector jump lists" },
  { id: "speed", label: "Speed", emoji: "⚡", note: "Collector speed lists" },
  { id: "mostPlayed", label: "Popular maps", emoji: "🔥", note: "Top plays + favourites" },
] as const;

export type FarmTypeId = (typeof FARM_TYPE_OPTIONS)[number]["id"];
export type FarmSort = "random" | "fit" | "pp" | "ppPerMin" | "newest";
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
export const adjustedStats = (difficulty: FarmDifficulty, mod: string) => {
  let ar = difficulty.ar;
  let bpm = difficulty.bpm;
  let stars = difficulty.stars;
  let length = difficulty.length;
  const hasHr = mod.includes("HR");
  const hasEz = mod.includes("EZ");
  const hasDt = mod.includes("DT") || mod.includes("NC");
  const hasHt = mod.includes("HT");

  if (hasHr) {
    ar = Math.min(10, round(ar * 1.4));
  } else if (hasEz) {
    ar = round(ar * 0.5);
  }

  if (hasDt) {
    bpm = round(bpm * 1.5);
    length = round(length / 1.5);
    // DT AR uses the ms curve; this is a close approximation for display.
    const ms = ar <= 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    const dtAr = ms <= 1200 ? (1800 - ms / 1.5) / 120 : 5 + (1200 - ms / 1.5) / 150;
    ar = round(Math.min(11, Math.max(0, dtAr)));
  } else if (hasHt) {
    bpm = round(bpm * 0.75);
    length = round(length / 0.75);
    const ms = ar <= 5 ? 1800 - 120 * ar : 1200 - 150 * (ar - 5);
    const htAr = ms <= 1200 ? (1800 - ms / 0.75) / 120 : 5 + (1200 - ms / 0.75) / 150;
    ar = round(Math.min(11, Math.max(0, htAr)));
  }

  // No reliable per-mod star rating is available in the bundled index.
  // Keep stars as the base difficulty rating and expose isEstimated so the UI
  // can avoid presenting fake precision.
  return {
    ar,
    bpm,
    stars: round(stars, 2),
    length,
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
  modAdjusted: boolean;
  sort: FarmSort;
  randomSeed?: number;
}

export const recommendFarmSets = (options: FarmRecommendOptions): FarmRecommendation[] => {
  const index = farmIndexState;
  if (!index) return [];

  const key = indexPpKey(options.mod);
  const selectedTypes = new Set(options.types);
  const out: FarmRecommendation[] = [];

  type Rec = FarmRecommendation & { _typeMatched: boolean };
  const matched: Rec[] = [];
  const unmatched: Rec[] = [];

  for (const set of index.sets) {
    const pp = set.pp[key];
    if (!Number.isFinite(pp)) continue;

    const difficulty = baseDifficulty(set);
    if (!difficulty) continue;

    const typeMatched = !selectedTypes.size || options.types.some((id) => matchesFarmType(set, id));

    if (!inRange(pp, options.minPp, options.maxPp)) continue;

    const stats = options.modAdjusted
      ? adjustedStats(difficulty, options.mod)
      : { ar: difficulty.ar, bpm: difficulty.bpm, stars: difficulty.stars, length: difficulty.length, isEstimated: false };

    if (!inRange(stats.ar, options.minAr, options.maxAr)) continue;
    if (!inRange(stats.bpm, options.minBpm, options.maxBpm)) continue;
    // Star rating adjustments are approximate; only filter by stars when using base stats.
    if (!stats.isEstimated && !inRange(stats.stars, options.minStars, options.maxStars)) continue;
    if (stats.isEstimated && !inRange(difficulty.stars, options.minStars, options.maxStars)) continue;

    const ppPerMin = pp / Math.max(1, stats.length / 60);
    const mid = options.minPp !== null && options.maxPp !== null
      ? (options.minPp + options.maxPp) / 2
      : options.minPp ?? options.maxPp;
    const fit = mid && mid > 0
      ? Math.max(0, Math.min(100, 100 - (Math.abs(pp - mid) / mid) * 100))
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
      pp: round(pp),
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
    ppPerMin: (a, b) => b.ppPerMin - a.ppPerMin,
    newest: (a, b) => b.set.approvedDate - a.set.approvedDate,
  };
  const cmp = comparators[options.sort] || comparators.fit;
  matched.sort(cmp);
  if (selectedTypes.size) unmatched.sort(cmp);
  return strip([...matched, ...unmatched]);
};
