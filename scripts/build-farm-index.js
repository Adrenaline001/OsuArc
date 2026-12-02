/* eslint-disable no-console */
// One-time build tool: creates src/assets/farm-index.json from the filter and
// Hinamizawa PP APIs. Run with NODE_PATH=<client>/node_modules.
const axios = require("axios");
const fs = require("fs");
const path = require("path");

const FILTER = "https://v2.nzbasic.com";
const PP = "https://mirror.hinamizawa.ai";
const HEADERS = { Accept: "application/json", "User-Agent": "batch-beatmap-downloader/1.3.0" };

const FARM_MODS = [
  "NM", "HD", "HR", "DT", "FL", "HT",
  "HDHR", "HDDT", "HRDT", "HDDTHR",
  "HDHRFL", "HDDTFL", "HDHRDTFL",
];
const PP_MOD_KEYS = { HDDTHR: "HDHRDT", FLHDDT: "HDDTFL" };
const ppKey = (mod) => PP_MOD_KEYS[mod] || mod;

// Farm Finder must be able to pick from the whole ranked map pool, not a
// 3,000-set preview. The filter server returns about 90k difficulties (~67k
// sets), and the renderer still shows only PAGE_SIZE cards at a time.
const TOP_BY_PLAYS = 200000;
const TOP_BY_DATE = 200000;
const MAX_SETS = Number.MAX_SAFE_INTEGER;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      try {
        out[i] = await fn(items[i], i);
      } catch (err) {
        console.error("batch failed:", String(err.message || err));
        out[i] = null;
      }
    }
  }));
  return out;
}

const chunks = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

async function fetchFilter(order, limit) {
  const r = await axios.post(`${FILTER}/v2/filter`, {
    node: {
      id: "root",
      group: {
        connector: { type: "AND", not: [] },
        children: [{ id: "m", rule: { field: "Mode", value: "osu!", operator: "=", type: "Text" } }],
      },
    },
    by: order.by,
    direction: order.direction,
    limit,
    clientId: "farm-index-build",
  }, { timeout: 120000, maxContentLength: 200 * 1024 * 1024, headers: HEADERS });
  return r.data;
}

async function fetchIdsForSets(setIds) {
  const node = {
    id: "root",
    group: {
      connector: { type: "AND", not: [] },
      children: [{
        id: "sets",
        group: {
          connector: { type: "OR", not: [] },
          children: setIds.map((id, i) => ({
            id: `s${i}`,
            rule: { field: "SetId", value: String(id), operator: "=", type: "Numeric" },
          })),
        },
      }],
    },
  };
  const r = await axios.post(`${FILTER}/v2/filter`, {
    node, clientId: "farm-index-build",
  }, { timeout: 60000, maxContentLength: 200 * 1024 * 1024, headers: HEADERS });
  return r.data?.Ids || [];
}

async function fetchDetails(ids) {
  const batches = chunks(ids, 2000);
  const results = await mapLimit(batches, 3, async (batch) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await axios.post(`${FILTER}/beatmapDetails`, batch, {
          timeout: 60000, maxContentLength: 200 * 1024 * 1024, headers: HEADERS,
        });
        if (Array.isArray(r.data)) return r.data;
      } catch (err) {
        if (attempt === 2) throw err;
        await sleep(500);
      }
    }
    return [];
  });
  return results.flat().filter(Boolean);
}

async function fetchPp(setIds, mod) {
  const batches = chunks(setIds, 100);
  const results = await mapLimit(batches, 16, async (batch) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await axios.get(`${PP}/v3/osu/pp/sets`, {
          params: { ids: batch.join(","), mods: ppKey(mod), mode: -1 },
          timeout: 30000, headers: HEADERS,
        });
        return r.data?.results || {};
      } catch (err) {
        if (attempt === 2) throw err;
        await sleep(300 * (attempt + 1));
      }
    }
    return {};
  });
  return Object.assign({}, ...results);
}

// Playstyle tags are added by the renderer from bundled Collector lists and
// the native Stream column. The details API does not expose HitObjects, so no
// local rhythm-pattern classification is possible here.
(async () => {
  console.log("Fetching candidate sets...");
  const byPlays = await fetchFilter({ by: "playCount", direction: "DESC" }, 200000);
  const byDate = await fetchFilter({ by: "approvedDate", direction: "DESC" }, 200000);
  const setIds = Array.from(new Set([
    ...byPlays.SetIds.slice(0, TOP_BY_PLAYS),
    ...byDate.SetIds.slice(0, TOP_BY_DATE),
  ])).slice(0, MAX_SETS);
  console.log("Candidate sets:", setIds.length);

  console.log("Fetching beatmap details...");
  const idBatches = chunks(setIds, 100);
  const idResults = await mapLimit(idBatches, 4, fetchIdsForSets);
  const beatmapIds = Array.from(new Set(idResults.flat().filter(Number.isFinite)));
  const details = await fetchDetails(beatmapIds);
  console.log("Difficulties:", details.length, "detail sets:", new Set(details.map((b) => b.SetId)).size);

  console.log("Fetching PP for", FARM_MODS.length, "mods...");
  const ppByMod = {};
  await mapLimit(FARM_MODS, 4, async (mod) => {
    const result = await fetchPp(setIds, mod);
    ppByMod[mod] = result;
    console.log("  mod", mod, "rated sets:", Object.keys(result).length);
  });

  const detailsBySet = new Map();
  for (const bm of details) {
    if (!detailsBySet.has(bm.SetId)) detailsBySet.set(bm.SetId, []);
    detailsBySet.get(bm.SetId).push(bm);
  }

  const sets = [];
  for (const setId of setIds) {
    const maps = detailsBySet.get(setId);
    if (!maps || !maps.length) continue;

    const pp = {};
    for (const mod of FARM_MODS) {
      const value = ppByMod[mod]?.[String(setId)];
      if (value && typeof value.max_pp === "number" && Number.isFinite(value.max_pp)) {
        pp[mod] = Math.round(value.max_pp * 10) / 10;
      }
    }
    if (!Object.keys(pp).length) continue;

    // Farm Finder only ever uses the hardest difficulty in each set. Keeping
    // just that one keeps the full-pool index small enough to load quickly.
    const difficulties = maps
      .filter((bm) => bm.Mode == null || ["osu", "osu!", "0", "standard"].includes(String(bm.Mode)))
      .map((bm) => ({
        id: bm.Id,
        version: bm.Version,
        stars: Math.round(Number(bm.Stars || 0) * 100) / 100,
        ar: Number(bm.Ar || 0),
        bpm: Number(bm.Bpm || 0),
        length: Number(bm.TotalLength || bm.HitLength || 0),
        tags: [],
      }))
      .sort((a, b) => b.stars - a.stars)
      .slice(0, 1);

    if (!difficulties.length) continue;

    const first = maps[0];
    sets.push({
      setId,
      title: first.Title,
      artist: first.Artist,
      creator: first.Creator,
      approved: first.Approved,
      approvedDate: Number(first.ApprovedDate || 0),
      playCount: Number(first.PlayCount || 0),
      favouriteCount: Number(first.FavouriteCount || 0),
      pp,
      bestDifficultyId: difficulties[0].id,
      tags: Array.from(new Set(difficulties.flatMap((d) => d.tags))),
      difficulties,
    });
  }

  const out = {
    version: 1,
    generatedAt: new Date().toISOString(),
    mods: FARM_MODS,
    count: sets.length,
    sets,
  };
  const file = path.resolve(__dirname, "../src/assets/farm-index.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out));
  const bytes = fs.statSync(file).size;
  console.log(`Wrote ${file}: ${sets.length} sets, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
})();
