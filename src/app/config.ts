export const OSUARC_API_BASE = process.env.OSUARC_API_BASE?.trim() || "https://v2.nzbasic.com";
export const OSUARC_DIRECT_BASE = process.env.OSUARC_DIRECT_BASE?.trim() || "https://direct.nzbasic.com";
export const OSU_API_BASE = process.env.OSU_API_BASE?.trim() || "https://osu.ppy.sh";
export const OSU_ASSETS_BASE = process.env.OSU_ASSETS_BASE?.trim() || "https://assets.ppy.sh";
export const OSU_THUMB_BASE = process.env.OSU_THUMB_BASE?.trim() || "https://b.ppy.sh";
export const HINAMIZAWA_MIRROR_BASE = process.env.HINAMIZAWA_MIRROR_BASE?.trim() || "https://mirror.hinamizawa.ai";
export const OSU_COLLECTOR_BASE = process.env.OSU_COLLECTOR_BASE?.trim() || "https://osucollector.com";
export const SKINS_BASE = process.env.SKINS_BASE?.trim() || "https://skins.osuck.net";
export const UPDATE_OWNER = process.env.OSUARC_UPDATE_OWNER?.trim() || "Adrenaline001";
export const UPDATE_REPO = process.env.OSUARC_UPDATE_REPO?.trim() || "osuarc";
export const endpoints = {
  api: OSUARC_API_BASE,
  direct: OSUARC_DIRECT_BASE,
  osu: OSU_API_BASE,
  osuAssets: OSU_ASSETS_BASE,
  osuThumb: OSU_THUMB_BASE,
  mirror: HINAMIZAWA_MIRROR_BASE,
  collector: OSU_COLLECTOR_BASE,
  skins: SKINS_BASE,
  githubReleasesLatest: `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`,
};
