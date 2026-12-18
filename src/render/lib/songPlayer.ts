import { useEffect, useState } from "react";

export type SongPlayerState = {
  /** Key of the song currently playing (or loading), null when stopped. */
  key: string | null;
  loading: boolean;
  /** True when the current song is paused. */
  paused: boolean;
  /** Current playback position in seconds. */
  currentTime: number;
  /** Total song duration in seconds (NaN until loaded). */
  duration: number;
};

type SongBytes = {
  ok: boolean;
  bytes?: Uint8Array;
  mime?: string;
  message?: string;
};

let audio: HTMLAudioElement | null = null;
let objectUrl: string | null = null;
let state: SongPlayerState = { key: null, loading: false, paused: false, currentTime: 0, duration: NaN };
let repeatKey: string | null = null; // when set, the current song replays on end
// Persist volume across restarts. Defaults to 100% until the user changes it.
const STORED_VOLUME_KEY = "osuarc-song-volume-v2";
const LEGACY_VOLUME_KEY = "osuarc-song-volume";
const storedVolume = (() => {
  if (typeof localStorage === "undefined") return 1;
  try {
    const raw = localStorage.getItem(STORED_VOLUME_KEY);
    if (raw !== null) {
      const v = Number(raw);
      return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    }
    // Migrate legacy key. Missing legacy key used to parse as 0 (bug) and got saved as 0.
    const legacy = localStorage.getItem(LEGACY_VOLUME_KEY);
    if (legacy === null) return 1;
    const lv = Number(legacy);
    if (!Number.isFinite(lv)) return 1;
    // Legacy "0" was commonly caused by the bug; default to 100% instead of forcing mute.
    if (lv === 0) return 1;
    return Math.max(0, Math.min(1, lv));
  } catch {
    return 1;
  }
})();
let songVolume = storedVolume; // 0..1, persists across app restarts
const listeners = new Set<(state: SongPlayerState) => void>();
// Recently requested songs kept around so replaying a difficulty is instant.
// Bounded: holding a few packs of audio is a couple of dozen MB at most, and
// only a couple of background downloads may run at once.
const prefetched = new Map<string, Promise<SongBytes>>();
const PREFETCH_LIMIT = 4;
const PREFETCH_CONCURRENCY = 2;
let prefetchInFlight = 0;

const emit = (next: SongPlayerState) => {
  state = next;
  listeners.forEach((listener) => listener(state));
};

export const getSongPlayerState = () => state;

export const subscribeSongPlayer = (listener: (state: SongPlayerState) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const ensureAudio = () => {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    audio.volume = songVolume;
    const el = audio;
    el.addEventListener("ended", () => {
      if (repeatKey && repeatKey === state.key && el) {
        el.currentTime = 0;
        void el.play().catch(() => {});
      } else {
        stopSong();
      }
    });
    el.addEventListener("error", () => stopSong());
    el.addEventListener("timeupdate", () => {
      emit({
        key: state.key,
        loading: state.loading,
        paused: el.paused,
        currentTime: el.currentTime,
        duration: el.duration,
      });
    });
    el.addEventListener("durationchange", () => {
      emit({
        key: state.key,
        loading: state.loading,
        paused: el.paused,
        currentTime: el.currentTime,
        duration: el.duration,
      });
    });
  }
  return audio!;
};

/**
 * Warm the song for one difficulty before the user presses play. Safe to call
 * repeatedly: the same key is only downloaded once and the cache is bounded.
 */
export const prefetchSongAudio = (key: string, load: () => Promise<SongBytes>) => {
  if (prefetched.has(key) || prefetchInFlight >= PREFETCH_CONCURRENCY) return;
  prefetchInFlight += 1;
  const request = load()
    .catch(() => ({ ok: false } as SongBytes))
    .finally(() => {
      prefetchInFlight = Math.max(0, prefetchInFlight - 1);
    });
  prefetched.set(key, request);
  while (prefetched.size > PREFETCH_LIMIT) {
    const oldest = prefetched.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    prefetched.delete(oldest);
  }
};

