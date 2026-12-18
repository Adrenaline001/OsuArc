import React, { createContext, useCallback, useContext, useMemo } from "react";
import { VideoMode, normalizeVideoMode, normalizeVideoModeMap } from "../../models/api";
import { useStickyState } from "../hooks/useStickyState";

const DEFAULT_MODE_KEY = "bbd-video-mode-v2";
const SET_MODES_KEY = "bbd-video-modes";

type SetModes = Record<string, VideoMode>;

type VideoModeContextValue = {
  defaultMode: VideoMode;
  setDefaultMode: (mode: VideoMode) => void;
  modeForSet: (setId: number) => VideoMode;
  setModeForSet: (setId: number, mode: VideoMode) => void;
  modesForSets: (setIds: number[]) => SetModes;
  setModesForSets: (setIds: number[], mode: VideoMode) => void;
};

const VideoModeContext = createContext<VideoModeContextValue>({
  defaultMode: "without",
  setDefaultMode: () => undefined,
  modeForSet: () => "without",
  setModeForSet: () => undefined,
  modesForSets: () => ({}),
  setModesForSets: () => undefined,
});

export const VideoModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [storedDefault, setStoredDefault] = useStickyState<VideoMode>("without", DEFAULT_MODE_KEY);
  const [storedSetModes, setStoredSetModes] = useStickyState<SetModes>({}, SET_MODES_KEY);

  const defaultMode = normalizeVideoMode(storedDefault);
  const setModes = useMemo(() => normalizeVideoModeMap(storedSetModes), [storedSetModes]);

  const setDefaultMode = useCallback(
    (mode: VideoMode) => setStoredDefault(normalizeVideoMode(mode)),
    [setStoredDefault],
  );

  const modeForSet = useCallback(
    (setId: number) => setModes[String(setId)] ?? defaultMode,
    [setModes, defaultMode],
  );

  const setModeForSet = useCallback(
    (setId: number, mode: VideoMode) => {
      setStoredSetModes((previous) => ({
        ...normalizeVideoModeMap(previous),
        [String(setId)]: normalizeVideoMode(mode),
      }));
    },
    [setStoredSetModes],
  );

  const modesForSets = useCallback(
    (setIds: number[]) => {
      const result: SetModes = {};
      for (const setId of setIds) {
        if (Number.isFinite(setId) && setId > 0) result[String(setId)] = modeForSet(setId);
      }
      return result;
    },
    [modeForSet],
  );

  /** Bulk choice: update the default and every set currently in the queue view. */
  const setModesForSets = useCallback(
    (setIds: number[], mode: VideoMode) => {
      const normalized = normalizeVideoMode(mode);
      setStoredDefault(normalized);
      setStoredSetModes((previous) => {
        const next = normalizeVideoModeMap(previous);
        for (const setId of setIds) {
          if (Number.isFinite(setId) && setId > 0) next[String(setId)] = normalized;
        }
        return next;
      });
    },
    [setStoredDefault, setStoredSetModes],
  );

  const value = useMemo(
    () => ({ defaultMode, setDefaultMode, modeForSet, setModeForSet, modesForSets, setModesForSets }),
    [defaultMode, setDefaultMode, modeForSet, setModeForSet, modesForSets, setModesForSets],
  );

  return <VideoModeContext.Provider value={value}>{children}</VideoModeContext.Provider>;
};

/** Pass a setId for an independent per-map choice; omit it for the bulk default. */
export const useVideoMode = (setId?: number) => {
  const { defaultMode, setDefaultMode, modeForSet, setModeForSet } = useContext(VideoModeContext);
  const setMode = useCallback(
    (mode: VideoMode) => {
      if (setId === undefined) setDefaultMode(mode);
      else setModeForSet(setId, mode);
    },
    [setId, setDefaultMode, setModeForSet],
  );

  return [setId === undefined ? defaultMode : modeForSet(setId), setMode] as const;
};

export const useVideoModes = () => useContext(VideoModeContext);