export const stopSong = () => {
  const wasActive = !!(state.key || state.loading);
  state = { key: null, loading: false, paused: false, currentTime: 0, duration: NaN };
  repeatKey = null;
  if (audio) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  if (wasActive) listeners.forEach((listener) => listener(state));
};

/** Pause the current song if it is playing. */
export const pauseSong = () => {
  if (audio && !audio.paused) {
    audio.pause();
    emit({ key: state.key, loading: false, paused: true, currentTime: audio.currentTime, duration: audio.duration });
  }
};

/** Resume the current song if it is paused. */
export const resumeSong = () => {
  if (audio && audio.paused) {
    void audio.play();
    emit({ key: state.key, loading: false, paused: false, currentTime: audio.currentTime, duration: audio.duration });
  }
};

/** Enable/disable repeat for the current song key. Pass null to disable. */
export const setSongRepeat = (key: string | null) => {
  repeatKey = key;
};

/** Set the playback volume (0..1). Applied to the audio element immediately. */
export const setSongVolume = (volume: number) => {
  songVolume = Math.max(0, Math.min(1, volume));
  if (audio) audio.volume = songVolume;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORED_VOLUME_KEY, String(songVolume));
    } catch {
      // best effort; volume still applies in-session
    }
  }
};

/** Seek the current song to a time in seconds. */
export const seekSong = (seconds: number) => {
  if (audio) audio.currentTime = Math.max(0, seconds);
};

/** Current playback volume (0..1). */
export const getSongVolume = () => songVolume;

/**
 * Play one selected-difficulty song at a time. The loader returns the raw
 * audio bytes so multiple songs from the same map package can be listened to
 * without leaving the app.
 */
export const playSongAudio = async (
  key: string,
  load: () => Promise<SongBytes>,
): Promise<{ ok: boolean; message?: string }> => {
  if (state.key === key && audio && !audio.paused) {
    stopSong();
    return { ok: true };
  }

  // Same key already loaded but paused — just resume.
  if (state.key === key && audio && audio.paused) {
    void audio.play();
    emit({ key, loading: false, paused: false, currentTime: audio.currentTime, duration: audio.duration });
    return { ok: true };
  }

  if (audio && !audio.paused) audio.pause();
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  emit({ key, loading: true, paused: false, currentTime: 0, duration: NaN });

  try {
    const warmed = prefetched.get(key);
    let res = warmed ? await warmed : await load();
    if (warmed && !res?.ok) {
      // A failed background load must not block a real play attempt.
      prefetched.delete(key);
      res = await load();
    }
    // The user pressed stop or started another song while loading.
    if (state.key !== key || !state.loading) return { ok: false };
    if (!res?.ok || !res.bytes?.length) {
      emit({ key: null, loading: false, paused: false, currentTime: 0, duration: NaN });
      return { ok: false, message: res?.message || "Could not load this song." };
    }

    const bytes = res.bytes instanceof Uint8Array ? res.bytes : new Uint8Array(res.bytes as ArrayBuffer);
    const blob = new Blob([bytes as unknown as BlobPart], { type: res.mime || "audio/mpeg" });
    objectUrl = URL.createObjectURL(blob);
    const element = ensureAudio();
    element.src = objectUrl;
    await element.play();
    emit({ key, loading: false, paused: false, currentTime: element.currentTime, duration: element.duration });
    return { ok: true };
  } catch (err: any) {
    if (state.key === key) emit({ key: null, loading: false, paused: false, currentTime: 0, duration: NaN });
    return { ok: false, message: err?.message || "Could not play this song." };
  }
};

export const useSongPlayer = (): SongPlayerState => {
  const [snapshot, setSnapshot] = useState<SongPlayerState>(state);
  useEffect(() => {
    setSnapshot(getSongPlayerState());
    return subscribeSongPlayer(setSnapshot);
  }, []);
  return snapshot;
};
